import { defineConfig } from 'prisma/config';

// The internal executor supplies only the explicit H03 migration credential.
// Generation during image preparation requires no connection or credential.
export default defineConfig({
  schema: '../../prisma/schema.prisma',
  migrations: { path: '../../prisma/migrations' },
  datasource: { url: process.env.SMARTDESK_H03_MIGRATION_DSN ?? '' },
});