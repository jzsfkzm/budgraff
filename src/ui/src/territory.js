import { area, bbox, featureCollection, intersect, polygon } from '@turf/turf';

// Clip a convex ring to the half-plane closer to seed than to other.
function clipToSeed(ring, seed, other) {
  const dx = other[0] - seed[0], dy = other[1] - seed[1];
  const midpoint = [(seed[0] + other[0]) / 2, (seed[1] + other[1]) / 2];
  const distance = p => (p[0] - midpoint[0]) * dx + (p[1] - midpoint[1]) * dy;
  const result = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const da = distance(a), db = distance(b);
    if (da <= 0) result.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      result.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  }
  return result;
}

// Duplicate locations cancel each other and do not compete for territory.
export function calculateTerritory(boundary, uploads) {
  const scores = new Map();
  const locations = new Map();
  for (const upload of uploads) {
    const id = String(upload.artist_id);
    if (!scores.has(id)) scores.set(id, { id, name: upload.artist, color: upload.color, area: 0 });
    const key = `${Number(upload.longitude).toFixed(6)},${Number(upload.latitude).toFixed(6)}`;
    const group = locations.get(key) || [];
    group.push(upload);
    locations.set(key, group);
  }
  const seeds = [...locations.values()].filter(group => group.length === 1).map(group => group[0]);
  if (!boundary || !seeds.length) return { cells: featureCollection([]), scores: [...scores.values()] };

  const bounds = bbox(boundary);
  const longitudeScale = Math.cos(((bounds[1] + bounds[3]) / 2) * Math.PI / 180);
  const points = seeds.map(upload => [Number(upload.longitude) * longitudeScale, Number(upload.latitude)]);
  const rectangle = [[bounds[0] * longitudeScale, bounds[1]], [bounds[2] * longitudeScale, bounds[1]],
    [bounds[2] * longitudeScale, bounds[3]], [bounds[0] * longitudeScale, bounds[3]]];
  const cells = [];
  for (let i = 0; i < seeds.length; i++) {
    const upload = seeds[i];
    let ring = rectangle;
    for (let j = 0; j < points.length && ring.length >= 3; j++) {
      if (i !== j) ring = clipToSeed(ring, points[i], points[j]);
    }
    if (ring.length < 3) continue;
    const coordinates = ring.map(([x, y]) => [x / longitudeScale, y]);
    coordinates.push(coordinates[0]);
    const clipped = seeds.length === 1 ? { ...boundary } : intersect(featureCollection([polygon([coordinates]), boundary]));
    if (!clipped) continue;
    clipped.properties = { uploadId: upload.id, artistId: String(upload.artist_id), artist: upload.artist, color: upload.color };
    scores.get(String(upload.artist_id)).area += area(clipped);
    cells.push(clipped);
  }
  return { cells: featureCollection(cells), scores: [...scores.values()].sort((a, b) => b.area - a.area || a.name.localeCompare(b.name)) };
}
