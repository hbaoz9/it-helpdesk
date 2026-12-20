import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Pure capability gate. Never opens a connection, starts a runtime or writes files.
export function assertMigrationReadiness(optIn, image, migrations) {
  if (optIn !== 'sdbench-h03') throw Error('H03 explicit opt-in required');
  if (!/^sha256:[a-f0-9]{64}$/.test(image?.image ?? '') ||
      image.platform !== 'linux/amd64') throw Error('H03 pinned runtime required');
  if (migrations.length !== 14 || new Set(migrations.map(m => m.name)).size !== 14 ||
      migrations.some(m => !/^[a-f0-9]{64}$/.test(m.checksum))) {
    throw Error('H03 existing migration inventory mismatch');
  }
  if (!image.dependencies?.['node_modules/prisma']) {
    throw Error('H03_MIGRATION_ENGINE_ABSENT: accepted runtime contains no Prisma migration engine; no write attempted');
  }
  // Dependency presence alone cannot authorize a deploy. A future executor must
  // attest the actual engine and verify target identity before each write stage.
  throw Error('H03_INTERNAL_MIGRATION_EXECUTOR_UNVERIFIED: no write attempted');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    // Reject before even reading public inventory when opt-in is absent.
    if (process.env.SMARTDESK_H03_OPT_IN !== 'sdbench-h03') throw Error('H03 explicit opt-in required');
    const root = import.meta.dirname;
    const migrationRoot = join(root, '../../prisma/migrations');
    const migrations = readdirSync(migrationRoot, { withFileTypes: true })
      .filter(entry => entry.isDirectory()).map(entry => ({
        name: entry.name,
        checksum: createHash('sha256').update(readFileSync(join(migrationRoot, entry.name, 'migration.sql'))).digest('hex'),
      })).sort((a, b) => a.name.localeCompare(b.name));
    const image = JSON.parse(readFileSync(join(root, 'h03-runtime-image.json'), 'utf8'));
    assertMigrationReadiness(process.env.SMARTDESK_H03_OPT_IN, image, migrations);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}