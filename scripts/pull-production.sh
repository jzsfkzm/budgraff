#!/usr/bin/env bash
set -euo pipefail

if [[ ${1:-} == --help ]]; then
  echo 'Usage: bash scripts/pull-production.sh'
  echo 'Pull production data, back up local Docker data, and replace it with the snapshot.'
  exit 0
fi
if [[ $# != 0 ]]; then echo 'Usage: bash scripts/pull-production.sh' >&2; exit 2; fi

repo_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$repo_dir"
identity=${BUDGRAFF_SSH_IDENTITY:-"$HOME/.ssh/id_rsa-rambutan"}
snapshot_root=${BUDGRAFF_SNAPSHOT_ROOT:-"$repo_dir/.budgraff-snapshots"}
[[ -f "$identity" ]] || { echo "SSH identity not found: $identity" >&2; exit 1; }
ssh_opts=(-o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes
  -o "UserKnownHostsFile=$repo_dir/config/production-known-hosts" -i "$identity")
umask 077
mkdir -p "$snapshot_root"
snapshot=$(mktemp -d "$snapshot_root/$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
echo "Saving snapshots in $snapshot"

echo 'Pulling production database...'
ssh "${ssh_opts[@]}" joco@rambutan.hu 'bash -s' > "$snapshot/production.sql" <<'REMOTE'
set -euo pipefail
set -a
source /var/www/budgraff.rambutan.hu/shared/environment
set +a
MYSQL_PWD="$DB_PASSWORD" exec mysqldump --host="$DB_HOST" --user="$DB_USER" \
  --single-transaction --quick --no-tablespaces --set-gtid-purged=OFF "$DB_NAME"
REMOTE
[[ -s "$snapshot/production.sql" ]] || { echo 'Production database dump is empty.' >&2; exit 1; }

echo 'Pulling production uploads...'
ssh "${ssh_opts[@]}" joco@rambutan.hu \
  'tar -C /var/www/budgraff.rambutan.hu/shared/storage -cf - .' > "$snapshot/production-uploads.tar"
tar -tf "$snapshot/production-uploads.tar" > /dev/null

echo 'Preparing local Docker services...'
docker compose build api
docker compose up -d --wait db
docker compose stop api
echo 'Backing up local database and uploads...'
docker compose exec -T db sh -c \
  'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump -u root --single-transaction --quick --no-tablespaces --set-gtid-purged=OFF "$MYSQL_DATABASE"' \
  > "$snapshot/local-before.sql"
[[ -s "$snapshot/local-before.sql" ]] || { echo 'Local database backup is empty; restore not started.' >&2; exit 1; }
docker compose run --rm --no-deps -T --entrypoint tar api \
  -C /app/storage -cf - . > "$snapshot/local-uploads-before.tar"
tar -tf "$snapshot/local-uploads-before.tar" > /dev/null

echo 'Replacing local database and uploads...'
echo 'If restoration fails, the API will remain stopped; local backups are in the snapshot directory.'
docker compose exec -T db sh -c \
  'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -u root -e "DROP DATABASE IF EXISTS \`budgraff\`; CREATE DATABASE \`budgraff\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"'
docker compose exec -T db sh -c \
  'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -u root "$MYSQL_DATABASE"' < "$snapshot/production.sql"
docker compose run --rm --no-deps -T --entrypoint sh api -c \
  'find /app/storage -mindepth 1 -maxdepth 1 -exec rm -rf -- {} + && tar -xf - -C /app/storage' \
  < "$snapshot/production-uploads.tar"

echo 'Starting the local app...'
docker compose up -d --build
echo "Production data restored locally. Backups: $snapshot"
