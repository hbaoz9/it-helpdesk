# H03 dedicated benchmark tooling — partial checkpoint

## H03-A.6 continuation: migration and smoke executed

See `H03_A6_REPORT.md` for metrics, safety evidence and known limitations.
`h03-a6-prepare.mjs` builds separately pinned Linux/amd64 images outside the
internal network; A.5 evidence is untouched. `h03-a6.mjs` supports inventory,
verify, migrate, grants and benchmark modes under explicit H03 opt-in. Initial
migration/grants already executed: **do not rerun write stages**. Evidence uses
exclusive writes; archive prior read-only run records before deliberate reuse.

Migration14/14 and smoke100 PASS; matrix stopped after repeated concurrent SQL
attribution failure. **Do not run higher load until attribution is repaired and
tested.** All task-owned runners stopped; dedicated database retained migrated
and empty of fixtures. Preparation/source records and smoke samples are JSON.
No claims of full benchmark completeness, H03 acceptance or H11 optimization.

## H03-A.6: prerequisite checkpoint (historical, resolved above)

`h03-migration-readiness.mjs` is a public-inventory capability gate, not an
executor. With `SMARTDESK_H03_OPT_IN=sdbench-h03`, it inventories the existing
14 migrations and rejects the accepted pg-only image with
`H03_MIGRATION_ENGINE_ABSENT` (expected exit 1). No credentials, SQL, Docker
execution or writes are involved. Seven focused tests pass with
`node --test test/performance/h03-migration-readiness.test.mjs`.
Migration execution and all fixtures/benchmarks remain NOT RUN. An attested
internal Prisma runtime and guarded executor are still required. Do not use the
old loopback wrapper as fallback. See A.6 baseline report and handoff.

## H03-A.5: approved internal runtime

Leader approved Option B in the current request; no H03-A.4 artifact was available locally. Original loopback guards remain unchanged and fail closed. They are not reported as PASS by this explicit internal topology.

- `h03-runtime.mjs prepare`: explicit QA opt-in required; digest-pinned Node base, minimal dependency closure from backend lockfile, integrity-checked `npm ci --ignore-scripts` outside the internal network. Public-only temporary build context. Records image/platform/source/lock hashes and dependency versions in `h03-runtime-image.json`.
- `h03-runtime.mjs verify`: validates private DSN/pins without changing them; checks retained DB/network IDs and read-only SQL directory; creates or resumes only the recorded stopped runner, checks Docker metadata before/after runner SQL, and stops it in finally. Unknown/stale/active runners fail closed. No automatic replacement/deletion. Credentials enter only exec stdin, never images/env/mounts; no app configuration or DATABASE_URL fallback.
- `h03-internal.mjs`: distinct two-peer internal bridge guard; validates DB ID/image/volume/IP, runner ID/image/name/hostname/IP, limits/security, no active DB publication/no runner ports. Existing inactive DB HostConfig request remains loopback-only.
- Runner checks uid/hostname/interface/routes/NoNewPrivs and reuses `verifySql` for runtime role/cluster identity. Default transactions read-only; 5s connect/statement, 7s query, bounded Docker calls. No fixture/measurement implementation or product boot.

From backend root (PowerShell):
```powershell
$env:SMARTDESK_H03_OPT_IN='sdbench-h03'
node test/performance/h03-runtime.mjs prepare
node test/performance/h03-runtime.mjs verify
node --test test/performance/h03-target.test.mjs test/performance/h03-internal.test.mjs
```

Reuse recorded image without prepare. Source change requires rebuild; changed images with an existing runner deliberately fail pending scoped lifecycle approval. Public tooling-only build contexts remain in OS temp; no broad cleanup performed.

**PASS:** 77/77 guard tests; live internal SQL `sdbench` / `sdbenchqa`, cluster `7721115286760177702`, restricted role/no memberships/no other DB CONNECT, pinned `172.20.0.2:5432`. Separate read-only local SQL proves `/var/lib/postgresql/data`, 0 public tables. Evidence: `h03-runtime-evidence.json`. Runner retained stopped; original DB untouched. One earlier owned stopped mount-free runner was replaced during DNS hardening only.

**H03/H11 reproducibility envelope:** linux/amd64, Node24.22.0/pg8.23.1, image `sha256:601209b7e9e0c613e3316d7a980e5a5d1c9800ae9ee48537120ecf75e9c86b66`; 512MiB/2CPU/64PIDs, uid1000:1000, read-only root, cap-drop ALL/no-new-privileges, no restart/logging, no mounts/ports/proxy. Sole internal network, no default route; upstream DNS loopback-only (`--dns 127.0.0.1`) prevents external forwarding, DB uses pinned IP. No external-service probes performed. DB limits unchanged 384MiB/2CPU. Reuse image/limits/topology for A/B; record host contention, warm/cold state, workers separately. This is not benchmark acceptance.

**Remaining:** migrations, fixtures, measurement runner, worker/auto-close isolation and cleanup proof NOT RUN/incomplete. Migration wrapper remains loopback-only and blocked. Host-loopback remains unavailable, not PASS. No H03/H11 measurement claimed. H02-D13 OPEN.

## Historical provisioning checkpoint

All paths below are relative to `D:/HKDN/Project/it-helpdesk/backend`.
No product startup, application `.env`, DATABASE_URL fallback, H02 connection, or destructive reset.

- `test/performance/provision-h03.ps1`: new-target-only provisioning; refuses existing named resources/nonempty private directory. Restricted Windows ACL, random private passwords, separate `sdmigrate` owner and unprivileged `sdbenchqa`, independently read pg_controldata cluster pin. PostgreSQL image pinned; 384 MiB/2 CPU container cap. Requires active loopback publication before DB setup in the final script.
- `test/performance/h03-target.mjs`: fail-closed opt-in/endpoint/role/container/volume/network/image/cluster checks and read-only SQL identity verification. Reads only dedicated private files, never application configuration. Includes schema/migration inventory helpers.
- `test/performance/migrate-h03.mjs`: refuses nonempty target; takes private empty-DB backup; deploys existing 14 migrations through dedicated config, verifies checksums, sets runtime table privileges and records schema baseline. **Not executed past metadata gate.** Requires explicit `SMARTDESK_H03_OPT_IN=sdbench-h03`.
- `test/performance/prisma-h03.config.ts`: no dotenv, no application DSN fallback.
- `test/performance/h03-target.test.mjs`: Node built-in tests, no live SQL or Docker required. Run `node --test test/performance/h03-target.test.mjs` from backend root.

## Current retained target (2026-12-20)

Container `smartdesk-h03-qa-pg17`, volume `smartdesk_h03_qa_pg17_data`, internal network `smartdesk-h03-qa-net`, internal address `172.20.0.2`; database `sdbench`; roles `sdmigrate`/`sdbenchqa`; SQL cluster `7721115286760177702`, data directory `/var/lib/postgresql/data`. Credentials/pins at `%LOCALAPPDATA%/SmartDesk/h03-qa`, outside Git; ACL current user/SYSTEM only. Do not print DSNs or passwords. Initial provisioning hit a Windows PowerShell random-byte API incompatibility before any Docker resources; fixed for .NET Framework and successfully retried using the empty private directory.

**BLOCKED:** requested HostConfig binding is `127.0.0.1:5435`, but active NetworkSettings port list is empty on this Docker internal network. Metadata guard rejects before opening host SQL connection. Do not weaken the check. Final provision script now detects this earlier; do not rerun it against retained resources. Network/container repair/recreation needs a bounded follow-up decision; preserve volume and cluster pins, do not reset/delete automatically.

Local-container read-only administrator verification confirms sdbench/cluster/data directory and zero public tables; this is **not runtime-login/host-endpoint proof**. Migration role received read-only `pg_control_system()` execute permission in sdbench. Runtime execute grant/new-table DML grants are not yet applied on this retained target. No schema migrations, fixtures, sessions, workers or benchmark requests created. No backup was made: migration path stopped before backup/schema access.

**30/30 guard unit tests PASS**, syntax checks PASS. Live runtime-role/schema/fixture/worker/cleanup guards and measurement runner remain **NOT IMPLEMENTED / NOT RUN**; these target helpers are not a complete benchmark runner. No timing/query-count/heap/payload metrics. `TicketsService` has its own auto-close lifecycle hook even without SlaWorkerService: the future benchmark module must suppress/prove absence of that hook without changing production behavior. Do not register the service instance with Nest lifecycle startup unchanged.

Next step: resolve active loopback publication safely on H03 only, refresh independently verified pins if necessary, prove QA-only login/identity, back up empty target and apply existing migrations. Then implement remaining runtime/fixture/resource guards, measurement runner, manifest cleanup and smoke100 per `D:/HKDN/Project/it-helpdesk/docs/ai/H03_PERFORMANCE_BASELINE.md`. No H03-B/H11 run is authorized by this checkpoint; environment is intended to be reusable for future approved A/B work.