import { readFileSync } from 'node:fs';
import { hostname, networkInterfaces } from 'node:os';
import { spawnSync } from 'node:child_process';
import pg from 'pg';
import { randomBytes, createHash } from 'node:crypto';
import { assertConfig, verifySql, migrationFiles, schemaFingerprint, inventory } from './h03-target.mjs';
import { fixtureManifest, seedFixture, assertOwnership, cleanupFixture } from './h03-fixture.mjs';

let client;
try {
  let input = '';
  for await (const part of process.stdin) input += part;
  const { optIn, dsn, pins, proof, mode, size = 100, concurrencies = [1] } = JSON.parse(input);
  const role = ['migrate', 'inventory', 'grants'].includes(mode) ? 'sdmigrate' : 'sdbenchqa';
  assertConfig(optIn, dsn, pins, role);
  const routes = readFileSync('/proc/net/route', 'utf8').trim().split('\n').slice(1);
  const ownIps = Object.values(networkInterfaces()).flat().filter(Boolean).map(i => i.address);
  if (process.getuid() !== 1000 || hostname() !== proof.runnerId.slice(0, 12) ||
      !ownIps.includes(proof.runnerHost) || routes.some(r => r.trim().split(/\s+/)[1] === '00000000') ||
      !/^NoNewPrivs:\s+1$/m.test(readFileSync('/proc/self/status', 'utf8'))) throw Error('A6 runner self-identity mismatch');
  const url = new URL(dsn); url.hostname = pins.serverHost; url.port = String(pins.serverPort);
  client = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 5000, statement_timeout: 5000, query_timeout: 7000, options: '-c default_transaction_read_only=on' });
  await client.connect();
  await verifySql(client, pins, role);
  const files = migrationFiles();
  if (files.length !== 14) throw Error('Migration inventory changed');
  if (mode === 'migrate') {
    if (Object.keys(await inventory(client)).length) throw Error('Nonempty target: initial migration refused');
    await client.end(); client = undefined;
    // Environment is constructed, not inherited from the host or application.
    const result = spawnSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy', '--config', 'test/performance/prisma-a6.config.ts'], {
      cwd: '/opt/h03', env: { PATH: process.env.PATH, HOME: '/tmp', CHECKPOINT_DISABLE: '1', PRISMA_HIDE_UPDATE_MESSAGE: '1', SMARTDESK_H03_MIGRATION_DSN: url.href },
      encoding: 'utf8', timeout: 120000, maxBuffer: 1024 * 1024,
    });
    if (result.status !== 0) throw Error('A6 migration deploy failed; credential-bearing output suppressed');
    client = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 5000, statement_timeout: 5000, query_timeout: 7000, options: '-c default_transaction_read_only=on' });
    await client.connect(); await verifySql(client, pins, role);
    const applied = (await client.query('SELECT migration_name,checksum,finished_at,rolled_back_at FROM _prisma_migrations ORDER BY migration_name')).rows;
    if (applied.length !== files.length || applied.some((r, i) => r.migration_name !== files[i].name || r.checksum !== files[i].checksum || !r.finished_at || r.rolled_back_at)) throw Error('Applied migration inventory mismatch');
    console.log(JSON.stringify({ result: 'PASS', mode, migrationCount: applied.length, migrations: files, schema: await schemaFingerprint(client), counts: await inventory(client) }));
  } else if (mode === 'grants') {
    await verifySql(client, pins, role);
    await client.query('BEGIN READ WRITE');
    try {
      await client.query(`REVOKE CREATE ON SCHEMA public FROM PUBLIC;
        GRANT USAGE ON SCHEMA public TO sdbenchqa;
        GRANT SELECT ON ALL TABLES IN SCHEMA public TO sdbenchqa;
        GRANT INSERT,UPDATE,DELETE ON users,user_roles,sessions,tickets,ticket_sla TO sdbenchqa;`);
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    await verifySql(client, pins, role);
    console.log(JSON.stringify({ result: 'PASS', mode, schema: await schemaFingerprint(client), counts: await inventory(client) }));
  } else if (mode === 'inventory' || mode === 'verify') {
    console.log(JSON.stringify({ result: 'PASS', mode, role, clusterId: pins.clusterId, schema: await schemaFingerprint(client), counts: await inventory(client) }));
  } else if (mode === 'benchmark') {
    const manifest = fixtureManifest(size);
    const baseline = JSON.parse(readFileSync('/opt/h03/test/performance/h03-migration-baseline.json', 'utf8'));
    const runtimeCounts = async () => {
      const result = {};
      for (const table of Object.keys(baseline.counts).filter(t => t !== '_prisma_migrations')) {
        if (!/^[a-z_]+$/.test(table)) throw Error('Invalid baseline table');
        result[table] = Number((await client.query(`SELECT count(*) n FROM "${table}"`)).rows[0].n);
      }
      return result;
    };
    const before = await runtimeCounts();
    if (Object.entries(before).some(([table,count]) => count !== baseline.counts[table]) || await schemaFingerprint(client) !== baseline.schema) throw Error('Pre-fixture baseline mismatch');
    const tokens = manifest.sessions.map(() => randomBytes(32).toString('base64url'));
    let seeded = false, measurement;
    await verifySql(client, pins, role);
    try {
      await seedFixture(client, manifest, tokens.map(token => createHash('sha256').update(token).digest('hex')));
      seeded = true;
      await assertOwnership(client, manifest);
      await verifySql(client, pins, role);
      const { measure } = await import('./h03-measure.mjs');
      measurement = await measure(url.href, tokens, size, concurrencies);
      if (concurrencies.length > 1 && measurement.result === 'PASS') {
        await verifySql(client, pins, role);
        // Untimed read-only diagnostic, not a reconstructed Prisma query.
        const plan = await client.query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT id FROM tickets ORDER BY created_at DESC, id DESC LIMIT 20');
        const summary = plan.rows[0]['QUERY PLAN'][0];
        const nodes = node => ({ type: node['Node Type'], rows: node['Actual Rows'], loops: node['Actual Loops'],
          sharedHits: node['Shared Hit Blocks'], sharedReads: node['Shared Read Blocks'], children: (node.Plans || []).map(nodes) });
        measurement.explain = { scenario: 'standalone newest 20 ticket IDs; not endpoint SQL',
          planningMs: summary['Planning Time'], executionMs: summary['Execution Time'], plan: nodes(summary.Plan) };
      }
    } finally {
      if (seeded) {
        await verifySql(client, pins, role);
        await cleanupFixture(client, manifest);
      }
    }
    await verifySql(client, pins, role);
    const after = await runtimeCounts();
    if (JSON.stringify(before) !== JSON.stringify(after) || await schemaFingerprint(client) !== baseline.schema) throw Error('Post-cleanup baseline mismatch');
    console.log(JSON.stringify({ ...measurement, mode, manifest, cleanup: 'PASS', postIdentity: 'PASS', schema: baseline.schema, counts: after }));
  } else throw Error('Unsupported A6 stage');
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally { await client?.end(); }
