import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import pg from 'pg';

export const privateRoot = () => join(process.env.LOCALAPPDATA, 'SmartDesk', 'h03-qa');
export const readPrivate = (name) => readFileSync(join(privateRoot(), name), 'utf8').replace(/^\uFEFF/, '').trim();
export function assertConfig(optIn, dsn, pins, role = 'sdbenchqa') {
  if (optIn !== 'sdbench-h03') throw Error('H03 explicit opt-in required');
  const u = new URL(dsn);
  if (u.protocol !== 'postgresql:' || u.hostname !== '127.0.0.1' || u.port !== '5435' || u.pathname !== '/sdbench' || u.username !== role || !u.password || u.search || u.hash ||
      pins.container !== 'smartdesk-h03-qa-pg17' || pins.volume !== 'smartdesk_h03_qa_pg17_data' || pins.network !== 'smartdesk-h03-qa-net' || pins.database !== 'sdbench' || pins.role !== 'sdbenchqa' || pins.host !== '127.0.0.1' || pins.port !== 5435 || pins.serverPort !== 5432 || pins.dataDirectory !== '/var/lib/postgresql/data' || !pins.serverHost || !pins.image || !/^\d+$/.test(pins.clusterId)) throw Error('H03 configuration refused');
}
export function assertMetadata(all, net, pins, containers) {
  const mounts = all.Mounts.filter(m => m.Destination === '/var/lib/postgresql/data');
  const nets = Object.keys(all.NetworkSettings.Networks);
  const ports = all.NetworkSettings.Ports['5432/tcp'];
  if (all.Image !== pins.image || mounts.length !== 1 || mounts[0].Name !== pins.volume || !mounts[0].RW || nets.length !== 1 || nets[0] !== pins.network || all.NetworkSettings.Networks[pins.network].IPAddress !== pins.serverHost || !Array.isArray(ports) || ports.length !== 1 || ports[0].HostIp !== '127.0.0.1' || ports[0].HostPort !== '5435' || !net.Internal || Object.keys(net.Containers).length !== 1) throw Error('H03 container isolation mismatch');
  if (containers.some(c => c.Id !== all.Id && c.Mounts.some(m => m.Name === pins.volume || m.Source === mounts[0].Source))) throw Error('H03 shared volume refused');
}
export function verifyMetadata(pins) {
  const all = JSON.parse(execFileSync('docker', ['inspect', pins.container], { encoding: 'utf8' }))[0];
  const net = JSON.parse(execFileSync('docker', ['network', 'inspect', pins.network], { encoding: 'utf8' }))[0];
  // Metadata only: never open SQL sessions on other containers.
  const ids = execFileSync('docker', ['ps', '-aq'], { encoding: 'utf8' }).trim().split(/\s+/).filter(Boolean);
  const containers = JSON.parse(execFileSync('docker', ['inspect', ...ids], { encoding: 'utf8' }));
  assertMetadata(all, net, pins, containers);
  return { container: pins.container, volume: pins.volume, clusterId: pins.clusterId, image: all.Image, network: pins.network, serverHost: pins.serverHost };
}
export async function verifySql(client, pins, role = 'sdbenchqa') {
  await client.query('BEGIN READ ONLY');
  try {
    const { rows: [r] } = await client.query(`SELECT current_database() db, current_user AS role, session_user AS login,
      host(inet_server_addr()) host, inet_server_port() port,
      (pg_control_system()).system_identifier::text cluster,
      NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) restricted,
      EXISTS(SELECT 1 FROM pg_auth_members WHERE member=pg_roles.oid) memberships,
      EXISTS(SELECT 1 FROM pg_database WHERE datname<>current_database() AND datallowconn AND has_database_privilege(current_user,oid,'CONNECT')) otherdb
      FROM pg_roles WHERE rolname=current_user`);
    if (!r || r.db !== 'sdbench' || r.role !== role || r.login !== role || r.host !== pins.serverHost || r.port !== pins.serverPort || r.cluster !== pins.clusterId || !r.restricted || r.memberships || r.otherdb) throw Error('H03 SQL identity mismatch');
    const { rows } = await client.query(`SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND application_name NOT IN ('h03-benchmark')`);
    if (rows.length) throw Error('H03 competing client detected');
    return { database: r.db, role: r.role, clusterId: r.cluster, restricted: r.restricted, otherDatabaseAccessible: r.otherdb };
  } finally { await client.query('ROLLBACK'); }
}
export function migrationFiles() {
  const root = join(import.meta.dirname, '../../prisma/migrations');
  return readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => {
    const sql = readFileSync(join(root, d.name, 'migration.sql'));
    return { name: d.name, checksum: createHash('sha256').update(sql).digest('hex') };
  }).sort((a,b) => a.name.localeCompare(b.name));
}
export async function schemaFingerprint(client) {
  const { rows } = await client.query(`SELECT table_name,column_name,data_type,udt_name,is_nullable,column_default FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position`);
  const enums = await client.query(`SELECT t.typname,e.enumlabel,e.enumsortorder FROM pg_type t JOIN pg_enum e ON e.enumtypid=t.oid JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' ORDER BY t.typname,e.enumsortorder`);
  return createHash('sha256').update(JSON.stringify([rows,enums.rows])).digest('hex');
}
export async function inventory(client) {
  const tables = await client.query(`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`);
  const counts = {};
  for (const { tablename } of tables.rows) {
    if (!/^[a-z_]+$/.test(tablename)) throw Error('Unexpected table');
    counts[tablename] = Number((await client.query(`SELECT count(*) n FROM "${tablename}"`)).rows[0].n);
  }
  return counts;
}
export async function connectTarget(mode = 'runtime') {
  const pins = JSON.parse(readPrivate('identity.json'));
  const dsn = readPrivate(mode === 'runtime' ? 'runtime-dsn' : 'migration-dsn');
  assertConfig(process.env.SMARTDESK_H03_OPT_IN, dsn, pins, mode === 'runtime' ? 'sdbenchqa' : 'sdmigrate');
  const metadata = verifyMetadata(pins);
  const client = new pg.Client({ connectionString: dsn, application_name: 'h03-benchmark', connectionTimeoutMillis: 5000 });
  await client.connect();
  try { const identity = await verifySql(client, pins, mode === 'runtime' ? 'sdbenchqa' : 'sdmigrate'); return { client, pins, dsn, metadata, identity }; }
  catch (e) { await client.end(); throw e; }
}