import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MapContainer, TileLayer, GeoJSON, Marker, Popup, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerIconRetina from 'leaflet/dist/images/marker-icon-2x.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import 'leaflet/dist/leaflet.css';
import './style.css';
import { calculateTerritory } from './territory';

const pinIcon = L.icon({ iconUrl: markerIcon, iconRetinaUrl: markerIconRetina, shadowUrl: markerShadow, iconSize: [25, 41], iconAnchor: [12, 41], popupAnchor: [1, -34], shadowSize: [41, 41] });
const uploadPinIcon = L.icon({ ...pinIcon.options, className: 'upload-pin' });
const newPinIcon = L.icon({ ...pinIcon.options, className: 'new-pin' });

function photoPath(id) { return `/work/${encodeURIComponent(String(id))}`; }
function updatePhotoUrl(id) {
  const path = photoPath(id);
  if (window.location.pathname !== path || window.location.search || window.location.hash) window.history.pushState(null, '', path);
}

function UploadPopup({ upload }) {
  const popup = useRef(null);
  const copyTimer = useRef(null);
  const [copyStatus, setCopyStatus] = useState('');
  useEffect(() => { if (copyStatus) popup.current?.update(); }, [copyStatus]);
  useEffect(() => () => clearTimeout(copyTimer.current), []);
  const date = upload.created_at?.slice(0, 10);
  const permalink = new URL(photoPath(upload.id), window.location.origin);
  return <Popup ref={popup} className="image-popup"><button className={`share-photo${copyStatus === 'Link copied' ? ' copied' : ''}`} type="button" title={copyStatus === 'Link copied' ? 'Link copied' : 'Copy photo link'} aria-label={copyStatus === 'Link copied' ? 'Link copied' : 'Copy photo link'} onClick={async () => {
    clearTimeout(copyTimer.current);
    try { await navigator.clipboard.writeText(permalink.href); setCopyStatus('Link copied'); copyTimer.current = setTimeout(() => setCopyStatus(''), 3000); }
    catch { setCopyStatus('Could not copy. Use the photo link below.'); }
  }}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">{copyStatus === 'Link copied' ? <path d="m5 13 4 4L19 7"/> : <><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.5 6.8-4M8.6 13.5l6.8 4"/></>}</svg></button><strong>{upload.artist}</strong>{date && <time className="upload-date" dateTime={date}>Uploaded {date}</time>}<img className="preview" src={`/api/images/${upload.id}`} alt={`Work by ${upload.artist}`} onLoad={() => popup.current?.update()} onError={() => popup.current?.update()} /><span className={`share-status${copyStatus === 'Link copied' ? ' visually-hidden' : ''}`} role="status">{copyStatus}</span>{copyStatus.startsWith('Could not') && <a className="photo-permalink" href={permalink.href}>Photo link</a>}</Popup>;
}

async function request(path, options = {}) {
  const response = await fetch(`/api${path}`, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
}
async function resizeImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('Could not read this image. Try a JPEG, PNG, or WebP.'));
      image.src = url;
    });
    const scale = Math.min(1, 800 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not resize this image.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => canvas.toBlob(
      blob => blob ? resolve(blob) : reject(new Error('Could not resize this image.')),
      'image/jpeg', 0.85
    ));
  } finally { URL.revokeObjectURL(url); }
}
function NavigateToUpload({ target, markers }) {
  const map = useMap();
  useEffect(() => {
    if (!target) return;
    if (target.clear) { map.closePopup(); return; }
    const marker = markers.current.get(String(target.id));
    if (marker) {
      map.setView(marker.getLatLng(), Math.max(map.getZoom(), target.zoom || 0));
      marker.openPopup();
    }
  }, [target, map, markers]);
  return null;
}
function Picker({ onPick }) {
  useMapEvents({ click: e => onPick(e.latlng) });
  return null;
}
function FindLocation({ onError }) {
  const map = useMap();
  useEffect(() => {
    let active = true;
    const control = L.control({ position: 'bottomright' });
    control.onAdd = () => {
      const container = L.DomUtil.create('div', 'leaflet-bar find-location');
      const button = L.DomUtil.create('button', '', container);
      button.type = 'button';
      button.title = 'Find my location';
      button.setAttribute('aria-label', 'Find my location');
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>';
      L.DomEvent.disableClickPropagation(container);
      L.DomEvent.on(button, 'click', () => {
        onError('');
        if (!navigator.geolocation) { onError('Your browser does not support location.'); return; }
        button.disabled = true;
        navigator.geolocation.getCurrentPosition(position => {
          if (!active) return;
          button.disabled = false;
          map.setView([position.coords.latitude, position.coords.longitude], Math.max(map.getZoom(), 16));
        }, error => {
          if (!active) return;
          button.disabled = false;
          onError(error.code === 1 ? 'Location permission was denied.' : 'Could not find your location. Please try again.');
        }, { enableHighAccuracy: true, timeout: 15000 });
      });
      return container;
    };
    control.addTo(map);
    return () => { active = false; control.remove(); };
  }, [map, onError]);
  return null;
}
function LocationPopup({ point, user, artist, setArtist, setImage, artists, onSubmit, uploadError, uploading, onSignIn }) {
  const marker = useRef(null);
  useEffect(() => { marker.current?.openPopup(); }, [point]);
  return <Marker ref={marker} position={point} icon={newPinIcon}><Popup className="location-popup" autoPan closeOnClick={false}>
    {user ? <form onSubmit={onSubmit}>
      <strong>Upload a photo</strong>
      <label>Artist<input required maxLength="120" list="artist-suggestions" value={artist} onChange={e => setArtist(e.target.value)} /></label>
      <datalist id="artist-suggestions">{artists.map(name => <option key={name} value={name} />)}</datalist>
      <label>Image<input required type="file" accept="image/jpeg,image/png,image/webp" onChange={e => setImage(e.target.files[0])} /></label>
      {uploadError && <p role="alert" className="error">{uploadError}</p>}
      <button disabled={uploading}>{uploading ? 'Uploading…' : 'Upload'}</button>
    </form> : <p>Sign in to upload a photo here. <button type="button" className="popup-sign-in" onClick={onSignIn}>Sign in</button></p>}
  </Popup></Marker>;
}
function App() {
  const [user, setUser] = useState(null), [email, setEmail] = useState(''), [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false), [error, setError] = useState('');
  const [boundary, setBoundary] = useState(null), [uploads, setUploads] = useState([]), [uploadsLoaded, setUploadsLoaded] = useState(false), [point, setPoint] = useState(null);
  const [artist, setArtist] = useState(''), [image, setImage] = useState(null);
  const [selectedArtist, setSelectedArtist] = useState(null);
  const [currentUploadId, setCurrentUploadId] = useState(null);
  const [navigationTarget, setNavigationTarget] = useState(null);
  const uploadMarkers = useRef(new Map());
  const [drawerOpen, setDrawerOpen] = useState(false);
  const menuButton = useRef(null), drawer = useRef(null);
  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 750px)');
    const onChange = e => { if (!e.matches) setDrawerOpen(false); };
    mobile.addEventListener('change', onChange);
    return () => mobile.removeEventListener('change', onChange);
  }, []);
  useEffect(() => {
    if (!drawerOpen) return;
    drawer.current?.querySelector('button, input')?.focus();
    const onKeyDown = e => {
      if (e.key === 'Escape') { setDrawerOpen(false); menuButton.current?.focus(); }
      if (e.key !== 'Tab') return;
      const items = [...drawer.current.querySelectorAll('button:not(:disabled), input:not(:disabled)')];
      if (!items.length) return;
      if (e.shiftKey && document.activeElement === items[0]) { e.preventDefault(); items[items.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === items[items.length - 1]) { e.preventDefault(); items[0].focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);
  const [uploadError, setUploadError] = useState(''), [uploading, setUploading] = useState(false);
  const territory = useMemo(() => calculateTerritory(boundary, uploads), [boundary, uploads]);
  const artists = useMemo(() => [...new Set(uploads.map(upload => upload.artist))].sort((a, b) => a.localeCompare(b)), [uploads]);
  const artistOptions = useMemo(() => {
    const names = new Map(uploads.map(upload => [String(upload.artist_id), upload.artist]));
    return [...names].sort((a, b) => a[1].localeCompare(b[1]));
  }, [uploads]);
  const pagedUploads = useMemo(() => selectedArtist === null ? uploads : uploads.filter(upload => String(upload.artist_id) === selectedArtist), [uploads, selectedArtist]);
  const currentIndex = pagedUploads.findIndex(upload => String(upload.id) === currentUploadId);
  function selectArtist(id) {
    setSelectedArtist(id);
    if (id === null) return;
    const openUpload = uploads.find(upload => uploadMarkers.current.get(String(upload.id))?.isPopupOpen());
    if (!openUpload || String(openUpload.artist_id) === id) return;
    const firstUpload = uploads.find(upload => String(upload.artist_id) === id);
    if (firstUpload) {
      setPoint(null);
      setCurrentUploadId(String(firstUpload.id));
      updatePhotoUrl(firstUpload.id);
      setNavigationTarget({ id: firstUpload.id });
    }
  }
  function navigatePin(direction) {
    if (!pagedUploads.length) return;
    const index = currentIndex < 0 ? (direction > 0 ? 0 : pagedUploads.length - 1) : (currentIndex + direction + pagedUploads.length) % pagedUploads.length;
    const upload = pagedUploads[index];
    if (!upload) return;
    setPoint(null);
    setCurrentUploadId(String(upload.id));
    updatePhotoUrl(upload.id);
    setNavigationTarget({ id: upload.id });
  }
  const refresh = () => request('/uploads').then(data => { setUploads(data); setUploadsLoaded(true); });
  useEffect(() => {
    request('/me').then(data => setUser(data.user)).catch(e => setError(e.message));
    request('/boundary').then(setBoundary).catch(e => setError(e.message));
    refresh().catch(e => setError(e.message));
  }, []);
  useEffect(() => {
    if (!uploadsLoaded) return;
    const openLinkedPhoto = event => {
      const path = window.location.pathname;
      if (path !== '/work' && !path.startsWith('/work/')) {
        if (event?.type === 'popstate') { setError(''); setCurrentUploadId(null); setNavigationTarget({ clear: true }); }
        return;
      }
      const id = path.match(/^\/work\/(\d+)\/?$/)?.[1];
      const upload = id && uploads.find(item => String(item.id) === id);
      if (!upload) { setError('Photo not found.'); setCurrentUploadId(null); setNavigationTarget({ clear: true }); return; }
      setError(''); setSelectedArtist(null); setPoint(null);
      setCurrentUploadId(String(upload.id)); setNavigationTarget({ id: upload.id, zoom: 15 });
    };
    openLinkedPhoto();
    window.addEventListener('popstate', openLinkedPhoto);
    return () => window.removeEventListener('popstate', openLinkedPhoto);
  }, [uploads, uploadsLoaded]);
  async function run(action) { setError(''); try { await action(); } catch (e) { setError(e.message); } }
  const json = body => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return <main><header><div><h1>Budgraff</h1><p>Explore graffiti across Budapest.</p></div><button ref={menuButton} className="menu-button" type="button" aria-label="Open menu" aria-expanded={drawerOpen} aria-controls="sidebar" onClick={() => setDrawerOpen(true)}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 6h16M4 12h16M4 18h16" /></svg></button></header>
    {error && <p role="alert" className="error">{error}</p>}
    <div className="layout"><section><MapContainer center={[47.4979, 19.0402]} zoom={11} className="map">
      <TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      {boundary && <GeoJSON data={boundary} style={{ color: '#555', fillOpacity: 0.03 }} />}
      {territory.cells.features.length > 0 && <GeoJSON key={JSON.stringify(territory.cells)} data={territory.cells} style={feature => {
        const selected = feature.properties.artistId === selectedArtist;
        return { className: 'territory-cell', color: feature.properties.color, weight: 1, opacity: selectedArtist && !selected ? 0.4 : 1, fillOpacity: selectedArtist ? (selected ? 0.55 : 0.08) : 0.25 };
      }} />}
      <Picker onPick={setPoint} />
      <FindLocation onError={setError} />
      <NavigateToUpload target={navigationTarget} markers={uploadMarkers} />
      {point && <LocationPopup point={point} user={user} artist={artist} setArtist={setArtist} setImage={setImage} artists={artists} uploadError={uploadError} uploading={uploading} onSignIn={() => { if (window.matchMedia('(max-width: 750px)').matches) setDrawerOpen(true); else document.querySelector('#sidebar input')?.focus(); }} onSubmit={async e => {
        e.preventDefault(); setUploadError(''); setUploading(true);
        try {
          if (!image) throw new Error('Choose an image.');
          const resized = await resizeImage(image);
          const body = new FormData(); body.append('artist', artist); body.append('latitude', point.lat); body.append('longitude', point.lng); body.append('image', resized, 'photo.jpg');
          await request('/uploads', { method: 'POST', body }); setPoint(null); setArtist(''); setImage(null);
          await refresh().catch(e => setError(e.message));
        } catch (e) { setUploadError(e.message); } finally { setUploading(false); }
      }} />}
      {uploads.map(upload => {
        const selected = selectedArtist !== null && String(upload.artist_id) === selectedArtist;
        return <Marker key={upload.id} ref={marker => { if (marker) uploadMarkers.current.set(String(upload.id), marker); else uploadMarkers.current.delete(String(upload.id)); }} eventHandlers={{ click: () => { setCurrentUploadId(String(upload.id)); updatePhotoUrl(upload.id); } }} position={[Number(upload.latitude), Number(upload.longitude)]} icon={uploadPinIcon} opacity={selectedArtist !== null && !selected ? 0.4 : 1}><UploadPopup upload={upload} /></Marker>;
      })}
    </MapContainer><nav className="pin-navigation" aria-label="Browse photos">
      <button type="button" aria-label="Previous photo" onClick={() => navigatePin(-1)} disabled={!pagedUploads.length}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M15 5l-7 7 7 7" /></svg></button>
      <select aria-label="Filter photos by artist" value={selectedArtist ?? ''} onChange={e => selectArtist(e.target.value || null)}>
        <option value="">All artists</option>{artistOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
      <button type="button" aria-label="Next photo" onClick={() => navigatePin(1)} disabled={!pagedUploads.length}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 5l7 7-7 7" /></svg></button>
    </nav><p>Click the map to select an upload location.</p></section>
    {drawerOpen && <button className="drawer-backdrop" aria-label="Close menu" onClick={() => { setDrawerOpen(false); menuButton.current?.focus(); }} />}
    <aside id="sidebar" ref={drawer} className={drawerOpen ? 'drawer-open' : ''}><button className="drawer-close" type="button" aria-label="Close menu" onClick={() => { setDrawerOpen(false); menuButton.current?.focus(); }}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" /></svg></button>{user ? <><p>Signed in as {user.email}</p><button onClick={() => run(async () => { await request('/auth/logout', { method: 'POST' }); setUser(null); })}>Sign out</button>
      <p>Choose a point on the map to upload a photo.</p></> : <><h2>Sign in</h2><form onSubmit={e => { e.preventDefault(); run(async () => { if (!codeSent) { await request('/auth/code', json({ email })); setCodeSent(true); } else { const result = await request('/auth/verify', json({ email, code })); setUser(result.user); setCode(''); setCodeSent(false); } }); }}><label>Email<input type="email" required value={email} disabled={codeSent} onChange={e => setEmail(e.target.value)} /></label>{codeSent && <label>Six-digit code<input required inputMode="numeric" pattern="[0-9]{6}" value={code} onChange={e => setCode(e.target.value)} /></label>}<button>{codeSent ? 'Verify code' : 'Send code'}</button>{codeSent && <button type="button" onClick={() => setCodeSent(false)}>Change email</button>}</form></>}
      <h2>Artist territory</h2>{!boundary && <p>Territory scores require the Budapest boundary.</p>}{boundary && territory.scores.length === 0 && <p>No uploads yet.</p>}{boundary && territory.scores.length > 0 && <ol className="artist-list">{territory.scores.map(score => <li key={score.id}><button type="button" aria-pressed={selectedArtist === score.id} onClick={() => { selectArtist(selectedArtist === score.id ? null : score.id); setDrawerOpen(false); }}><span style={{ color: score.color }}>●</span> {score.name}: {(score.area / 1000000).toFixed(2)} km²</button></li>)}</ol>}
      <h2>Recent uploads</h2><p>{uploads.length} photos on the map</p></aside></div></main>;
}

createRoot(document.getElementById('root')).render(<App />);
