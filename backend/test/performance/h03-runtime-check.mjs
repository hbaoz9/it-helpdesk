import { readFileSync } from 'node:fs';
import { hostname, networkInterfaces } from 'node:os';
import pg from 'pg';
import { internalConfig } from './h03-internal.mjs';
import { verifySql } from './h03-target.mjs';

try {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const { optIn, dsn, pins, proof } = payload;
  const connectionString = internalConfig(optIn, dsn, pins);
  const addresses = Object.values(networkInterfaces()).flat().filter(Boolean).filter(i => !i.internal);
  const routes = readFileSync('/proc/net/route','utf8').trim().split('\n').slice(1);
  if (process.getuid() !== 1000 || hostname() !== proof.runnerId.slice(0,12) ||
      addresses.length !== 1 || addresses[0].address !== proof.runnerHost ||
      routes.length !== 1 || routes.some(r => r.trim().split(/\s+/)[1] === '00000000') ||
      process.env.DATABASE_URL || !readFileSync('/proc/self/status','utf8').includes('NoNewPrivs:\t1')) throw Error('Runner isolation mismatch');
  const client = new pg.Client({ connectionString, application_name:'h03-identity-readonly',
    connectionTimeoutMillis:5000, statement_timeout:5000, query_timeout:7000,
    options:'-c default_transaction_read_only=on' });
  try {
    await client.connect();
    const identity = await verifySql(client, pins);
    console.log(JSON.stringify({ status:'PASS', topology:'internal-container', identity, runner:{...proof,
      node:process.version, pg:JSON.parse(readFileSync('/opt/h03/node_modules/pg/package.json','utf8')).version,
      uid:process.getuid(), noDefaultRoute:true}, hostLoopback:'NOT RUN / not applicable to this topology' }));
  } finally { await client.end(); }
} catch {
  console.error('H03 runner identity/isolation check failed (details suppressed; no fallback)');
  process.exitCode = 1;
}