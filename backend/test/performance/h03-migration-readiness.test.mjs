import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertMigrationReadiness } from './h03-migration-readiness.mjs';

const image = { image: 'sha256:' + 'a'.repeat(64), platform: 'linux/amd64', dependencies: { 'node_modules/pg': '8.23.1' } };
const migrations = Array.from({ length: 14 }, (_, i) => ({ name: `migration-${i}`, checksum: 'b'.repeat(64) }));
test('requires explicit H03 opt-in', () => {
  assert.throws(() => assertMigrationReadiness(undefined, image, migrations), /opt-in/);
});
test('refuses an unpinned runtime', () => {
  assert.throws(() => assertMigrationReadiness('sdbench-h03', { ...image, image: 'latest' }, migrations), /pinned/);
});
test('refuses changed migration count', () => {
  assert.throws(() => assertMigrationReadiness('sdbench-h03', image, migrations.slice(1)), /inventory/);
});
test('refuses duplicate migration names', () => {
  assert.throws(() => assertMigrationReadiness('sdbench-h03', image, migrations.map(() => migrations[0])), /inventory/);
});
test('refuses invalid checksums', () => {
  assert.throws(() => assertMigrationReadiness('sdbench-h03', image, migrations.map(m => ({ ...m, checksum: '' }))), /inventory/);
});
test('accepted pg-only runtime cannot execute Prisma migrations', () => {
  assert.throws(() => assertMigrationReadiness('sdbench-h03', image, migrations), /H03_MIGRATION_ENGINE_ABSENT/);
});
test('a dependency label alone never authorizes migration execution', () => {
  assert.throws(() => assertMigrationReadiness('sdbench-h03', { ...image, dependencies: { prisma: 'x', 'node_modules/prisma': 'x' } }, migrations), /EXECUTOR_UNVERIFIED/);
});