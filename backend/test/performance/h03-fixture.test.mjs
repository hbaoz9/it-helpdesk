import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureId, fixtureManifest, assertOwnership, cleanupFixture } from './h03-fixture.mjs';

await test('fixture manifest deterministic and bounded', () => {
  assert.deepEqual(fixtureManifest(100), fixtureManifest(100));
  assert.throws(() => fixtureManifest(101), /Unsupported/);
  assert.equal(new Set(fixtureManifest(10000).tickets).size, 10000);
  assert.match(fixtureId('ticket', 1), /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-8[a-f0-9]{3}-[a-f0-9]{12}$/);
});
await test('ownership refuses missing or unrelated rows', async () => {
  await assert.rejects(assertOwnership({ query: async () => ({ rows: [] }) }, fixtureManifest(100)), /ownership/);
  await assert.rejects(assertOwnership({ query: async () => ({ rows: [{id:'foreign'}] }) }, fixtureManifest(100)), /ownership/);
});
await test('cleanup rolls back before deleting on ownership failure', async () => {
  const queries = [];
  const client = { query: async sql => { queries.push(sql); return { rows: [] }; } };
  await assert.rejects(cleanupFixture(client, fixtureManifest(100)), /ownership/);
  assert.equal(queries.at(-1), 'ROLLBACK');
  assert.equal(queries.some(sql => sql.startsWith('DELETE')), false);
});