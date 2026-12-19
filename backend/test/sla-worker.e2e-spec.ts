import { randomUUID } from 'node:crypto';
import { AdminService } from '../src/admin/admin.service.js';
import { AuthService } from '../src/auth/auth.service.js';
import { SessionService } from '../src/auth/session.service.js';
import * as accountLocks from '../src/prisma/lock-user-accounts.js';
import { assignedSlaPage } from '../src/tickets/assigned-sla-query.js';
import { computeTicketSla } from '../src/tickets/ticket-sla.js';
import { SlaWorkerService } from '../src/tickets/sla-worker.service.js';
import { connectVerifiedH02Qa, type H02QaClient } from './support/h02-qa-target.js';

function gate() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  return { wait, release };
}

describe.skipIf(process.env.SMARTDESK_QA_ISOLATED !== 'sdtest')('SLA worker PostgreSQL persistence and races', () => {
  let prisma: H02QaClient;
  let fixture: { ticketId: string; technicianId: string; technicianBId: string; supervisorId: string; adminId: string } | undefined;
  const now = new Date('2026-12-20T12:00:00.000Z');

  beforeAll(async () => {
    prisma = await connectVerifiedH02Qa();
  });

  beforeEach(async () => {
    fixture = await prisma.$transaction(async (prisma) => {
      const requester = await prisma.user.create({ data: { email: `sla-req-${randomUUID()}@example.test`, fullName: 'SLA QA Requester', passwordHash: 'test-only' } });
      const technician = await prisma.user.create({ data: { email: `sla-tech-${randomUUID()}@example.test`, fullName: 'SLA QA Technician', passwordHash: 'test-only' } });
      const technicianB = await prisma.user.create({ data: { email: `sla-tech-b-${randomUUID()}@example.test`, fullName: 'SLA QA Technician B', passwordHash: 'test-only' } });
      const supervisor = await prisma.user.create({ data: { email: `sla-sup-${randomUUID()}@example.test`, fullName: 'SLA QA Supervisor', passwordHash: 'test-only' } });
      const admin = await prisma.user.create({ data: { email: `sla-admin-${randomUUID()}@example.test`, fullName: 'SLA QA Admin', passwordHash: 'test-only' } });
      const technicianRole = await prisma.role.findUniqueOrThrow({ where: { code: 'TECHNICIAN' } });
      const supervisorRole = await prisma.role.findUniqueOrThrow({ where: { code: 'SUPERVISOR' } });
      await prisma.userRole.createMany({ data: [
        { userId: technician.id, roleId: technicianRole.id },
        { userId: technicianB.id, roleId: technicianRole.id },
        { userId: supervisor.id, roleId: supervisorRole.id },
      ] });
      const category = await prisma.category.create({ data: { name: `SLA Worker QA ${randomUUID()}` } });
      const ticket = await prisma.ticket.create({ data: {
        code: `SLA-${randomUUID().slice(0, 8)}`,
        title: 'SLA worker integration fixture', description: 'synthetic test fixture',
        impact: 'LOW', urgency: 'LOW', priority: 'P1', status: 'IN_PROGRESS',
        requesterId: requester.id, assigneeId: technician.id, categoryId: category.id,
        createdAt: new Date(now.getTime() - 120 * 60_000),
      } });
      await prisma.ticketSla.create({ data: {
        ticketId: ticket.id, policyRevision: 7, responseTargetMinutes: 150, resolutionTargetMinutes: 1440,
        responseDueAt: new Date(now.getTime() + 30 * 60_000),
        resolutionDueAt: new Date(now.getTime() + 1320 * 60_000),
      } });
      return { ticketId: ticket.id, technicianId: technician.id, technicianBId: technicianB.id, supervisorId: supervisor.id, adminId: admin.id };
    });
  });

  afterEach(async () => {
    const current = fixture;
    fixture = undefined;
    if (current) await prisma.$transaction(async (prisma) => {
      const fixture = current;
      await prisma.auditLog.deleteMany({ where: { actorId: fixture.adminId, entityId: fixture.technicianId, action: 'USER_UPDATED' } });
      await prisma.notification.deleteMany({ where: { ticketId: fixture.ticketId } });
      await prisma.slaEvent.deleteMany({ where: { ticketId: fixture.ticketId } });
      await prisma.ticketSla.deleteMany({ where: { ticketId: fixture.ticketId } });
      const ticket = await prisma.ticket.delete({ where: { id: fixture.ticketId }, select: { requesterId: true, categoryId: true } });
      await prisma.category.delete({ where: { id: ticket.categoryId } });
      await prisma.userRole.deleteMany({ where: { userId: { in: [fixture.technicianId, fixture.technicianBId, fixture.supervisorId, ticket.requesterId] } } });
      await prisma.user.deleteMany({ where: { id: { in: [fixture.technicianId, fixture.technicianBId, fixture.supervisorId, ticket.requesterId, fixture.adminId] } } });
    });
  });

  afterAll(async () => { await prisma?.$disconnect(); });

  function currentFixture() {
    if (!fixture) throw new Error('Missing H02 QA fixture');
    return fixture;
  }

  it('persists one audit event and recipient notifications across overlapping scans and worker recreation', async () => {
    const fixture = currentFixture();
    await Promise.all([
      new SlaWorkerService(prisma).runOneBatch(now, [fixture.ticketId]),
      new SlaWorkerService(prisma).runOneBatch(now, [fixture.ticketId]),
    ]);
    const eventCount = await prisma.slaEvent.count({ where: { ticketId: fixture.ticketId, eventType: 'RESPONSE_WARNING', policyRevision: 7 } });
    const firstCount = await prisma.notification.count({ where: { ticketId: fixture.ticketId, userId: fixture.technicianId, eventKey: `sla:${fixture.ticketId}:response:warning:7:${fixture.technicianId}` } });
    expect(eventCount).toBe(1);
    expect(firstCount).toBe(1);
    await new SlaWorkerService(prisma).runOneBatch(now, [fixture.ticketId]);
    await prisma.ticket.update({ where: { id: fixture.ticketId }, data: { assigneeId: null } });
    await new SlaWorkerService(prisma).runOneBatch(now, [fixture.ticketId]);
    const supervisorCount = await prisma.notification.count({ where: { ticketId: fixture.ticketId, userId: fixture.supervisorId, eventKey: `sla:${fixture.ticketId}:response:warning:7:${fixture.supervisorId}` } });
    expect(supervisorCount).toBe(1);
    await prisma.ticket.update({ where: { id: fixture.ticketId }, data: { status: 'RESOLVED', resolvedAt: now } });
    await prisma.ticket.update({ where: { id: fixture.ticketId }, data: { status: 'IN_PROGRESS', resolvedAt: null, assigneeId: fixture.technicianId } });
    expect((await new SlaWorkerService(prisma).runOneBatch(now, [fixture.ticketId])).notified).toBe(0);
    expect(await prisma.slaEvent.count({ where: { ticketId: fixture.ticketId } })).toBe(1);
  });

  it('rechecks terminal status and changed assignee after the row lock before delivery', async () => {
    const fixture = currentFixture();
    await prisma.ticket.update({ where: { id: fixture.ticketId }, data: { status: 'RESOLVED', resolvedAt: now } });
    const before = await prisma.notification.count({ where: { ticketId: fixture.ticketId } });
    await new SlaWorkerService(prisma).runOneBatch(new Date(now.getTime() + 1), [fixture.ticketId]);
    const after = await prisma.notification.count({ where: { ticketId: fixture.ticketId } });
    expect(after).toBe(before);
  });

  it('delivers current SLA on A to B to A reassignment without repeating recipient keys', async () => {
    const { ticketId, technicianId, technicianBId } = currentFixture();
    for (const assigneeId of [technicianId, technicianBId, technicianId]) {
      await prisma.ticket.update({ where: { id: ticketId }, data: { assigneeId } });
      await new SlaWorkerService(prisma).runOneBatch(now, [ticketId]);
    }
    for (const userId of [technicianId, technicianBId]) {
      expect(await prisma.notification.count({ where: { ticketId, userId,
        eventKey: `sla:${ticketId}:response:warning:7:${userId}` } })).toBe(1);
    }
    expect(await prisma.notification.count({ where: { ticketId } })).toBe(2);
    expect(await prisma.slaEvent.count({ where: { ticketId } })).toBe(1);
  });

  it.each(['worker', 'update'].flatMap((first) =>
    ['RESOLVED', 'CLOSED', 'REJECTED', 'reassign'].map((change) => [first, change] as const)
  ))('serializes ticket %s first against %s using the real row lock', async (first, change) => {
    const { ticketId, technicianId, technicianBId } = currentFixture();
    const held = gate(), attempting = gate(), proceed = gate();
    const transact = prisma.$transaction.bind(prisma);
    let workerPid = 0, updatePid = 0;
    const spy = vi.spyOn(prisma, '$transaction').mockImplementationOnce((operation, options) =>
      transact(async (tx) => {
        const [row] = await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`;
        workerPid = row!.pid;
        const wrapped = new Proxy(tx, {
          get(target, key) {
            if (key !== '$queryRaw') return Reflect.get(target, key);
            return async (...args: unknown[]) => {
              if (first === 'update') attempting.release();
              const result = await Reflect.apply(target.$queryRaw, target, args);
              if (first === 'worker') { held.release(); await proceed.wait; }
              return result;
            };
          },
        });
        return operation(wrapped);
      }, options));
    const update = () => transact(async (tx) => {
      const [row] = await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`;
      updatePid = row!.pid;
      if (first === 'worker') attempting.release();
      await tx.ticket.update({ where: { id: ticketId }, data: change === 'reassign'
        ? { assigneeId: technicianBId }
        : { status: change as 'RESOLVED' | 'CLOSED' | 'REJECTED', ...(change === 'RESOLVED' ? { resolvedAt: now } : {}) } });
      if (first === 'update') { held.release(); await proceed.wait; }
    });
    const scan = () => new SlaWorkerService(prisma).runOneBatch(now, [ticketId]);
    const leading = first === 'worker' ? scan() : update();
    let following: Promise<unknown> | undefined;
    try {
      await held.wait;
      following = first === 'worker' ? update() : scan();
      await attempting.wait;
      const blocker = first === 'worker' ? workerPid : updatePid;
      const waiter = first === 'worker' ? updatePid : workerPid;
      let blocked = false;
      const deadline = Date.now() + 2000;
      while (Date.now() < deadline) {
        const [row] = await prisma.$queryRaw<Array<{ blocked: boolean }>>`
          SELECT ${blocker}::int = ANY(pg_blocking_pids(${waiter}::int)) AS blocked`;
        if (row?.blocked) { blocked = true; break; }
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(blocked).toBe(true);
      proceed.release();
      await Promise.all([leading, following]);
      expect(spy).toHaveBeenCalledOnce();
      const expectedRecipient = first === 'worker' ? technicianId : change === 'reassign' ? technicianBId : undefined;
      const notifications = await prisma.notification.findMany({ where: { ticketId }, select: { userId: true } });
      expect(notifications.map((row) => row.userId)).toEqual(expectedRecipient ? [expectedRecipient] : []);
      expect(await prisma.slaEvent.count({ where: { ticketId } })).toBe(expectedRecipient ? 1 : 0);
    } finally {
      proceed.release();
      await Promise.allSettled(following ? [leading, following] : [leading]);
      spy.mockRestore();
    }
  });

  it.each([
    ['worker', { roles: ['REQUESTER'] as const }],
    ['admin', { roles: ['REQUESTER'] as const }],
    ['worker', { active: false }],
    ['admin', { active: false }],
  ] as const)('serializes %s first with account revocation (%j)', async (first, change) => {
    const { ticketId, technicianId, adminId } = currentFixture();
    const sessionService = new SessionService(prisma);
    const admin = new AdminService(prisma, new AuthService(prisma, sessionService), sessionService);
    const actor = { id: adminId, email: 'sla-admin@example.test', fullName: 'SLA QA Admin', roles: ['ADMIN' as const] };
    const scan = () => new SlaWorkerService(prisma).runOneBatch(now, [ticketId]);
    const revoke = () => admin.updateUser(actor, technicianId,
      'roles' in change ? { roles: [...change.roles] } : change);

    const held = gate(), contender = gate(), proceed = gate();
    const lock = accountLocks.lockUserAccounts;
    const spy = vi.spyOn(accountLocks, 'lockUserAccounts')
      .mockImplementationOnce(async (tx, ids) => {
        await lock(tx, ids);
        held.release();
        await proceed.wait;
      })
      .mockImplementationOnce(async (tx, ids) => {
        contender.release();
        await lock(tx, ids);
      });
    const leading = first === 'worker' ? scan() : revoke();
    let following: ReturnType<typeof scan> | ReturnType<typeof revoke> | undefined;
    try {
      await Promise.race([held.wait, leading.then(() => { throw Error('First transaction did not take the account lock'); })]);
      following = first === 'worker' ? revoke() : scan();
      await Promise.race([contender.wait, following.then(() => { throw Error('Second transaction did not attempt the account lock'); })]);
      proceed.release();
      await Promise.all([leading, following]);
      expect(await prisma.notification.count({ where: { ticketId, userId: technicianId } })).toBe(first === 'worker' ? 1 : 0);
    } finally {
      proceed.release();
      await Promise.allSettled(following ? [leading, following] : [leading]);
      spy.mockRestore();
    }
  });

  it('rolls back the event and inbox insert if the transaction fails before commit', async () => {
    const { ticketId } = currentFixture();
    const transact = prisma.$transaction.bind(prisma);
    let beforeRollback: number[] | undefined;
    const rollback = vi.spyOn(prisma, '$transaction').mockImplementationOnce((operation, options) =>
      transact(async (tx) => {
        await operation(tx);
        beforeRollback = [await tx.slaEvent.count({ where: { ticketId } }),
          await tx.notification.count({ where: { ticketId } })];
        throw Error('H02 rollback fixture');
      }, options));
    try {
      await new SlaWorkerService(prisma).runOneBatch(now, [ticketId]);
      expect(rollback).toHaveBeenCalledOnce();
    } finally {
      rollback.mockRestore();
    }
    expect(beforeRollback).toEqual([1, 1]);
    expect(await prisma.slaEvent.count({ where: { ticketId } })).toBe(0);
    expect(await prisma.notification.count({ where: { ticketId } })).toBe(0);
  });

  it.each([-1, 0, 30 * 60_000, 30 * 60_000 + 1])('matches SQL and TypeScript SLA at threshold/deadline (%d ms)', async (offset) => {
    const { ticketId, technicianId } = currentFixture();
    const at = new Date(now.getTime() + offset);
    const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId }, include: { ticketSla: true } });
    const sla = ticket.ticketSla!;
    const expected = computeTicketSla(ticket, {
      ...sla, responseTargetMinutes: sla.responseTargetMinutes!, resolutionTargetMinutes: sla.resolutionTargetMinutes!,
    }, at).overallStatus;
    const rows = await prisma.$queryRaw<Array<{ id: string }>>(assignedSlaPage(technicianId, at, {
      scope: 'assigned', slaStatus: expected, page: 1, limit: 1,
    }));
    expect(rows.map(({ id }) => id)).toEqual([ticketId]);
  });
});
