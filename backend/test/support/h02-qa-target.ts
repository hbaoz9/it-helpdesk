import { PrismaPg } from '@prisma/adapter-pg';
import { isIP } from 'node:net';
import { PrismaClient } from '../../src/generated/prisma/client.js';

type QaIdentity = {
  database: string;
  role: string;
  loginRole: string;
  host: string | null;
  port: number | null;
  clusterId: string;
  restricted: boolean;
  otherDatabaseAccessible: boolean;
};

const LOOPBACK = ['127.0.0.1', '::1'];
const REFUSED = 'H02 E2E requires a verified isolated QA database and QA-only login';

export function readH02QaConfig(env: NodeJS.ProcessEnv) {
  const dsn = env.SMARTDESK_H02_QA_DSN;
  const clusterId = env.SMARTDESK_H02_QA_CLUSTER_ID;
  const serverHost = env.SMARTDESK_H02_QA_SERVER_HOST;
  const serverPort = env.SMARTDESK_H02_QA_SERVER_PORT;
  if (env.SMARTDESK_QA_ISOLATED !== 'sdtest' || !dsn || !clusterId || !/^\d+$/.test(clusterId) ||
      !serverHost || !isIP(serverHost) || !serverPort || !/^[1-9]\d{0,4}$/.test(serverPort) ||
      Number(serverPort) > 65535) {
    throw new Error(REFUSED);
  }
  let endpoint: URL;
  try { endpoint = new URL(dsn); } catch { throw new Error(REFUSED); }
  const host = endpoint.hostname.replace(/^\[|\]$/g, '');
  if (!['postgres:', 'postgresql:'].includes(endpoint.protocol) ||
      !LOOPBACK.includes(host) || !['5434', '56291'].includes(endpoint.port) ||
      endpoint.pathname !== '/sdtest' || endpoint.username !== 'sdqa' || !endpoint.password ||
      endpoint.search || endpoint.hash) {
    throw new Error(REFUSED);
  }
  // Host publishing and PostgreSQL's container-side endpoint are distinct identities.
  // Pin the latter from independently inspected QA container metadata, never the DSN.
  return { dsn, host, clusterId, serverHost, serverPort: Number(serverPort) };
}

export function assertH02QaIdentity(identity: QaIdentity | undefined, expected: { serverHost: string; serverPort: number; clusterId: string }) {
  if (identity?.database !== 'sdtest' || identity.role !== 'sdqa' || identity.loginRole !== 'sdqa' ||
      identity.host !== expected.serverHost || identity.port !== expected.serverPort || identity.clusterId !== expected.clusterId ||
      identity.restricted !== true || identity.otherDatabaseAccessible !== false) {
    throw new Error(REFUSED);
  }
}

// Compatible with the worker's PrismaService dependency, but never reads DATABASE_URL.
export class H02QaClient extends PrismaClient {
  async onModuleInit() { await this.$connect(); }
  async onModuleDestroy() { await this.$disconnect(); }
}

export async function connectVerifiedH02Qa() {
  const config = readH02QaConfig(process.env);
  const client = new H02QaClient({ adapter: new PrismaPg({ connectionString: config.dsn }) });
  try {
    await client.$connect();
    const [identity] = await client.$queryRaw<QaIdentity[]>`
      SELECT current_database() AS database, current_user AS role, session_user AS "loginRole",
        pg_catalog.host(inet_server_addr()) AS host, inet_server_port() AS port,
        control.system_identifier::text AS "clusterId",
        NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
          AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.member = r.oid) AS restricted,
        EXISTS (
          SELECT 1 FROM pg_catalog.pg_database d
          WHERE d.datname <> current_database() AND d.datallowconn
            AND pg_catalog.has_database_privilege(current_user, d.oid, 'CONNECT')
        ) AS "otherDatabaseAccessible"
      FROM pg_catalog.pg_roles r CROSS JOIN pg_catalog.pg_control_system() control
      WHERE r.rolname = current_user`;
    assertH02QaIdentity(identity, config);
    return client;
  } catch {
    await client.$disconnect();
    throw new Error(REFUSED);
  }
}
