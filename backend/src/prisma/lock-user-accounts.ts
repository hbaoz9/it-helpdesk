import { Prisma } from '../generated/prisma/client.js';

/** Serialize account eligibility changes without blocking foreign-key key-share locks. */
export async function lockUserAccounts(tx: Prisma.TransactionClient, userIds: string[]): Promise<void> {
  await tx.$queryRaw(Prisma.sql`
    SELECT id FROM users
    WHERE id IN (${Prisma.join(userIds.map((id) => Prisma.sql`${id}::uuid`))})
    ORDER BY id
    FOR NO KEY UPDATE
  `);
}
