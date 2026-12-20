// One benchmark pool, workers absent, one route/phase per window. A Prisma
// batch can serve multiple HTTP requests; its SQL is never split between them.
export function sqlMeter(BaseClient) {
  let active;
  class Client extends BaseClient {
    query(...args) {
      const window = active;
      if (!window) throw Error('SQL outside measurement window');
      window.started++;
      const finish = (error, result) => {
        window.finished++;
        if (error) window.failed++;
        else if (!Array.isArray(result?.rows)) window.missing++;
        else window.rowsReturned += result.rows.length;
      };
      const callback = args.at(-1);
      if (typeof callback === 'function') {
        args[args.length - 1] = function(error, result) {
          finish(error, result);
          return callback.apply(this, arguments);
        };
      }
      try {
        const result = super.query(...args);
        if (typeof callback === 'function') return result;
        return result.then(value => { finish(null, value); return value; },
          error => { finish(error); throw error; });
      } catch (error) { finish(error); throw error; }
    }
  }
  return { Client, async record(work) {
    if (active) throw Error('Overlapping measurement windows');
    active = { started: 0, finished: 0, failed: 0, missing: 0, rowsReturned: 0 };
    try {
      const result = await work();
      if (!active.started || active.started !== active.finished || active.missing || active.failed)
        throw Error('Incomplete SQL measurement');
      return { result, sqlCount: active.finished, rowsReturned: active.rowsReturned };
    } finally { active = undefined; }
  } };
}

export function checkResponse(id, echoed, status, payload) {
  if (id !== echoed) throw Error('Request correlation mismatch');
  if (status !== 200) throw Error('Unexpected HTTP status ' + status);
  const body = JSON.parse(payload);
  if (!body || typeof body !== 'object') throw Error('Missing response body');
}

// Stop scheduling on error, but await every outstanding request before cleanup.
export async function batch(count, concurrency, work) {
  const samples = [];
  let next = 0, failure;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (!failure && next < count) {
      const index = next++;
      try { samples[index] = await work(index); }
      catch (error) { failure ??= error; }
    }
  }));
  if (failure) throw failure;
  if (samples.length !== count) throw Error('Incomplete HTTP measurement');
  return samples;
}
