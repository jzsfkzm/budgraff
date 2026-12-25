# Working on Budgraff

- The React/Leaflet frontend is in `src/ui`; the PHP API and MySQL migrations are in `src/api`.
- Run `docker compose up --build` for local development. Mailpit is available at port 8025; do not use its development mail setup in production.
- The Budapest boundary in `src/api/budapest.geojson` is required by the API and should remain available in deployments. Preserve its OpenStreetMap attribution.
- Build the frontend with `npm install` and `npm run build` in `src/ui`. Run relevant checks for the files changed.
- Pushes to `main` trigger semantic version tags and GitHub Releases. Every set of new commits receives at least a patch release; conventional `feat` and breaking changes select higher versions. Do not generate a `CHANGELOG.md` or release version commits.
- Production is hosted at `budgraff.rambutan.hu`. Read `DEPLOYMENT.md` before changing the workflow or server setup; preserve persistent uploads, database data, and production secrets.
- Keep credentials and production environment files out of the repository. The values in Compose are for local development only.
