import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { batch, checkResponse, sqlMeter } from './h03-window.mjs';

class Driver {
  query(value, callback) {
    const pending = turn().then(() => {
      if (value instanceof Error) throw value;
      return value;
    });
    if (!callback) return pending;
    void pending.then(result => callback(null, result), callback);
  }
}
await test('overlapping calls include every driver completion, without allocating SQL to requests', async () => {
  const meter = sqlMeter(Driver), client = new meter.Client();
  let inflight = 0, peak = 0;
  const window = await meter.record(() => batch(12, 4, async id => {
    peak = Math.max(peak, ++inflight);
    await client.query({ rows: [1, 2] });
    await new Promise(resolve => client.query({ rows: [] }, resolve));
    inflight--;
    return id;
  }));
  assert.equal(peak, 4);
  assert.deepEqual(window, { sqlCount: 24, rowsReturned: 24, result: Array.from({length:12}, (_, i) => i) });
});
await test('HTTP correlation, status and response body must agree', () => {
  checkResponse('9', '9', 200, '{}');
  for (const args of [['9', null, 200, '{}'], ['9', '8', 200, '{}'], ['9', '9', 500, '{}'], ['9', '9', 200, 'null']])
    assert.throws(() => checkResponse(...args));
});
await test('reject missing, pending, malformed and failed SQL even when the caller catches the error', async () => {
  const meter = sqlMeter(Driver), client = new meter.Client();
  assert.throws(() => client.query({ rows: [] }), /outside/);
  for (const work of [() => {}, () => client.query({}), () => client.query(Error()).catch(() => {}), () => { client.query({ rows: [] }); }])
    await assert.rejects(meter.record(work), /Incomplete SQL/);
  await turn();
});
await test('abort scheduling on error and drain other requests before rejecting', async () => {
  const started = [], finished = [];
  await assert.rejects(batch(30, 3, async i => {
    started.push(i);
    if (!i) throw Error('http');
    await turn();
    finished.push(i);
  }), /http/);
  assert.deepEqual(started, [0, 1, 2]);
  assert.deepEqual(finished, [1, 2]);
});
