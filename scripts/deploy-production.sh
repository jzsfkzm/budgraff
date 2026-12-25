#!/usr/bin/env bash
set -euo pipefail

sha="${1:?Expected a commit SHA}"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo 'Invalid commit SHA' >&2; exit 1; }
site=/var/www/budgraff.rambutan.hu
incoming="$HOME/budgraff-deploy/incoming/$sha"
release="$site/releases/$sha"
test -f "$site/shared/environment"
test -f "$incoming/api/budapest.geojson"
test -f "$incoming/ui/index.html"
exec 9>"$site/shared/deploy.lock"
flock 9
set -a
source "$site/shared/environment"
set +a
for name in DB_HOST DB_NAME DB_USER DB_PASSWORD APP_KEY MAIL_TRANSPORT MAIL_FROM MAIL_HOST MAIL_PORT MAIL_USERNAME MAIL_PASSWORD; do
  [[ -n "${!name:-}" ]] || { echo "Missing $name in production environment" >&2; exit 1; }
done
test "$MAIL_TRANSPORT" = smtp
mkdir -p "$site/releases" "$site/shared/storage"
if [[ -L "$incoming/api/storage" ]]; then rm "$incoming/api/storage"; fi
ln -s "$site/shared/storage" "$incoming/api/storage"
php "$incoming/api/migrate.php"
if [[ ! -d "$release" ]]; then mv "$incoming" "$release"; else rm -rf "$incoming"; fi
previous=$(readlink "$site/current" || true)
ln -sfn "$release" "$site/current.next"
mv -Tf "$site/current.next" "$site/current"
check_icon() {
  [[ "$(curl --fail --silent --show-error --max-time 30 --output /dev/null --write-out '%{content_type}' "https://budgraff.rambutan.hu/app-icons/$1")" == image/png ]]
}
if ! curl --fail --silent --show-error --max-time 30 https://budgraff.rambutan.hu/api/boundary > /dev/null ||
   ! check_icon budgraff-192.png || ! check_icon budgraff-512.png || ! check_icon budgraff-apple.png; then
  if [[ -n "$previous" ]]; then
    ln -sfn "$previous" "$site/current.next"
    mv -Tf "$site/current.next" "$site/current"
  fi
  echo 'Production health check failed; database migrations were not reverted.' >&2
  exit 1
fi
