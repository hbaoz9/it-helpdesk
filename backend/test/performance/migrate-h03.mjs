import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { connectTarget, privateRoot, migrationFiles, schemaFingerprint, inventory } from './h03-target.mjs';

let target;
try {
  target = await connectTarget('migration');
  const { client } = target;
  const counts = await inventory(client);
  if (Object.keys(counts).length) throw Error('New H03 database is not empty; migration refused');
  const backup = join(privateRoot(), 'before-migrations.dump');
  // Empty new database backup, dedicated local container only. No application DB access.
  const dump = execFileSync('docker', ['exec','--user','postgres','smartdesk-h03-qa-pg17','pg_dump','-U','postgres','-d','sdbench','-Fc']);
  writeFileSync(backup, dump, { flag: 'wx' });
  const files = migrationFiles();
  if (files.length !== 14) throw Error('Unexpected migration baseline');
  await client.end(); target = undefined;
  // Dedicated config never imports dotenv or references DATABASE_URL.
  const result = spawnSync(process.execPath, ['node_modules/prisma/build/index.js','migrate','deploy','--config','test/performance/prisma-h03.config.ts'], { cwd: join(import.meta.dirname,'../..'), env: { ...process.env, DATABASE_URL: '', SMARTDESK_H03_MIGRATION_DSN: (await import('./h03-target.mjs')).readPrivate('migration-dsn') }, encoding: 'utf8' });
  if (result.status !== 0) throw Error('Existing migration deploy failed; output suppressed');
  target = await connectTarget('migration');
  const applied = (await target.client.query('SELECT migration_name,checksum,finished_at,rolled_back_at FROM _prisma_migrations ORDER BY migration_name')).rows;
  if (applied.length !== files.length || applied.some((r,i) => r.migration_name!==files[i].name || r.checksum!==files[i].checksum || !r.finished_at || r.rolled_back_at)) throw Error('Migration checksum mismatch');
  await target.client.query(`REVOKE CREATE ON SCHEMA public FROM PUBLIC; GRANT USAGE ON SCHEMA public TO sdbenchqa;
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO sdbenchqa;
    GRANT INSERT,UPDATE,DELETE ON users,user_roles,sessions,categories,sla_policies,tickets,ticket_slas TO sdbenchqa;`);
  const baseline = { migrations: files, schema: await schemaFingerprint(target.client), counts: await inventory(target.client) };
  writeFileSync(join(privateRoot(),'schema-baseline.json'), JSON.stringify(baseline,null,2), { flag:'wx' });
  console.log(JSON.stringify({ migrationCount:applied.length, schema:baseline.schema, baselineCounts:baseline.counts, backup:'private before-migrations.dump', result:'PASS' }));
} catch { console.error('H03 migration gate failed; private target retained; inspect sanitized state before retry'); process.exitCode=1; }
finally { await target?.client.end(); }