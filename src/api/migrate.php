<?php
require __DIR__.'/shared.php';
$db = db();
$db->exec('CREATE TABLE IF NOT EXISTS migrations (name VARCHAR(255) PRIMARY KEY, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)');
foreach (glob(__DIR__.'/migrations/*.sql') as $file) {
    $name = basename($file);
    $query = $db->prepare('SELECT 1 FROM migrations WHERE name = ?');
    $query->execute([$name]);
    if ($query->fetchColumn()) continue;
    foreach (explode(';', file_get_contents($file)) as $statement) if (trim($statement)) $db->exec($statement);
    $db->prepare('INSERT INTO migrations (name) VALUES (?)')->execute([$name]);
}
