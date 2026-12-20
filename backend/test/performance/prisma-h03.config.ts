import { defineConfig } from 'prisma/config';

const url = process.env.SMARTDESK_H03_MIGRATION_DSN;
if (process.env.SMARTDESK_H03_OPT_IN !== 'sdbench-h03' || !url || !url.startsWith('postgresql://sdmigrate:') || !url.endsWith('@127.0.0.1:5435/sdbench')) {
  throw new Error('Explicit H03 migration target required');
}
export default defineConfig({ schema: 'prisma/schema.prisma', migrations: { path: 'prisma/migrations' }, datasource: { url } });