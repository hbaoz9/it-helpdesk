import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { assignedSlaPage, assignedSlaSummary } from '../src/tickets/assigned-sla-query.js';

describe('Assigned SLA database filtering', () => {
  it('filters and paginates in PostgreSQL with the same SLA status rules', async () => {
    const prisma = new PrismaService();
    const now = new Date('2026-12-03T12:00:00.000Z');
    const rollback = new Error('rollback QA fixture');
    await prisma.$connect();
    try {
      await expect(prisma.$transaction(async (tx) => {
        const requester = await tx.user.create({
          data: { email: `sla-requester-${randomUUID()}@example.test`, fullName: 'SLA Requester', passwordHash: 'test-only' },
        });
        const technician = await tx.user.create({
          data: { email: `sla-technician-${randomUUID()}@example.test`, fullName: 'SLA Technician', passwordHash: 'test-only' },
        });
        const category = await tx.category.create({ data: { name: `SLA QA ${randomUUID()}` } });
        const ids: Record<string, string> = {};
        const makeTicket = async (
          label: string,
          status: 'IN_PROGRESS' | 'RESOLVED' | 'REJECTED',
          createdAt: Date,
          responseDueAt?: Date,
          firstResponseAt?: Date,
          resolvedAt?: Date,
        ) => {
          const ticket = await tx.ticket.create({
            data: {
              code: `QA-${randomUUID()}`, title: label, description: label,
              impact: 'LOW', urgency: 'LOW', priority: 'P4', status,
              requesterId: requester.id, assigneeId: technician.id,
              categoryId: category.id, createdAt, resolvedAt,
            },
          });
          ids[label] = ticket.id;
          if (responseDueAt) {
            await tx.ticketSla.create({
              data: {
                ticketId: ticket.id, policyRevision: 1,
                responseTargetMinutes: 10, resolutionTargetMinutes: 60,
                responseDueAt, resolutionDueAt: new Date(createdAt.getTime() + 60 * 60_000),
                firstResponseAt,
              },
            });
          }
        };
        await makeTicket('risk', 'IN_PROGRESS', new Date(now.getTime() - 9 * 60_000), new Date(now.getTime() + 60_000));
        await makeTicket('breach', 'IN_PROGRESS', new Date(now.getTime() - 11 * 60_000), new Date(now.getTime() - 60_000));
        await makeTicket('unknown', 'IN_PROGRESS', now);
        await makeTicket('met', 'RESOLVED', new Date(now.getTime() - 20 * 60_000),
          new Date(now.getTime() - 10 * 60_000), new Date(now.getTime() - 15 * 60_000),
          new Date(now.getTime() - 5 * 60_000));
        await makeTicket('excluded', 'REJECTED', new Date(now.getTime() - 20 * 60_000),
          new Date(now.getTime() - 10 * 60_000));

        const page = async (status: 'AT_RISK' | 'BREACHED' | 'UNKNOWN' | 'MET' | 'EXCLUDED' | 'ATTENTION', pageNumber = 1) =>
          tx.$queryRaw<{ id: string }[]>(assignedSlaPage(technician.id, now, {
            scope: 'assigned', slaStatus: status, page: pageNumber, limit: 1,
          }));
        expect((await page('AT_RISK'))[0]?.id).toBe(ids.risk);
        expect((await page('BREACHED'))[0]?.id).toBe(ids.breach);
        expect((await page('UNKNOWN'))[0]?.id).toBe(ids.unknown);
        expect((await page('MET'))[0]?.id).toBe(ids.met);
        expect((await page('EXCLUDED'))[0]?.id).toBe(ids.excluded);
        expect((await page('ATTENTION'))[0]?.id).toBe(ids.breach);
        expect((await page('ATTENTION', 2))[0]?.id).toBe(ids.risk);
        const filtered = await tx.$queryRaw<{ id: string }[]>(assignedSlaPage(technician.id, now, {
          scope: 'assigned', slaStatus: 'AT_RISK', status: 'IN_PROGRESS',
          categoryId: category.id, priority: 'P4', search: 'SLA Requester',
          page: 1, limit: 1,
        }));
        expect(filtered[0]?.id).toBe(ids.risk);
        const [summary] = await tx.$queryRaw<{ atRisk: bigint; breached: bigint; unknown: bigint }[]>(
          assignedSlaSummary(technician.id, now),
        );
        expect([summary.atRisk, summary.breached, summary.unknown]).toEqual([1n, 1n, 1n]);
        throw rollback;
      })).rejects.toBe(rollback);
    } finally {
      await prisma.$disconnect();
    }
  });
});
