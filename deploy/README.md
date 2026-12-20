# SmartDesk academic deployment

Run one built NestJS API and one Caddy instance on the same host. PostgreSQL
must be private, persistent and dedicated to this environment. Keep the
database connection and any optional AI key outside Git. For the demo, omit
the Gemini key and show manual ticket creation unless live AI was separately
approved. Do not publish PostgreSQL or the NestJS listener.

## Build and start

From the approved revision, use Node 24, PostgreSQL 17 and Caddy 2. Record
the source SHA and keep the previous build together with its matching config.
Install locked dependencies with `npm ci` in both packages. In backend run
`npx prisma generate --config prisma7.config.ts` and `npm run build`; in frontend
set `VITE_PUBLIC_APP_ORIGIN` to the reachable HTTPS origin if printing asset QR
labels, then run `npm run build`. Loopback origins do not generate valid labels.
Serve the built frontend, not the Vite development server.

| Process | Environment |
|---|---|
| Backend | `NODE_ENV=production`, `HOST=127.0.0.1`, `PORT=3000`, `CORS_ORIGIN=https://demo.example.edu`, `DATABASE_URL` from the private environment. |
| Caddy | `SMARTDESK_SITE=demo.example.edu`, `SMARTDESK_FRONTEND_DIST` absolute path to the frontend build, `SMARTDESK_API_UPSTREAM=127.0.0.1:3000`. |

Before starting, verify the DB server/database/role and migration history.
For an approved migration, back up first and run
`npx prisma migrate deploy --config prisma7.config.ts` with a migration-only
credential against the verified target. Do not use seeds to replace migrations.
Run `node dist/main.js` from backend and
`caddy run --config deploy/Caddyfile --adapter caddyfile` from the repo root.
For a loopback rehearsal use `SMARTDESK_SITE=https://localhost:8443`,
`SMARTDESK_BIND=127.0.0.1` and the same HTTPS origin in `CORS_ORIGIN`; trust only
that rehearsal Caddy CA on the test client. External DNS, certificates/hosting
and credentials need Leader approval.

Verify `/api/v1/health` and `/api/v1/health/ready`, then sign in over HTTPS, reload
a role deep link, create a manual ticket, and confirm an unauthorized role
gets denied. Confirm deployment uses exactly one API/worker, and that missing
API routes are not rewritten to the SPA. A successful health check is not
evidence of worker delivery or physical Remote acceptance.

## Backup, restore and rollback

- Use a private PostgreSQL service profile or password file, not credentials
  on the command line. Back up daily and before migration with
  `pg_dump --format=custom --file=<private-backup>.dump --dbname=service=<verified-source>`.
  Keep 14 days with restricted access and record the timestamp, SHA and checksum.
- Before a restore, independently verify a separate empty isolated database
  and access role. Check the archive with `pg_restore --list`, then use
  `pg_restore --exit-on-error --no-owner --no-acl --dbname=service=<verified-restore-target> <private-backup>.dump`.
  Never use the running application database as the restore target. Check
  migration history, representative row counts and startup on the restored
  copy. Record elapsed recovery time and backup age against RTO 2h/RPO 24h.
- Roll back the API, SPA and config together to the prior build only if the
  current database schema remains compatible. Otherwise restore the pre-change
  backup into a separate verified database, validate it and obtain approval for
  cutover. Do not overwrite an active database or infer rollback from a build.
