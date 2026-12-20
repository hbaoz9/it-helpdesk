import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readPrivate, privateRoot, assertConfig } from './h03-target.mjs';
import { assertInternalMetadata, limits } from './h03-internal.mjs';

const root = import.meta.dirname;
const docker = (args, input, timeout = 20000, binary = false) => {
  const r = spawnSync('docker', args, { input, encoding: binary ? undefined : 'utf8', timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
  if (r.status !== 0) {
    const known = ['Unexpected HTTP status', 'Incomplete SQL measurement', 'Request correlation mismatch', 'SQL outside measurement window', 'Runtime capacity safety threshold exceeded', 'Fixture ownership mismatch', 'Post-cleanup baseline mismatch', 'H03 competing client detected'];
    const reason = known.find(message => String(r.stderr).includes(message));
    throw Error('A6 Docker ' + args[0] + ' failed; status=' + r.status + '; signal=' + r.signal + '; timeout=' + (r.error?.code === 'ETIMEDOUT') + (reason ? '; ' + reason : '; output suppressed'));
  }
  return binary ? r.stdout : r.stdout.trim();
};
const inspect = id => JSON.parse(docker(['inspect', id]))[0];
let owned;
try {
  if (process.env.SMARTDESK_H03_OPT_IN !== 'sdbench-h03') throw Error('H03 explicit opt-in required');
  const mode = process.argv[2];
  if (!['inventory', 'verify', 'migrate', 'grants', 'benchmark'].includes(mode)) throw Error('Unsupported A6 mode');
  const size = Number(process.argv[3] || 100);
  const concurrencies = process.argv[4] === 'matrix' ? [1, 10, 30] : [1];
  const pins = JSON.parse(readPrivate('identity.json'));
  const role = ['verify', 'benchmark'].includes(mode) ? 'sdbenchqa' : 'sdmigrate';
  const dsn = readPrivate(role === 'sdbenchqa' ? 'runtime-dsn' : 'migration-dsn');
  assertConfig(process.env.SMARTDESK_H03_OPT_IN, dsn, pins, role);
  const image = JSON.parse(readFileSync(join(root, 'h03-final-image.json'), 'utf8'));
  const name = 'smartdesk-h03-runtime-a6-' + image.image.slice(7, 19);
  const runtimeRecord = join(root, name + '.json');
  const source = image.files.map(([path]) => [path, createHash('sha256').update(readFileSync(path.startsWith('tooling/') ? join(root, path.slice(8)) : path === 'Dockerfile' ? join(root, 'Dockerfile.h03-a6') : join(root, '../..', path))).digest('hex')]).sort();
  if (createHash('sha256').update(JSON.stringify(source)).digest('hex') !== image.sourceSha256 || inspect(image.image).Id !== image.image) throw Error('A6 image/source attestation mismatch');
  const accepted = JSON.parse(readFileSync(join(root, 'h03-runtime-evidence.json'), 'utf8'));
  const db = inspect(pins.container), net = JSON.parse(docker(['network', 'inspect', pins.network]))[0];
  if (db.Id !== accepted.dbId || net.Id !== accepted.runner.networkId || !net.Internal || Object.keys(net.Containers).some(id => id !== db.Id)) throw Error('Retained isolation mismatch');
  // Local H03 admin connection is read-only and only checks directory/identity.
  const directory = () => {
    const r = JSON.parse(docker(['exec', '-u', 'postgres', pins.container, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-d', 'sdbench', '-c',
      "BEGIN READ ONLY; SET LOCAL statement_timeout='5s'; SELECT json_build_object('database',current_database(),'cluster',(pg_control_system()).system_identifier::text,'directory',current_setting('data_directory')); ROLLBACK;"]));
    if (r.database !== pins.database || r.cluster !== pins.clusterId || r.directory !== pins.dataDirectory) throw Error('A6 SQL directory mismatch');
  };
  directory();
  const existing = docker(['ps', '-aq', '--no-trunc', '--filter', 'name=^/' + name + '$']);
  if (existing) {
    const prior = JSON.parse(readFileSync(runtimeRecord, 'utf8'));
    if (existing !== prior.runnerId || inspect(existing).State.Running || inspect(existing).Image !== image.image) throw Error('Unknown, active or stale A6 runtime');
    owned = existing;
  } else {
    owned = docker(['create', '--name', name, '--network', pins.network, '--user', '1000:1000', '--dns', '127.0.0.1', '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges', '--memory', String(limits.memory), '--cpus', '2', '--pids-limit', String(limits.pids), '--restart=no', '--log-driver=none', image.image]);
    writeFileSync(runtimeRecord, JSON.stringify({ runnerId: owned, image: image.image, dbId: db.Id, networkId: net.Id }, null, 2) + '\n', { flag: 'wx' });
  }
  docker(['start', owned]);
  const runtime = { runnerId: owned, dbId: db.Id, networkId: net.Id, image: image.image };
  const check = () => {
    const runner = inspect(owned);
    if (runner.Name !== '/' + name) throw Error('A6 runner name mismatch');
    // A5's strict structural contract is reused unchanged, with only this
    // separately attested task-owned runner's validated name normalized.
    const normalized = { ...runner, Name: '/smartdesk-h03-runtime' };
    const ids = docker(['ps', '-aq']).split(/\s+/).filter(Boolean);
    return assertInternalMetadata(inspect(pins.container), JSON.parse(docker(['network', 'inspect', pins.network]))[0], normalized, pins, runtime, JSON.parse(docker(['inspect', ...ids])));
  };
  const execute = stage => JSON.parse(docker(['exec', '-i', owned, 'node', '/opt/h03/test/performance/h03-a6-entry.mjs'], JSON.stringify({ optIn: process.env.SMARTDESK_H03_OPT_IN, dsn, pins, proof: check(), mode: stage, size, concurrencies }), stage === 'benchmark' ? 300000 : 150000));
  const before = mode === 'benchmark' ? undefined : execute(mode === 'verify' ? 'verify' : 'inventory');
  if (mode === 'migrate') {
    if (Object.keys(before.counts).length) throw Error('Nonempty database: initial migration refused');
    directory(); check();
    const backup = docker(['exec', '--user', 'postgres', pins.container, 'pg_dump', '-U', 'postgres', '-d', 'sdbench', '-Fc'], undefined, 30000, true);
    writeFileSync(join(privateRoot(), 'a6-before-migrations.dump'), backup, { flag: 'wx' });
  }
  directory();
  const result = ['migrate', 'grants', 'benchmark'].includes(mode) ? execute(mode) : before;
  check(); directory();
  const record = { checkedAt: new Date().toISOString(), image: image.image, sourceSha256: image.sourceSha256, limits, ...result };
  writeFileSync(join(root, 'h03-final-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + mode + (mode === 'benchmark' ? '-' + size + '-' + (concurrencies.length === 1 ? 'smoke' : 'matrix') : '') + '.json'), JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ result: record.result, mode, image: image.image, schema: record.schema, counts: record.counts, migrationCount: record.migrationCount, cleanup: record.cleanup, cases: record.cases?.map(({ samples: _samples, ...summary }) => summary) }));
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally { if (owned && inspect(owned).State.Running) docker(['stop', '--time', '5', owned], undefined, 15000); }
