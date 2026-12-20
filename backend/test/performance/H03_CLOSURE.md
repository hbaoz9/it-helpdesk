# H03-A — synthetic performance baseline

## H03-C consolidated result — PARTIAL, capacity gate reached (20 December 2026)

**8 of 9 worker-off size/concurrency combinations completed.** Nine routes per combination; 72 matrix route cases, 3,240 warm responses. Separate smoke: 3 cases, 90 warm responses. Including one lead-in and three excluded warmups per completed case, **3,630 HTTP 200, zero observed HTTP errors**. Failed historical A.6 attempts are not pooled. The 10k dashboard at C10 exceeded the 3,000 ms escalation limit; all 10k/C30 routes are **NOT RUN**. This was a latency gate, not an instrumentation error or OOM. No higher load is recommended on this configuration.

### Warm HTTP p95 (ms)

Each cell lists **C1 / C10 / C30**, not three trials. Per route: 30 / 30 / 90 warm samples respectively. Single closed-loop trial; not a production capacity or percentile guarantee.

| Route / role | 100 tickets | 1,000 tickets | 10,000 tickets |
|---|---:|---:|---:|
| dashboard | 32.1 / 133.4 / 250.3 | 72.1 / 424.7 / 1007.3 | 397.2 / 3591.3 / — |
| queue | 8.7 / 77.0 / 180.2 | 10.1 / 79.4 / 202.1 | 13.3 / 60.3 / — |
| sla | 15.5 / 65.6 / 180.0 | 27.0 / 69.2 / 398.0 | 49.0 / 383.9 / — |
| search | 9.7 / 51.7 / 160.7 | 10.3 / 56.1 / 192.4 | 14.6 / 73.5 / — |
| deep | 9.2 / 53.3 / 143.5 | 10.7 / 55.6 / 179.4 | 16.8 / 52.6 / — |
| requester | 7.4 / 38.2 / 107.8 | 6.8 / 42.4 / 190.9 | 13.1 / 44.1 / — |
| technician | 11.8 / 68.1 / 152.1 | 8.3 / 56.4 / 156.6 | 14.0 / 61.3 / — |
| activity | 5.9 / 34.1 / 80.5 | 5.0 / 65.4 / 95.6 | 6.5 / 34.0 / — |
| assignments | 6.2 / 42.1 / 85.0 | 6.0 / 41.6 / 124.2 | 26.4 / 246.7 / — |

Smoke dashboard/queue/SLA p95: 24.7 / 8.8 / 13.7 ms. First dashboard after fresh process in smoke, 100, 1k and 10k runs: 218.7 / 241.1 / 332.9 / 710.7 ms. Other C1 lead-ins are **route first use in a shared process**; later lead-ins are not first use. DB/OS caches were never flushed. No cold DB measurement or multi-restart cold percentile.

### H11 investigation priorities (not implemented)

1. **Dashboard materialization.** At C10, over the same 30 warm responses, SQL calls stayed at 270 while returned rows rose 8,160 → 79,050 → 787,800. At 10k/C10, 28,290 payload bytes total, p50 2,869 ms, p95 3,591 ms and 3.32 successful requests/s. Growing rows, not growing statement count, is the strongest lead; CPU, serialization and pool wait were not independently timed. Compare bounded database-side aggregation against unchanged dashboard results.
2. **SLA attention filtering.** At 10k/C10 p95 384 ms vs queue 60 ms; 330 vs 300 calls and 2,340 vs 1,740 returned rows per 30 responses. Returned rows do not count rows examined. Capture an untimed plan of the actual SLA page query before proposing an index or rewrite.
3. **Supervisor technician/assignment list.** At 10k/C10, 187,680 returned rows across 180 calls for 14,400 payload bytes; p95 247 ms. Investigate projected assignment counts rather than materializing full relations. Queue payload (~31 KB per response) is a secondary lead, not evidence of a network bottleneck.

Peak sampled memory across smoke and matrix: cgroup 265.0 MiB, process RSS 302.8 MiB; different accounting, request-boundary samples, not continuous. All full evidence includes heap, RSS, cgroup, bytes, elapsed time, throughput, HTTP sample IDs/status, latency and actual window SQL/row totals. No per-request SQL or rows-scanned claim. SQL units are driver calls on this benchmark's dedicated pg pool.

**QA-only EXPLAIN ANALYZE:** standalone newest-20 ticket-ID query, off the HTTP timing path: Limit → Incremental Sort → Index Scan, execution 0.068 ms at 100 and 0.098 ms at 1k. These plans are not dashboard or SLA plans. 10k plan NOT RUN after capacity gate. Worker-on NOT RUN: existing role cannot write worker events/notifications and current manifest cannot attribute and remove those effects. No grants or cleanup boundaries changed. Requester activity used an empty history; supervisor technician list is not a write/assignment-policy A/B. Login, asset/polling, browser/render, populated activity histories, DB memory/CPU and worker deltas are not established by this run.

### Reproducing an H11 comparison

Use the [pinned image/source manifest](../../backend/test/performance/h03-final-image.json), unchanged backend lock and retained isolated PostgreSQL 17 target; 14 prior migrations, pool max 10, DB 384 MiB/2 CPU, runner 512 MiB/2 CPU/64 PIDs. Use [guarded run sequence](../../backend/test/performance/h03-final-run.ps1), [exact route order, URLs and sampling](../../backend/test/performance/h03-measure.mjs) and [fixture recipe](../../backend/test/performance/h03-fixture.mjs): deterministic tickets and SLA snapshots, 13 users, three role-specific sessions, worker absent, live SLA evaluation clock. For B change only the candidate and record its separate source/image pins. Recheck output equivalence including SLA classifications; match or control clock, host load, cache/first-use state and route order. Compare at matching completed cells, repeat paired independent trials before accepting a gain; do not extrapolate 10k/C30. No B-side performance claim. Do not run against any application/H02 target.

### Evidence and final disposition

- Current samples: [smoke](../../backend/test/performance/h03-final-2026-12-19T21-41-35-258Z-benchmark-100-smoke.json), [100](../../backend/test/performance/h03-final-2026-12-19T21-42-16-289Z-benchmark-100-matrix.json), [1k](../../backend/test/performance/h03-final-2026-12-19T21-43-03-272Z-benchmark-1000-matrix.json), [10k](../../backend/test/performance/h03-final-2026-12-19T21-44-06-331Z-benchmark-10000-matrix.json). Warm counts, unique HTTP IDs, payload totals, successful status and observed SQL reconciled for all 75 completed cases.
- [Pre-run verification](../../backend/test/performance/h03-final-2026-12-19T21-41-00-415Z-verify.json) and [independent final verification](../../backend/test/performance/h03-final-2026-12-19T21-44-38-592Z-verify.json): identity, schema and baseline counts PASS. Manifest cleanup and post-identity PASS after each load. No benchmark runner active; final runner exited, OOM=false. Dedicated QA resources retained.
- Remaining Leader decision: accept worker-off capacity-limited baseline with exclusions, or scope an independently verifiable worker fixture and additional scenarios. H02-D13 remains OPEN. No H11, product, schema, migration or index change.

## H03 final measurement contract

The benchmark-owned pg pool counts every completed driver query and its returned rows within a single isolated route/phase. Concurrent Prisma batches may serve multiple HTTP requests, so no request-level SQL counts or percentiles are reported. Latency, identity echo, HTTP status and payload are per request. Windows reject zero observations, unfinished SQL, missing rows or driver failures. Seven database-free harness/fixture checks passed. Earlier smoke figures below are historical.

## H03-A.6 continuation / roadmap checkpoint (20/12/2026)

**PARTIAL:** internal migration prerequisites resolved; existing migrations14/14
and worker-off smoke100 PASS. Full evidence, metrics, reproducibility and gaps:
`backend/test/performance/H03_A6_REPORT.md`. Dashboard/queue/SLA warm p95 at C1:
12.62/10.67/12.40ms (30 samples each); SQL/request9/10/11, no unexpected errors.
All fixture rows cleaned, final schema/counts and identity PASS. A.5 retained.

**H03-B BLOCKED:** 100-ticket matrix failed twice on concurrent SQL attribution
(`Missing response or SQL instrumentation`); higher datasets NOT RUN. No valid
matrix measurements, worker-on, EXPLAIN or full approved-route coverage yet.
Next roadmap step is instrumentation repair and focused tests, not H11 product
optimization. No demonstrated bottleneck; A/B optimization conclusions remain
INCONCLUSIVE. All owned runtimes stopped; H02-D13 OPEN; acceptance Leader-only.

## H03-A.6 baseline / roadmap checkpoint — blocked (historical, superseded above)

- **BLOCKED, incomplete implementation:** capability preflight against accepted A.5 image metadata exits 1 with `H03_MIGRATION_ENGINE_ABSENT`. Its dependency closure is pg-only; the existing deploy wrapper needs Prisma and targets unavailable host-loopback. No migration executor or fixture/benchmark runner completion is claimed.
- **PASS:** seven new readiness unit tests and syntax check. Explicit opt-in, pinned image/platform and inventory of 14 existing migration checksums enforced; missing engine rejected. Dependency presence alone cannot authorize writes. This is public-file inspection, not live SQL/image attestation. A.5's 77/77 guards and identity are historical evidence, not rerun.
- **Environment:** branch/HEAD `feature/h03-performance-benchmark` / `903cc7b`; accepted image/configuration unchanged (linux/amd64, 512MiB/2CPU/64 PIDs). Retained runner observed stopped, OOMKilled=false. No processes started, credentials read, SQL or DB writes; no cleanup needed. Post-run SQL identity NOT RUN.
- **Cases:** smoke 100 NOT RUN. All nine combinations of 100/1k/10k tickets and concurrency 1/10/30 NOT RUN, including cold/warm and worker-off/on variants. Actual request samples: 0. SQL count, rows, latency, memory usage, response payload and error rate: NOT RUN, not zero-valued measurements.
- **Bottlenecks / H11:** none measured; no evidence-backed optimization ranking. Supervisor dashboard and queue remain measurement priorities only. No H11 implementation.
- **A/B reproducibility:** retain exact accepted image/lock/source identities and resource limits; future runs must share deterministic fixture manifest, migration checksums, route/filter, dataset, concurrency, warm-up/sample count and worker mode. No runnable benchmark A/B configuration exists yet; capability tests are not performance samples.
- **Roadmap:** A.6 PARTIAL/BLOCKED at migration capability; guarded executor, fixtures, smoke and cleanup pending. H03-B NOT RUN; performance acceptance blocked; H11 deferred; H02-D13 OPEN. Next work: reproducible attested internal Prisma runtime, then guarded backup/deploy, per-write target verification and fixture/runner completion. No DB reset, new migration or manual DDL attempted. Current conditional H03-B authorization supersedes the older authorization-status text below, but its gates were not met.

2026-12-20 UTC+07. **PARTIAL: design recorded; smoke BLOCKED / NOT RUN.** Not H03 acceptance or H03-B authorization.

## H03-A.5: approved Option B runtime evidence

- Current Leader approved containerized runtime. H03-A.4 artifact absent locally; no missing review details inferred. Original DB container/volume/cluster/credentials/internal network/pins preserved. Separate internal-topology guards; old loopback guard unchanged. No relay/public ports/app or H02 session/fallback.
- **PASS:** image prepared outside internal network, digest-pinned Node and integrity-checked backend-lock dependency closure, no lifecycle scripts. Image `sha256:601209b7e9e0c613e3316d7a980e5a5d1c9800ae9ee48537120ecf75e9c86b66`, linux/amd64, Node24.22.0/pg8.23.1. Full base/source/lock/dependency pins: `backend/test/performance/h03-runtime-image.json`.
- **A/B envelope:** runtime 512MiB/2CPU/64PIDs, uid1000, read-only root, cap-drop ALL/no-new-privileges, no ports/mounts/proxy/restart/logging. Sole internal network/no default route; loopback-only upstream DNS prevents external forwarding, pinned DB IP needs no DNS. DB limits unchanged 384MiB/2CPU. Reuse exact image/settings for H03/H11; host contention, warm/cold state, statistics/workers remain separate measurement controls.
- **PASS:** 77/77 focused guards; live runner read-only SQL verifies `sdbench`, current/session `sdbenchqa`, `172.20.0.2:5432`, cluster `7721115286760177702`, restricted role/no memberships/no other DB CONNECT. Separate H03-local read-only SQL confirms data directory and 0 public tables. Docker metadata before/after verifies DB ID/image/volume/network and exactly DB+runner peers; runner self-checks hostname/IP/uid/routes/NoNewPrivs. Retained runner stopped after check. Exact evidence in `backend/test/performance/h03-runtime-evidence.json`; commands/lifecycle in tooling README.
- **NOT PASS:** host loopback still unavailable, not repaired/certified. External-service probes not run; isolation verified structurally. No migrations/fixtures/benchmark/product startup/worker/cleanup proof. Migration wrapper still loopback-only and blocked; measurement runner incomplete. Runtime connectivity supersedes only that earlier blocker, not schema/fixture/worker prerequisites. No H03 acceptance/H03-B/H11 execution. H02-D13 **OPEN**.

## H03-A.2 continuation — current status

Leader approved dedicated H03 provisioning. Created `smartdesk-h03-qa-pg17`, `smartdesk_h03_qa_pg17_data`, internal `smartdesk-h03-qa-net`, `sdbench`, separate migration/runtime logins. Credentials/pins outside Git with current-account/SYSTEM ACL. Cluster `7721115286760177702`, address `172.20.0.2`, data directory `/var/lib/postgresql/data`. Local-container read-only admin check confirmed empty public schema. Original missing-config blocker below is historical; **current blocker is active endpoint mismatch**: requested loopback 5435 binding exists in HostConfig but Docker active port list is empty. Stop gate triggered before host SQL connection; no migration/backup/fixture/load.

Guarded target/migration tooling and 30/30 passing unit tests now exist under `D:/HKDN/Project/it-helpdesk/backend/test/performance/`; JS syntax and PowerShell parsing PASS. Fixture/runtime/measurement runner remains incomplete, not a completed deliverable. Full state and exact safe resumption in that directory's README. All benchmark metrics/post-fixture cleanup still NOT RUN; no fixtures created. Provisioning resources retained intentionally for reuse, not removed. Do not repair endpoint by weakening guards. H02-D13 OPEN; application/H02 DB untouched, UML stash preserved, no acceptance/H03-B.

## Baseline and scoped comparison

- Root `D:/HKDN/Project/it-helpdesk`; initial `develop` HEAD `903cc7b1052ed6341c8d94253ba325a72ef17bf7`, index/tracked tree clean. Created only `feature/h03-performance-benchmark` at that SHA.
- Existing untracked AI documents preserved; UML stash object `3a7d4316daa0c3c744cbd4c610ca00886f68c917` preserved. No stage/commit/push/merge/deploy.
- Read official V2 D03 (`D:/HKDN/Project/SMARTDESK_AUDIT_REPORT/13_MASTER_DECISION_LOG_V2.md`), report `04_PERFORMANCE_AUDIT.md`, relevant HANDOFF/PROJECT_MAP. Historical HMR browser samples are not an API baseline.
- H06 `9cad4b5`: frontend test/Windows Agent CI gates; E2E `fileParallelism: false` serializes files, not request concurrency or background workers. No performance improvement inferred.
- H02 `903cc7b`: worker registration adds a 60-second background writer, batches of 100, retries and account/ticket locks. Test mode prevents automatic timer startup, not explicit batch calls. Admin locking may affect setup contention. Historical H02 20/20 E2E is correctness evidence, not H03 target proof/write permission. **H02-D13 OPEN**; no evidence altered.
- Dashboard still materializes all ticket projections with SLA/policy plus technician assignment relations. Two Prisma calls do not prove two SQL queries. Over-fetch/scaling risk is **not demonstrated N+1**.

## Current guard evidence and exact blocker

Read-only Docker metadata:

| Identity | QA candidate | Application (metadata only) |
|---|---|---|
| Container | smartdesk-h02-qa-pg17 | it-helpdesk-db-1 |
| Published endpoint | 127.0.0.1:5434 | 127.0.0.1:5433 — forbidden target |
| Network/internal IP | smartdesk-h02-qa-net / 172.19.0.2 | it-helpdesk_default / 172.18.0.2 |
| Data volume | smartdesk_h02_qa_pg17_data | it-helpdesk_pgdata |

Volume sources and networks are distinct. Both mount at `/var/lib/postgresql/data` inside their own containers; identical container paths are not shared storage. This does not attest live SQL cluster, role, schema or fixture ownership.

**Blocker:** current environment has no `SMARTDESK_QA_ISOLATED`, `SMARTDESK_H02_QA_DSN`, `SMARTDESK_H02_QA_CLUSTER_ID`, `SMARTDESK_H02_QA_SERVER_HOST`, `SMARTDESK_H02_QA_SERVER_PORT`, or dedicated H03 DSN. No explicit H03 target/fixture manifest supplied. Do not retrieve credentials from private H02 mount files, infer permission from container existence or fall back to `DATABASE_URL`. H02 guard was inspected, not executed; it does not prove H03 schema/volume/runtime boundaries.

No SQL connection, application DB access, server boot, worker, fixture write, migration, seed or load attempted. `docker exec smartdesk-h02-qa-pg17 postgres --version` inspected a binary only, not a DB session. Cleanup not required: zero fixtures created. Post-fixture identity/zero-residue checks **NOT RUN**, not PASS.

## Reproducible specification — not implemented/executed

### Preflight, all mandatory before writes

1. Obtain explicit H03 target manifest and QA-only credentials through approved local channel. Pin loopback endpoint, DB, login/effective role, independent internal address/port, SQL system identifier, container/image, network, physical data mount and permitted schema. Never load app `.env`, import AppModule/PrismaService or invoke app startup scripts. No DSN fallback.
2. Inspect mounts/networks read-only, connect only to explicitly authorized QA with a dedicated adapter and verification sessions set read-only. Compare current_database/current_user/session_user, server endpoint and cluster identifier. Prove non-superuser/no elevated flags or memberships/no CONNECT to other DBs. Independently attest data directory without elevating fixture credentials. Fail closed and sanitize errors.
3. Verify schema/search_path, required tables/columns/enums and 14 baseline migration checksums against repository; no migrations or drift repair. Require empty synthetic domain except explicitly approved immutable role baseline. Inventory aggregate counts only. Prefix filtering is insufficient because dashboard queries are unscoped; refuse existing H02/other data that could enter results.
4. Prove no competing app/worker clients via sanitized target activity and dedicated runtime ownership. Benchmark-only Nest module must use actual controller/services/AuthGuard/RolesGuard with verified injected QA client, no AppModule/TicketsModule/SlaWorkerService. Prove no timer/worker registration; omit AI/Remote providers/integrations. Do not replace authorization with an always-allow guard.
5. Manifest exact fixture IDs, run ID, expected counts, schema fingerprint and target identity. Guard tests reject missing/wrong target, elevated role, shared volume, schema mismatch, contaminated fixture domain and worker registration without application DB connections. Runner defaults to preflight-only and rejects scales other than 100 for this task; explicit smoke mode required to write. No runner exists yet, so these guards are requirements, not PASS claims.

### Fixture design

- Seed `h03-a-903cc7b-v1`; logical clock `2026-12-20T00:00:00.000Z`. Record generator revision and ordered fixture digest. Deterministically derive IDs from seed/entity ordinal; abort on collision. Unique run ID tracks ownership without changing distributions.
- Matrix: 100/1,000/10,000 tickets × concurrency 1/10/30 subject to capacity. **Only 100 eligible now**; larger scales design-only.
- Fixed supporting set: 10 requesters, 10 technicians, 30 supervisors (one session per possible virtual user), one category, four synthetic SLA policies, one snapshot per ticket. Existing role codes only, no RBAC changes. `.example.test` identities; fixed-width synthetic title 64 and description 256 UTF-8 bytes.
- Cycle eight statuses and four priorities with independent ordinal formulas; publish exact resulting counts. Assign ASSIGNED/IN_PROGRESS/WAITING_REQUESTER/RESOLVED/CLOSED round-robin to technicians; other statuses unassigned. LOW impact/urgency are explicit fixture inputs; no API workflow mutation.
- Fixed-clock createdAt, consistent target minutes/due dates and first-response/completion timestamps. Rotate active SLA age fractions 0.5/0.9/1.1; terminal MET/BREACHED variants explicit. Assert snapshot/dashboard distribution before timing. No production policy edits or inference from current priority.
- No assets/attachments/AI/Remote/notifications/events in primary fixtures. Sessions/memberships are manifest-owned. Asset/login/polling scenarios require separate bounded fixture specification.

### Runtime and sampling

- Primary: actual `GET /api/v1/tickets/supervisor/dashboard` as authenticated SUPERVISOR through unchanged guards. Benchmark-only in-process Supertest HTTP lifecycle, no external listener/application URL. Excludes TCP/TLS/WAN. Verify requester/technician denial outside measured samples.
- Secondary design-only: ticket first/deep pages, search and assigned-SLA filters with fixed role/query/page/limit/expected counts. Login/assets/polling, production bundle and browser page-load remain later independent runs; D03 coverage is incomplete without them.
- First request after fresh runtime/client is **process-cold**, not DB/OS-cache cold. Later full run: at least five separate restarts; keep cold samples separate. No cache flushing or shared infrastructure restart. Never derive cold p95 from one request.
- Warmup: 20 sequential excluded calls, then 10 excluded ramp-up calls per virtual user for each concurrency cell. Closed-loop, no think time: 100 measured calls per virtual user (100/1,000/3,000 total). Three independent measured trials; preserve trial boundaries. No parallel suite files; no combined cold/warm or concurrency distributions.
- Smoke starts at 100 tickets/concurrency 1. Review resource/error evidence before 10 then 30 on same scale. Proposed stop limits: host free RAM <1 GiB, benchmark RSS >512 MiB, identity/fixture/worker invariant failure, repeated 10-second timeouts or unexpected server error. Stop scheduling, bounded drain, then verify/clean. Skipped cells stay NOT RUN; concurrency 30 not guaranteed.
- Freeze only application SLA evaluation clock, not latency/timer clocks, via scoped test clock (no product changes). Record pool max (proposed 10), heap limit, process count, fixture counts and competing workloads per trial. Closed-loop throughput is not open-loop/coordinated-omission-corrected capacity.

### Measurement contract

- Request duration includes auth, handler and serialization. Nearest-rank p95 = sorted sample at `ceil(0.95*n)-1`. Report n/p50/p95/max, failure/timeout durations and all-attempt error rate separately. Throughput = successes/measured wall seconds; attempts/sec separately. Never omit failures silently.
- Count actual SQL statements including session/role queries, not Prisma calls. Benchmark-only pg pool instrumentation must cover Prisma transaction/batch paths. Async request context attribution must reconcile summed requests with total SQL delta. Otherwise label only cell totals/average, no invented per-request query p95. Never retain SQL parameters/tokens.
- Rows fetched: driver SELECT result rowCount plus separate materialized ticket/SLA/policy/assignment object counts. Embedded JSON rows differ from SQL rows; neither equals DB rows scanned. Require observed query growth before N+1 claims. Optional EXPLAIN ANALYZE is separately authorized, untimed, read-only fixture-only work, never mixed into latency samples.
- Heap: sample heapUsed/RSS every 50 ms, baseline/peak/post-trial/post-cleanup; record possible missed spikes and host free RAM. RSS is not heap. Forced GC, if used, must use identical flags/protocol in both comparisons.
- Payload: actual serialized UTF-8 response bytes min/median/max; no gzip or transfer-size claims from in-process HTTP. Assert totals/status/priority/SLA invariants and unchanged shape.
- Sanitized aggregate artifacts only: SHA/dirty state, seed/digest/logical clock, OS/hardware/tool versions, image/target fingerprints, runtime flags/pool, warmup/sample/trial counts, duration/queries/rows/payload/heap/errors/throughput. No raw bodies, private records, SQL values or secrets.
- Primary worker state: **absent**. Future worker-on experiment needs separate authorization/reset and explicit batch/event/notification counts. Do not subtract assumed worker cost from mixed runs.

### Cleanup and post-identity

Stop scheduling, drain requests, close runtime. Re-verify target before deletion; refuse cleanup on identity mismatch. Transactionally delete only manifest-owned dependencies then tickets/snapshots/policies/category/memberships/sessions/users in FK-safe order. Never truncate/reset or delete by broad prefix. Prove IDs absent, immutable baseline counts/digests unchanged and no unexpected events/notifications; re-verify identity and disconnect. On cleanup failure retain manifest securely, report residual counts/owner action and do not claim clean.

## Actual environment and results

Windows 11 Home Single Language 10.0.26300; Ryzen 5 5600H 6 cores/12 threads; RAM 14,528,572 KiB visible, 1,731,060 KiB free at inspection (capacity concern, not test). Node 24.22.0; npm 11.19.1; installed Nest core 12.4.0, Prisma client/pg adapter 7.10.1, pg 8.23.1, Vitest 4.1.12, TypeScript 6.0.3, Supertest 7.3.2; Docker 29.9.2; QA PostgreSQL binary 17.11. Image `sha256:ff87138949ad9a46f32ff23bd6852b52ce024a13dffe9b4087be98292cdd3b4f`.

| Evidence | Current result |
|---|---|
| Git baseline / scoped H02-H06 review | PASS (inspection) |
| Separate Docker volume/network | PASS (metadata only) |
| Explicit authorized QA configuration | BLOCKED: absent |
| SQL role/DB/cluster/schema/fixture/runtime proof | NOT RUN |
| Fixture writes / warmup / measured requests | 0 / 0 / 0 |
| 100 tickets concurrency 1/10/30 | NOT RUN / NOT RUN / NOT RUN |
| 1k/10k all concurrency | NOT RUN (design only) |
| p95/queries/rows/heap/payload/errors/throughput | NOT RUN; no numeric baseline |
| Fixture cleanup / post-fixture SQL identity | NOT RUN; no fixtures created |
| Product/schema/migration/index changes | NONE |

Next bounded step: Leader/DBA supplies explicit H03 QA manifest/credentials and approved empty fixture boundary. Resume read-only verification, then implement/test the isolated runner and guards; smoke 100 only after every gate passes. No H03-B or acceptance claim.
