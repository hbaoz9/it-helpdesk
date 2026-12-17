import type { Prisma } from '../generated/prisma/client.js';

export function requesterTicketAssetScope(
  userId: string,
): Prisma.AssetWhereInput {
  return {
    deletedAt: null,
    OR: [
      { assignments: { some: { userId, returnedAt: null } } },
      { sharedReportable: true, status: 'AVAILABLE' },
    ],
  };
}
