<?php
function db(): PDO {
    static $db;
    return $db ??= new PDO('mysql:host='.getenv('DB_HOST').';dbname='.getenv('DB_NAME').';charset=utf8mb4', getenv('DB_USER'), getenv('DB_PASSWORD'), [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false]);
}
function respond($body, int $status = 200): never { http_response_code($status); header('Content-Type: application/json'); echo json_encode($body); exit; }
function fail(string $message, int $status = 400): never { respond(['error' => $message], $status); }
function boundary(): array {
    $file = __DIR__.'/budapest.geojson';
    $json = is_file($file) ? json_decode(file_get_contents($file), true) : null;
    if (!$json) fail('Budapest boundary is missing or invalid. See setup instructions.', 503);
    if (($json['type'] ?? '') === 'FeatureCollection') {
        foreach ($json['features'] as $feature) {
            foreach (($feature['properties'] ?? []) as $value) if (is_string($value) && strtolower($value) === 'budapest') return $feature;
        }
        if (count($json['features']) === 1) return $json['features'][0];
        fail('Could not find Budapest in the boundary file.', 503);
    }
    if (($json['type'] ?? '') === 'Feature') return $json;
    return ['type'=>'Feature', 'properties'=>new stdClass(), 'geometry'=>$json];
}
function inRing(float $x, float $y, array $ring): bool {
    $inside = false; $n = count($ring);
    for ($i=0, $j=$n-1; $i<$n; $j=$i++) {
        [$xi,$yi] = $ring[$i]; [$xj,$yj] = $ring[$j];
        $cross = ($x-$xi)*($yj-$yi)-($y-$yi)*($xj-$xi);
        if (abs($cross)<1e-10 && $x>=min($xi,$xj)-1e-10 && $x<=max($xi,$xj)+1e-10 && $y>=min($yi,$yj)-1e-10 && $y<=max($yi,$yj)+1e-10) return true;
        if (($yi>$y) !== ($yj>$y) && $x < ($xj-$xi)*($y-$yi)/($yj-$yi)+$xi) $inside = !$inside;
    }
    return $inside;
}
function inside(float $lon, float $lat, array $geometry): bool {
    $polygons = ($geometry['type'] ?? '') === 'Polygon' ? [$geometry['coordinates']] : (($geometry['type'] ?? '') === 'MultiPolygon' ? $geometry['coordinates'] : []);
    foreach ($polygons as $polygon) {
        if (!inRing($lon,$lat,$polygon[0])) continue;
        $hole = false; foreach (array_slice($polygon,1) as $ring) if (inRing($lon,$lat,$ring)) { $hole=true; break; }
        if (!$hole) return true;
    }
    return false;
}
