# Production deployment

The deployment workflow builds the UI and deploys pushes to `main` to
`joco@rambutan.hu`. It requires a repository secret named
`PROD_SSH_PRIVATE_KEY` and the server setup below. The server host key is pinned
in `config/production-known-hosts`. A manual workflow run on `main` retries a
deployment. The release workflow runs independently.

Production has been provisioned with the initial local build, a dedicated
database, persistent uploads, a Let's Encrypt certificate, and a deployment
key. The GitHub repository has no commits yet, so the Actions workflows will begin
running after the first push to `main`. For a replacement server:

1. Provision `/var/www/budgraff.rambutan.hu`, writable by `joco`, with
   `releases` and `shared/storage` directories. Storage must be writable by
   Apache and remain persistent across deployments. Back up storage and MySQL.
2. Create a dedicated MySQL database and user. Save shell-quoted `DB_HOST`,
   `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `APP_KEY`, `MAIL_TRANSPORT=smtp`,
   `MAIL_FROM`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, and `MAIL_PASSWORD`
   assignments in `shared/environment`, readable only by the
   deployment user. Use a long random, stable `APP_KEY`.
3. Configure Brevo SMTP with host `smtp-relay.brevo.com`, port `587`, login
   `ade201001@smtp-brevo.com`, the Brevo SMTP key as `MAIL_PASSWORD`, and the
   verified sender `budgraff@rambutan.hu` as `MAIL_FROM`. SMTP uses STARTTLS. GitHub Actions variables
   and secrets are not automatically available to Apache; configure the same
   settings in the server environment as described below.
4. Obtain a TLS certificate for the hostname and configure Apache using
   `config/apache-budgraff.conf`. In `/etc/apache2/budgraff-secrets.conf`, set
   the same variables using Apache `SetEnv` directives. Protect that file from
   non-root access. Make the `current` path available before enabling the site,
   test the configuration with `apache2ctl configtest`, and reload Apache.
5. Add a dedicated deployment SSH public key to the `joco` account and set its
   private key as the GitHub Actions secret. This key has the deployment user's
   server permissions; protect it accordingly.

The deployment runs database migrations before switching the `current` symlink.
It checks the public boundary endpoint afterwards. Migrations can change the
database, so restoring a previous release may also require a database restore.
The initial release is at `releases/bootstrap`; subsequent releases are named
for their commit SHA. `shared/environment` is used by migrations and
`/etc/apache2/budgraff-secrets.conf` supplies the runtime values to Apache.
Update both when rotating production credentials; GitHub Actions settings do
not automatically update the server environment.
