# H03-A.6 / conditional H03-B checkpoint

**Historical evidence.** The [consolidated H03 baseline](../../../docs/ai/H03_PERFORMANCE_BASELINE.md) supersedes the concurrent instrumentation blocker below. Keep these original smoke results and image pins separate from the revised harness.

Status: **PARTIAL; H03-B BLOCKED**. Leader acceptance not claimed. Branch
`feature/h03-performance-benchmark`, HEAD `903cc7b`. H02-D13 OPEN.

## Prerequisites and migration milestone

- Resolved missing engine. Separate image preparation uses digest-pinned Node
  24 base and unmodified backend lockfile (`npm ci --ignore-scripts`), explicit
  locked Prisma engine postinstall, Prisma client generation and Nest build.
  Build verifies linux/amd64, native argon2 load and generated client import.
  No dependency installs inside retained internal network. No new packages.
- Locked Prisma CLI/client/adapter 7.10.1. Node/OpenSSL/native dependencies work
  in the pinned base; no system package installation needed. Engine downloader
  checksum handling is Prisma's established mechanism. A.5 files unchanged.
- Migration image `sha256:afbb013d332fb0a11ccc0fa443d8130dff2dda42fd2b9a7bd15b406e6d414145`.
  Dedicated `sdmigrate`, no runtime DDL privileges. Existing 14 migrations
  deployed and names/checksums verified. Private pre-migration pg_dump retained.
  No reset, db push, new migrations, indexes or product edits.
- Runtime `sdbenchqa`: SELECT all public tables; INSERT/UPDATE/DELETE only
  users, user_roles, sessions, tickets, ticket_sla. No CREATE privilege added.
  Ownership/role membership restrictions and no other database CONNECT checked.
- Runner UID1000, read-only root, no mounts/ports, no default route, DNS loopback,
  cap-drop ALL/no-new-privileges, 512MiB/2CPU/64PIDs. Retained DB/network identity,
  directory and cluster `7721115286760177702` checked. No app/H02 access.

## Fixture and isolation

Deterministic UUID manifest for tickets, SLAs, 13 users, roles and session;
fixed creation epoch, eight statuses, four priorities/categories, SLA snapshots.
Baseline reference rows reused read-only. Explicit opt-in only; credentials
enter runner via stdin; no DATABASE_URL or dotenv configuration fallback.
Benchmark injects an explicit Prisma adapter into product controller/services;
production PrismaService is not instantiated. Real HTTP cookie authentication
and role guards execute. No AppModule, AI, Remote or SLA worker boot. Auto-close
bootstrap explicitly suppressed. Measurement connections default read-only.

Cleanup compares full owned ID sets and ticket links before manifest-ID-only
deletes in a transaction; refuses unexpected dependent rows. Three focused
fixture tests PASS. New scripts syntax checks PASS. Original 77 guard tests
reused historical A.5 evidence, not rerun. New orchestrator itself lacks a
dedicated full unit suite; validation is live execution plus fixture tests.

## Completed smoke: 100 tickets, concurrency 1, workers off

Smoke image `sha256:1ebe4a0cdb8053d990b981557c14de49bf83987c05afc239df6a154de8e42264`.
Each route: 1 first-use request, 3 warmups, 30 warm samples; total **102 actual
requests**, **90 measured warm requests**, all HTTP200, zero unexpected errors.

| Route | p50 ms | p95 ms | SQL/request | Returned SQL rows/request | Bytes/response |
|---|---:|---:|---:|---:|---:|
| Supervisor dashboard | 8.13 | 12.62 | 9 | 272 | 889 |
| Supervisor queue | 6.97 | 10.67 | 10 | 58 | 31,397 |
| SLA attention | 11.43 | 12.40 | 11 | 78 | 31,378 |

First-use latency: 276.85 / 23.79 / 18.37ms respectively; **not cold DB cache**.
Peak sampled cgroup memory 157,065,216 bytes (~149.8MiB); peak sampled process
RSS 199,995,392 bytes (~190.7MiB). Metrics differ in accounting. Memory sampled
at request boundaries, not continuous. CPU utilization and DB memory NOT RUN.
Raw samples and exact counts are in `h03-a6-benchmark-100-smoke.json`.

## Matrix failure and final safety checkpoint

100-ticket matrix attempted twice; no complete artifact produced. Bounded retry
classified failure as **Missing response or SQL instrumentation**, exit1,
not timeout, no Docker OOM flag. SQL attribution via AsyncLocalStorage and
pg.Client.query is not reliable at concurrent load. No latency/throughput or
error-rate result claimed for failed attempts; completed request count unknown.
Do not interpret the harness failure as an application bottleneck.

All nine 100/1k/10k × 1/10/30 matrix combinations lack accepted measurements;
100-ticket matrix attempts FAIL/PARTIAL; 1k/10k NOT RUN. Worker-on, requester/
technician, keyword search, activity history, assignment comparison, EXPLAIN
ANALYZE and frontend rendering NOT RUN. No forced unsupported combinations.

After failures, independent read-only inventory/identity **PASS**: schema hash
`c5b86c3d63f5e438d660042d957e118a9eb5864c049d803d375c9bff347ce03f`, every
table count equals post-migration baseline, tickets/users/sessions/SLAs/events/
notifications/audits all zero. All task-owned runners stopped; no OOM flags.
Final inventory uses separately attested image
`sha256:713c6d8505d97149ee47760f3c546703ec70683593a033d561a795e18203a8e5`.
No DB/container/volume/network replacement or unrelated cleanup performed.

## H11 priorities, reproducibility and next task

No demonstrated product bottleneck or valid before/after comparison. Dashboard
row volume (272 SQL rows for 889 payload bytes) and queue payload (~31KB) are
measurement leads only, **INCONCLUSIVE** for optimization priority at n=100.
First-use dashboard overhead is observable, but attribution requires profiling.
Do not implement H11 from this limited smoke.

Next: repair concurrency-safe SQL attribution and add tests, then rerun smoke
and matrix with identical route/query, fixture manifest, lock/source/image,
resource limits, pool max10, warmups3/sample count max(30,3×concurrency), worker
mode and clock assumptions. Current prepared image/source inventory is in
`h03-a6-image.json`; exact smoke image remains local and pinned in smoke artifact.
Preparation recipe includes all backend build dependencies for reproducibility;
image size/build overhead is not application runtime measurement. No A/B
optimization side exists. Routine prerequisite authorization is sufficient;
the blocker is repeated concurrent-instrumentation failure, not missing approval.
