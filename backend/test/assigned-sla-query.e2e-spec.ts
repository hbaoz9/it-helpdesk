import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/prisma/prisma.service.js';
import {
  assignedSlaPage,
  assignedSlaSummary,
  supervisorSlaCount,
  supervisorSlaPage,
} from '../src/tickets/assigned-sla-query.js';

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

  it('filters Supervisor SLA tickets in PostgreSQL without miscounting resolved or closed tickets', async () => {
    const prisma = new PrismaService();
    const now = new Date('2026-12-03T12:00:00.000Z');
    const rollback = new Error('rollback supervisor SLA fixture');
    await prisma.$connect();
    try {
      await expect(prisma.$transaction(async (tx) => {
        const requester = await tx.user.create({
          data: {
            email: `sup-sla-req-${randomUUID()}@example.test`,
            fullName: 'Sup SLA Requester',
            passwordHash: 'test-only',
          },
        });
        const technician = await tx.user.create({
          data: {
            email: `sup-sla-tech-${randomUUID()}@example.test`,
            fullName: 'Sup SLA Technician',
            passwordHash: 'test-only',
          },
        });
        const category = await tx.category.create({
          data: { name: `Sup SLA QA ${randomUUID()}` },
        });
        const ids: Record<string, string> = {};
        const makeTicket = async (
          label: string,
          status: 'NEW' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED' | 'REJECTED',
          assigneeId: string | null,
          createdAt: Date,
          options: {
            responseDueAt?: Date;
            resolutionDueAt?: Date;
            firstResponseAt?: Date | null;
            resolvedAt?: Date | null;
            closedAt?: Date | null;
          } = {},
        ) => {
          const ticket = await tx.ticket.create({
            data: {
              code: `SUP-QA-${randomUUID()}`,
              title: label,
              description: label,
              impact: 'MEDIUM',
              urgency: 'MEDIUM',
              priority: 'P3',
              status,
              requesterId: requester.id,
              assigneeId,
              categoryId: category.id,
              createdAt,
              resolvedAt: options.resolvedAt ?? null,
              closedAt: options.closedAt ?? null,
            },
          });
          ids[label] = ticket.id;
          if (options.responseDueAt) {
            await tx.ticketSla.create({
              data: {
                ticketId: ticket.id,
                policyRevision: 1,
                responseTargetMinutes: 10,
                resolutionTargetMinutes: 60,
                responseDueAt: options.responseDueAt,
                resolutionDueAt:
                  options.resolutionDueAt ??
                  new Date(createdAt.getTime() + 60 * 60_000),
                firstResponseAt: options.firstResponseAt ?? null,
              },
            });
          }
        };

        // 1. Open active ON_TRACK (unassigned)
        await makeTicket('openOnTrack', 'NEW', null, new Date(now.getTime() - 2 * 60_000), {
          responseDueAt: new Date(now.getTime() + 8 * 60_000),
        });
        // 2. Open active AT_RISK (assigned)
        await makeTicket('openAtRisk', 'IN_PROGRESS', technician.id, new Date(now.getTime() - 9 * 60_000), {
          responseDueAt: new Date(now.getTime() + 60_000),
        });
        // 3. Open active BREACHED (assigned)
        await makeTicket('openBreached', 'IN_PROGRESS', technician.id, new Date(now.getTime() - 12 * 60_000), {
          responseDueAt: new Date(now.getTime() - 2 * 60_000),
        });
        // 4. RESOLVED early without firstResponseAt -> MET (must NOT count as AT_RISK/BREACHED)
        await makeTicket('resolvedMetNoFirstResp', 'RESOLVED', technician.id, new Date(now.getTime() - 30 * 60_000), {
          responseDueAt: new Date(now.getTime() - 20 * 60_000),
          resolvedAt: new Date(now.getTime() - 25 * 60_000),
        });
        // 5. CLOSED late -> COMPLETED_BREACHED (must NOT count as active BREACHED or ATTENTION)
        await makeTicket('closedLate', 'CLOSED', technician.id, new Date(now.getTime() - 120 * 60_000), {
          responseDueAt: new Date(now.getTime() - 110 * 60_000),
          resolutionDueAt: new Date(now.getTime() - 60 * 60_000),
          firstResponseAt: new Date(now.getTime() - 115 * 60_000),
          resolvedAt: new Date(now.getTime() - 30 * 60_000),
          closedAt: new Date(now.getTime() - 10 * 60_000),
        });
        // 6. Open without SLA -> UNKNOWN
        await makeTicket('openUnknown', 'NEW', null, now);
        // 7. REJECTED -> EXCLUDED
        await makeTicket('rejected', 'REJECTED', null, new Date(now.getTime() - 40 * 60_000), {
          responseDueAt: new Date(now.getTime() - 30 * 60_000),
        });

        const base = { scope: 'supervisor' as const, categoryId: category.id, page: 1, limit: 10 };
        const idsFor = async (slaStatus: 'ON_TRACK' | 'AT_RISK' | 'BREACHED' | 'ATTENTION' | 'MET' | 'COMPLETED_BREACHED' | 'EXCLUDED' | 'UNKNOWN') => {
          const rows = await tx.$queryRaw<{ id: string }[]>(
            supervisorSlaPage(now, { ...base, slaStatus }),
          );
          const [countRow] = await tx.$queryRaw<{ total: bigint }[]>(
            supervisorSlaCount(now, { ...base, slaStatus }),
          );
          expect(Number(countRow.total)).toBe(rows.length);
          return rows.map((r) => r.id);
        };

        expect(await idsFor('ON_TRACK')).toEqual([ids.openOnTrack]);
        expect(await idsFor('AT_RISK')).toEqual([ids.openAtRisk]);
        expect(await idsFor('BREACHED')).toEqual([ids.openBreached]);
        expect(await idsFor('ATTENTION')).toEqual([ids.openBreached, ids.openAtRisk]);
        expect(await idsFor('MET')).toEqual([ids.resolvedMetNoFirstResp]);
        expect(await idsFor('COMPLETED_BREACHED')).toEqual([ids.closedLate]);
        expect(await idsFor('EXCLUDED')).toEqual([ids.rejected]);
        expect(await idsFor('UNKNOWN')).toEqual([ids.openUnknown]);

        // Unassigned filter matches only unassigned open ticket
        const unassignedOnTrack = await tx.$queryRaw<{ id: string }[]>(
          supervisorSlaPage(now, { ...base, assigneeId: 'UNASSIGNED', slaStatus: 'ON_TRACK' }),
        );
        expect(unassignedOnTrack.map((r) => r.id)).toEqual([ids.openOnTrack]);

        // Assigned filter matches technician's attention tickets
        const techAttention = await tx.$queryRaw<{ id: string }[]>(
          supervisorSlaPage(now, { ...base, assigneeId: technician.id, slaStatus: 'ATTENTION' }),
        );
        expect(techAttention.map((r) => r.id)).toEqual([ids.openBreached, ids.openAtRisk]);

        throw rollback;
      })).rejects.toBe(rollback);
    } finally {
      await prisma.$disconnect();
    }
  });
});
