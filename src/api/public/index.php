<?php
require __DIR__.'/../shared.php';
header('X-Content-Type-Options: nosniff');
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if ($path === '/api' || str_starts_with($path, '/api/')) $path = substr($path, 4) ?: '/';
$method = $_SERVER['REQUEST_METHOD'];
function input(): array { return json_decode(file_get_contents('php://input'), true) ?: []; }
function currentUser(): ?array {
    $token = $_COOKIE['session'] ?? '';
    if (!preg_match('/^[a-f0-9]{64}$/', $token)) return null;
    $q=db()->prepare('SELECT users.id, users.email FROM sessions JOIN users ON users.id=sessions.user_id WHERE token_hash=? AND expires_at>NOW()');
    $q->execute([hash('sha256',$token)]); return $q->fetch() ?: null;
}
function sendCode(string $email, string $code): void {
    if (getenv('MAIL_TRANSPORT') === 'mail') {
        $from = getenv('MAIL_FROM');
        if (!$from || !filter_var($from, FILTER_VALIDATE_EMAIL)) throw new RuntimeException('Invalid MAIL_FROM');
        if (!mail($email, 'Your Budgraff sign-in code', "Your code is $code. It expires in 10 minutes.", 'From: '.$from)) throw new RuntimeException('Mail delivery failed');
        return;
    }
    $smtp = getenv('MAIL_TRANSPORT') === 'smtp';
    if (!$smtp && getenv('MAIL_TRANSPORT') && getenv('MAIL_TRANSPORT') !== 'mailpit') throw new RuntimeException('Invalid mail transport');
    $host = getenv('MAIL_HOST');
    $port = $smtp ? filter_var(getenv('MAIL_PORT'), FILTER_VALIDATE_INT, ['options'=>['min_range'=>1,'max_range'=>65535]]) : 1025;
    $from = $smtp ? getenv('MAIL_FROM') : 'hello@budgraff.local';
    if (!$host || !$port || !$from || !filter_var($from, FILTER_VALIDATE_EMAIL)) throw new RuntimeException('Invalid mail configuration');
    $socket = stream_socket_client('tcp://'.$host.':'.$port, $errno, $errstr, 5);
    if (!$socket) throw new RuntimeException('Mail unavailable');
    stream_set_timeout($socket, 5);
    $read = function(array $expected) use ($socket) { do { $line=fgets($socket); if ($line===false || !preg_match('/^\d{3}[ -]/', $line)) throw new RuntimeException('Mail connection failed'); } while ($line[3]==='-'); if (!in_array((int)substr($line,0,3), $expected, true)) throw new RuntimeException('Mail delivery failed'); };
    $send = function(string $line, array $expected) use ($socket,$read) { if (fwrite($socket,$line."\r\n") === false) throw new RuntimeException('Mail connection failed'); $read($expected); };
    try {
        $read([220]); $send('EHLO budgraff', [250]);
        if ($smtp) {
            $user = getenv('MAIL_USERNAME'); $password = getenv('MAIL_PASSWORD');
            if (!$user || !$password) throw new RuntimeException('Missing SMTP credentials');
            $send('STARTTLS', [220]);
            if (stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLS_CLIENT) !== true) throw new RuntimeException('Mail TLS failed');
            $send('EHLO budgraff', [250]);
            $send('AUTH LOGIN', [334]); $send(base64_encode($user), [334]); $send(base64_encode($password), [235]);
        }
        $send('MAIL FROM:<'.$from.'>', [250]); $send('RCPT TO:<'.$email.'>', [250,251]); $send('DATA', [354]);
        $send("From: Budgraff <$from>\r\nTo: <$email>\r\nSubject: Your Budgraff sign-in code\r\n\r\nYour code is $code. It expires in 10 minutes.\r\n.", [250]);
        fwrite($socket,"QUIT\r\n");
    } finally { fclose($socket); }
}
try {
    if ($method==='GET' && $path==='/boundary') respond(boundary());
    if ($method==='GET' && $path==='/me') respond(['user'=>currentUser()]);
    if ($method==='POST' && $path==='/auth/code') {
        $email=strtolower(trim((string)(input()['email'] ?? '')));
        if (strlen($email)>254 || !filter_var($email,FILTER_VALIDATE_EMAIL)) fail('Enter a valid email address.');
        $q=db()->prepare('SELECT requested_at > DATE_SUB(NOW(), INTERVAL 1 MINUTE) FROM login_codes WHERE email=?'); $q->execute([$email]);
        if ($q->fetchColumn()) fail('Please wait a minute before requesting another code.',429);
        $code=(string)random_int(100000,999999);
        $q=db()->prepare('INSERT INTO login_codes (email,code_hash,expires_at,requested_at,attempts) VALUES (?,?,DATE_ADD(NOW(), INTERVAL 10 MINUTE),NOW(),0) ON DUPLICATE KEY UPDATE code_hash=VALUES(code_hash), expires_at=VALUES(expires_at), requested_at=NOW(), attempts=0');
        $q->execute([$email,hash_hmac('sha256',$code,getenv('APP_KEY'))]); sendCode($email,$code); respond(['ok'=>true]);
    }
    if ($method==='POST' && $path==='/auth/verify') {
        $data=input(); $email=strtolower(trim((string)($data['email'] ?? ''))); $code=(string)($data['code'] ?? '');
        $db=db(); $db->beginTransaction(); $q=$db->prepare('SELECT *, expires_at > NOW() AS code_unexpired FROM login_codes WHERE email=? FOR UPDATE'); $q->execute([$email]); $row=$q->fetch();
        if (!$row || $row['attempts']>=5 || !$row['code_unexpired'] || !preg_match('/^\d{6}$/',$code) || !hash_equals($row['code_hash'],hash_hmac('sha256',$code,getenv('APP_KEY')))) {
            if ($row) $db->prepare('UPDATE login_codes SET attempts=attempts+1 WHERE email=?')->execute([$email]); $db->commit(); fail('Invalid or expired code. Request a new one if needed.',401);
        }
        $db->prepare('DELETE FROM login_codes WHERE email=?')->execute([$email]);
        $db->prepare('INSERT INTO users (email) VALUES (?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)')->execute([$email]); $id=$db->lastInsertId();
        $token=bin2hex(random_bytes(32)); $db->prepare('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,DATE_ADD(NOW(), INTERVAL 30 DAY))')->execute([hash('sha256',$token),$id]); $db->commit();
        setcookie('session',$token,['expires'=>time()+2592000,'path'=>'/','httponly'=>true,'samesite'=>'Strict','secure'=>!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS']!=='off']); respond(['user'=>['id'=>$id,'email'=>$email]]);
    }
    if ($method==='POST' && $path==='/auth/logout') {
        $token=$_COOKIE['session'] ?? ''; db()->prepare('DELETE FROM sessions WHERE token_hash=?')->execute([hash('sha256',$token)]); setcookie('session','',['expires'=>1,'path'=>'/','httponly'=>true,'samesite'=>'Strict']); respond(['ok'=>true]);
    }
    if ($method==='GET' && $path==='/uploads') {
        $rows=db()->query('SELECT uploads.id, uploads.latitude, uploads.longitude, uploads.created_at, artists.id AS artist_id, artists.name AS artist, artists.color FROM uploads JOIN artists ON artists.id=uploads.artist_id ORDER BY uploads.id DESC')->fetchAll(); respond($rows);
    }
    if ($method==='GET' && preg_match('~^/images/([0-9]+)$~',$path,$m)) {
        $q=db()->prepare('SELECT filename FROM uploads WHERE id=?'); $q->execute([$m[1]]); $name=$q->fetchColumn(); $file=__DIR__.'/../storage/'.$name;
        if (!$name || !is_file($file)) fail('Image not found.',404); header('Content-Type: '.mime_content_type($file)); header('Cache-Control: public, max-age=86400'); readfile($file); exit;
    }
    if ($method==='POST' && $path==='/uploads') {
        $user=currentUser(); if (!$user) fail('Sign in to upload.',401);
        $artist=trim((string)($_POST['artist'] ?? '')); $lat=filter_var($_POST['latitude'] ?? null,FILTER_VALIDATE_FLOAT); $lon=filter_var($_POST['longitude'] ?? null,FILTER_VALIDATE_FLOAT);
        if (!$artist || strlen($artist)>120 || preg_match('/[\x00-\x1f]/',$artist)) fail('Enter an artist name (up to 120 bytes).');
        if ($lat===false || $lon===false || !is_finite($lat) || !is_finite($lon)) fail('Choose a valid map point.');
        $lat=round($lat,6); $lon=round($lon,6); if (!inside($lon,$lat,boundary()['geometry'])) fail('The point must be inside Budapest.');
        $image=$_FILES['image'] ?? null; if (!$image || $image['error']!==UPLOAD_ERR_OK) fail('Image upload failed. Please try again.');
        $type=(new finfo(FILEINFO_MIME_TYPE))->file($image['tmp_name']); $dimensions=@getimagesize($image['tmp_name']);
        if (!in_array($type,['image/jpeg','image/png','image/webp'],true) || !$dimensions) fail('Use a JPEG, PNG, or WebP image.');
        if ($dimensions[0]>800 || $dimensions[1]>800) fail('Image dimensions must be at most 800 pixels.');
        $filename=bin2hex(random_bytes(24)); if (!move_uploaded_file($image['tmp_name'],__DIR__.'/../storage/'.$filename)) throw new RuntimeException('Could not save image');
        try {
            $db=db(); $db->beginTransaction(); $color='#'.substr(hash('sha256',strtolower($artist)),0,6);
            $db->prepare('INSERT INTO artists (name,color) VALUES (?,?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)')->execute([$artist,$color]); $artistId=$db->lastInsertId();
            $db->prepare('INSERT INTO uploads (user_id,artist_id,latitude,longitude,filename) VALUES (?,?,?,?,?)')->execute([$user['id'],$artistId,$lat,$lon,$filename]); $id=$db->lastInsertId(); $db->commit();
        } catch (Throwable $e) { if ($db->inTransaction()) $db->rollBack(); unlink(__DIR__.'/../storage/'.$filename); throw $e; }
        respond(['id'=>$id],201);
    }
    fail('Not found.',404);
} catch (Throwable $e) { error_log((string)$e); fail('An unexpected error occurred.',500); }
