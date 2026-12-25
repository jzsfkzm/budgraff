# Budgraff

Budgraff is a map for exploring and sharing photos of graffiti in Budapest. It
uses a React and Leaflet frontend, a PHP API, and a MySQL database.

## Local development

Install Docker with the Compose plugin, then start the services:

```sh
docker compose up --build
```

Open http://localhost:8080. UI source changes reload in the browser, and PHP
source changes are picked up on the next request. Mailpit is available at
http://localhost:8025. The first run builds the images; rebuild when UI
dependencies, Dockerfiles, or container configuration change. New database
migrations run when the API container starts, so restart it after adding one.

The Budapest boundary at `src/api/budapest.geojson` is included in the repository.
It uses data from OpenStreetMap contributors; see the attribution in the file.
The header uses [Graffiti](https://www.dafont.com/graffiti.font); its source
page and download do not specify license terms.

To replace the local Docker database and uploads with production data, run:

```sh
bash scripts/pull-production.sh
```

This needs Docker, SSH access to `joco@rambutan.hu`, and the Rambutan SSH key
at `~/.ssh/id_rsa-rambutan` (override its path with `BUDGRAFF_SSH_IDENTITY`).
It backs up the existing local database and uploads before replacing them and
starts the local app afterwards. Both backups and the production snapshot are
saved in the ignored `.budgraff-snapshots/` directory, with restricted
permissions; they contain production user data. Keep them private and remove
them when no longer needed. The database and uploads are copied separately,
so concurrent production changes may not be reflected in the same snapshot.

## Releases and deployment

Pushes to `main` produce semantic version tags and GitHub Releases with notes;
see [RELEASE.md](RELEASE.md) for versioning rules. A separate workflow deploys
to [budgraff.rambutan.hu](https://budgraff.rambutan.hu). Production currently
runs the initial local build; the workflows start after the first push. See
[DEPLOYMENT.md](DEPLOYMENT.md) for the server setup.

## Production without Docker

Build the UI with Node.js (`cd src/ui && npm install && npm run build`) and
publish `src/ui/dist` as the web root. Deploy `src/api` outside the web root,
including the boundary file and migrations. PHP 8.3 with PDO MySQL and fileinfo,
MySQL, a PHP-FPM web server, and SMTP access are required.
Create `src/api/storage` on the server, keep it persistent and writable by PHP,
and back it up with MySQL.
Photos are resized in the browser to at most 800 pixels on their longest side
and encoded as JPEG before upload. PHP and the web server still need request
size limits large enough for the resized image and form fields.

Configure these environment variables for both PHP-FPM and the migration CLI:

```text
DB_HOST=localhost
DB_NAME=budgraff
DB_USER=<database user>
DB_PASSWORD=<database password>
APP_KEY=<long random secret, kept stable between deployments>
MAIL_TRANSPORT=smtp
MAIL_FROM=budgraff@rambutan.hu
MAIL_HOST=smtp-relay.brevo.com
MAIL_PORT=587
MAIL_USERNAME=ade201001@smtp-brevo.com
MAIL_PASSWORD=<Brevo SMTP key>
```

PHP-FPM may clear environment variables by default; configure its pool to pass
these values explicitly. SMTP uses STARTTLS; Docker development continues to
use Mailpit. Run `php src/api/migrate.php` with the same database environment
before starting the application and on every deployment with new migrations.

Serve the UI and API on the same HTTPS origin. Route `/api/` requests to
`src/api/public/index.php`, stripping `/api` from the request URI, and send
other non-file requests to the UI's `index.html`. For example, inside an Nginx server
block, adjust these paths and the PHP-FPM socket for your installation:

```nginx
root /srv/budgraff/src/ui/dist;
client_max_body_size 12m;

location /api/ {
    rewrite ^/api(/.*)$ $1 break;
    include fastcgi_params;
    fastcgi_param SCRIPT_FILENAME /srv/budgraff/src/api/public/index.php;
    fastcgi_param REQUEST_URI $uri$is_args$args;
    fastcgi_param HTTPS on;
    fastcgi_pass unix:/run/php/php8.3-fpm.sock;
}
location / { try_files $uri $uri/ /index.html; }
```

Use a TLS-enabled server block and restrict access to application files and
secrets. See `DEPLOYMENT.md` for the Rambutan GitHub Actions deployment.
