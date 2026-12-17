import { randomUUID } from 'node:crypto';
import { CategoriesService } from '../src/categories/categories.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { TicketsService } from '../src/tickets/tickets.service.js';

describe('Supervisor pagination in PostgreSQL', () => {
  it('paginates a stable queue and finds an older unassigned ticket before limiting results', async () => {
    const prisma = new PrismaService();
    const rollback = new Error('rollback supervisor pagination fixture');
    await prisma.$connect();
    try {
      await expect(prisma.$transaction(async (tx) => {
        const requester = await tx.user.create({
          data: { fullName: 'QA requester', email: `qa-${randomUUID()}@example.test`, passwordHash: 'fixture-only' },
        });
        const technician = await tx.user.create({
          data: { fullName: 'QA technician', email: `qa-${randomUUID()}@example.test`, passwordHash: 'fixture-only' },
        });
        const category = await tx.category.create({ data: { name: `QA pagination %_ ${randomUUID()}` } });
        const olderId = randomUUID();
        const tiedIds = Array.from({ length: 100 }, () => randomUUID());
        const closedIds = Array.from({ length: 100 }, () => randomUUID());
        const ticketFields = {
          title: 'QA pagination ticket',
          description: 'Rollback-only fixture',
          impact: 'LOW',
          urgency: 'LOW',
          priority: 'P4',
          categoryId: category.id,
          requesterId: requester.id,
        } as const;
        await tx.ticket.createMany({
          data: [
            { ...ticketFields, id: olderId, code: `QA-${olderId}`, status: 'TRIAGED', createdAt: new Date('2026-01-01') },
            ...tiedIds.map((id) => ({
              ...ticketFields, id, code: `QA-${id}`, status: 'NEW' as const, createdAt: new Date('2026-01-02'),
            })),
            ...closedIds.map((id) => ({
              ...ticketFields, id, code: `QA-${id}`, status: 'CLOSED' as const,
              assigneeId: technician.id, createdAt: new Date('2026-01-03'),
            })),
          ],
        });

        const db = tx as unknown as PrismaService;
        const service = new TicketsService(db, new CategoriesService(db));
        const supervisor = { id: randomUUID(), fullName: 'QA supervisor', email: 'supervisor@example.test', roles: ['SUPERVISOR'] as ['SUPERVISOR'] };
        const queue = { scope: 'supervisor', categoryId: category.id, supervisorView: 'QUEUE' } as const;
        await expect(service.countSupervisor(supervisor, queue)).resolves.toEqual({ total: 101 });
        const ids: string[] = [];
        for (let page = 1; page <= 13; page++) {
          const rows = await service.findAll(supervisor, { ...queue, page, limit: 8 });
          ids.push(...rows.map(({ id }) => id));
        }
        expect(ids).toEqual([...tiedIds.sort().reverse(), olderId]);

        const filter = {
          ...queue,
          supervisorView: 'ASSIGNMENT_UNASSIGNED',
          status: 'TRIAGED',
          priority: 'P4',
          assigneeId: 'UNASSIGNED',
          search: `QA-${olderId}`,
          slaStatus: 'UNKNOWN',
        } as const;
        await expect(service.countSupervisor(supervisor, filter)).resolves.toEqual({ total: 1 });
        const rows = await service.findAll(supervisor, { ...filter, limit: 6, page: 1 });
        expect(rows.map(({ id }) => id)).toEqual([olderId]);

        const assigned = {
          scope: 'supervisor',
          categoryId: category.id,
          supervisorView: 'ASSIGNMENT_ASSIGNED',
          assigneeId: technician.id,
          search: technician.fullName,
        } as const;
        for (const slaStatus of [undefined, 'UNKNOWN'] as const) {
          await expect(service.countSupervisor(supervisor, { ...assigned, slaStatus })).resolves.toEqual({ total: 100 });
          const assignedRows = await service.findAll(supervisor, { ...assigned, slaStatus, page: 2, limit: 8 });
          expect(assignedRows.map(({ id }) => id)).toEqual([...closedIds].sort().reverse().slice(8, 16));
          const categorySearch = { ...queue, search: '%_', slaStatus };
          await expect(service.countSupervisor(supervisor, categorySearch)).resolves.toEqual({ total: 101 });
          expect((await service.findAll(supervisor, { ...categorySearch, page: 13, limit: 8 })).at(-1)?.id).toBe(olderId);
          await expect(service.countSupervisor(supervisor, { ...queue, search: 'Rollback-only', slaStatus })).resolves.toEqual({ total: 0 });
          await expect(service.countSupervisor(supervisor, { ...queue, search: technician.fullName, slaStatus })).resolves.toEqual({ total: 0 });
          const legacy = { scope: 'supervisor', categoryId: category.id, slaStatus } as const;
          await expect(service.countSupervisor(supervisor, { ...legacy, search: 'Rollback-only' })).resolves.toEqual({ total: 201 });
          await expect(service.countSupervisor(supervisor, { ...legacy, search: category.name })).resolves.toEqual({ total: 0 });
        }

        const broad = await service.findAll(supervisor, { scope: 'supervisor', categoryId: category.id, limit: 100 });
        expect(broad).toHaveLength(100);
        expect(broad.every(({ status }) => status === 'CLOSED')).toBe(true);

        const [recentFirst, mostOverdue] = [...tiedIds].sort().reverse();
        await tx.ticketSla.createMany({
          data: [recentFirst, mostOverdue].map((ticketId, index) => ({
            ticketId,
            policyRevision: 1,
            responseTargetMinutes: 30,
            resolutionTargetMinutes: 60,
            responseDueAt: new Date(index === 0 ? '2026-01-02T01:00:00Z' : '2026-01-02T00:30:00Z'),
            resolutionDueAt: new Date('2026-01-03'),
          })),
        });
        const attention = { ...queue, slaStatus: 'ATTENTION', limit: 1, page: 1 } as const;
        await expect(service.countSupervisor(supervisor, attention)).resolves.toEqual({ total: 2 });
        expect((await service.findAll(supervisor, attention))[0]?.id).toBe(recentFirst);
        expect((await service.findAll(supervisor, { ...attention, page: 2 }))[0]?.id).toBe(mostOverdue);
        expect((await service.findAll(supervisor, {
          ...attention, supervisorView: undefined, statusGroup: 'QUEUE',
        }))[0]?.id).toBe(mostOverdue);
        throw rollback;
      })).rejects.toBe(rollback);
    } finally {
      await prisma.$disconnect();
    }
  });
});
