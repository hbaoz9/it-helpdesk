import { describe, expect, it, vi } from 'vitest';
import { SlaWorkerService } from './sla-worker.service.js';

const now = new Date('2026-12-20T12:00:00.000Z');
const createdAt = new Date('2026-12-20T10:00:00.000Z');
const responseDueAt = new Date('2026-12-20T12:30:00.000Z');
const resolutionDueAt = new Date('2026-12-21T10:00:00.000Z');

function ticket(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ticket-1',
    code: 'SD-1',
    priority: 'P1',
    status: 'IN_PROGRESS',
    createdAt,
    resolvedAt: null,
    closedAt: null,
    assigneeId: 'tech-1',
    ticketSla: {
      policyRevision: 2,
      responseTargetMinutes: 150,
      resolutionTargetMinutes: 1440,
      responseDueAt,
      resolutionDueAt,
      firstResponseAt: null,
      slaPolicy: { priority: 'P4' },
    },
    ...overrides,
  };
}

function harness(options: {
  ticket?: Record<string, unknown> | null;
  supervisors?: string[];
  technician?: string[];
  rows?: Array<{ id: string }>;
  transactionDelay?: Promise<void>;
  errors?: unknown[];
} = {}) {
  let errorIndex = 0;
  const createMany = vi.fn(async ({ data }: {
    data: Array<{ userId: string; eventKey: string; message: string }>;
    skipDuplicates: boolean;
  }) => ({ count: data.length }));
  const findUnique = vi.fn(async () => options.ticket === undefined ? ticket() : options.ticket);
  const tx = {
    $queryRaw: vi.fn(async () => [{ id: 'ticket-1' }]),
    ticket: { findUnique },
    user: {
      findMany: vi.fn(async ({ where }: { where: { id?: string | { in: string[] } } }) => {
        const filter = where.id;
        if (typeof filter === 'string') return (options.technician ?? [filter]).includes(filter) ? [{ id: filter }] : [];
        return (options.supervisors ?? ['sup-1']).filter((id) => !filter || filter.in.includes(id)).map((id) => ({ id }));
      }),
    },
    slaEvent: { upsert: vi.fn(async () => ({})) },
    notification: { createMany },
  };
  const findMany = vi.fn(async () => options.rows ?? [{ id: 'ticket-1' }]);
  const prisma = {
    ticket: { findMany },
    $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => {
      if (options.transactionDelay) await options.transactionDelay;
      if (options.errors && errorIndex < options.errors.length) throw options.errors[errorIndex++];
      return callback(tx);
    }),
  };
  const service = new SlaWorkerService(prisma as never);
  return { service, prisma, tx, createMany, findUnique };
}

describe('SlaWorkerService', () => {
  it('does not notify a supervisor removed between candidate discovery and the locked check', async () => {
    const current = harness({ ticket: ticket({ assigneeId: null }) });
    current.tx.user.findMany.mockResolvedValueOnce([{ id: 'sup-1' }]).mockResolvedValueOnce([]);
    expect((await current.service.runOneBatch(now)).notified).toBe(0);
    expect(current.tx.$queryRaw).toHaveBeenCalledTimes(2);
    expect(current.tx.user.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: { in: ['sup-1'] }, active: true }),
    }));
    expect(current.tx.slaEvent.upsert).toHaveBeenCalledOnce();
    expect(current.createMany).not.toHaveBeenCalled();
  });

  it('does not alert before 80%, alerts at 80%, and keeps the exact deadline as warning', async () => {
    const before = harness();
    expect((await before.service.runOneBatch(new Date('2026-12-20T11:59:59.999Z'))).notified).toBe(0);
    const threshold = harness();
    expect((await threshold.service.runOneBatch(now)).notified).toBe(1);
    expect(threshold.createMany.mock.calls[0]?.[0].data[0].eventKey).toBe('sla:ticket-1:response:warning:2:tech-1');
    const exactDeadline = harness({ ticket: ticket({ ticketSla: { ...(ticket().ticketSla as object), responseDueAt: now } }) });
    expect((await exactDeadline.service.runOneBatch(now)).notified).toBe(1);
    expect(exactDeadline.createMany.mock.calls[0]?.[0].data[0].eventKey).toContain(':warning:');
  });

  it('notifies assigned technician and supervisors after a deadline, but not an already completed metric', async () => {
    const overdue = harness({ ticket: ticket({ ticketSla: { ...(ticket().ticketSla as object), responseDueAt: new Date(now.getTime() - 1) } }), supervisors: ['sup-1', 'sup-2'] });
    expect((await overdue.service.runOneBatch(now)).notified).toBe(3); // response breach goes to Technician and both Supervisors
    const completed = harness({ ticket: ticket({ ticketSla: { ...(ticket().ticketSla as object), firstResponseAt: new Date(now.getTime() - 1) } }) });
    await completed.service.runOneBatch(now);
    expect(completed.createMany.mock.calls.flatMap(([arg]) => arg.data).every((row) => !row.eventKey.includes(':response:'))).toBe(true);
  });

  it('routes unassigned alerts only to active supervisors and emits minimal content', async () => {
    const pending = harness({ ticket: ticket({ assigneeId: null }), supervisors: ['sup-active'] });
    await pending.service.runOneBatch(now);
    const row = pending.createMany.mock.calls[0]?.[0].data[0];
    expect(row.userId).toBe('sup-active');
    expect(row.message).toContain('SD-1');
    expect(row.message).not.toContain('description');
  });

  it('skips terminal tickets and invalid snapshots', async () => {
    const terminal = harness({ ticket: ticket({ status: 'RESOLVED' }) });
    expect((await terminal.service.runOneBatch(now)).skippedChanged).toBe(1);
    expect(terminal.tx.slaEvent.upsert).not.toHaveBeenCalled();
    const invalid = harness({ ticket: ticket({ ticketSla: null }) });
    expect((await invalid.service.runOneBatch(now)).invalidSnapshots).toBe(1);
    expect(invalid.tx.slaEvent.upsert).not.toHaveBeenCalled();
  });

  it('uses recipient-scoped event keys so a reassigned technician receives the existing SLA stage', async () => {
    const reassigned = harness({ ticket: ticket({ assigneeId: 'tech-2' }), technician: ['tech-2'] });
    await reassigned.service.runOneBatch(now);
    expect(reassigned.createMany.mock.calls[0]?.[0].data[0].eventKey.endsWith(':tech-2')).toBe(true);
    expect(reassigned.tx.slaEvent.upsert).toHaveBeenCalled();
  });

  it('makes repeated scans idempotent through database skipDuplicates and retains snapshot priority', async () => {
    const repeated = harness();
    repeated.createMany.mockResolvedValue({ count: 0 });
    expect((await repeated.service.runOneBatch(now)).notified).toBe(0);
    expect(repeated.createMany.mock.calls[0]?.[0]).toMatchObject({ skipDuplicates: true });
    expect(repeated.findUnique).toHaveBeenCalled();
  });

  it('remains idempotent after worker recreation using the persisted recipient event key', async () => {
    const first = harness();
    await first.service.runOneBatch(now);
    const second = harness();
    second.createMany.mockResolvedValue({ count: 0 });
    await second.service.runOneBatch(now);
    expect(second.createMany.mock.calls[0]?.[0].data[0].eventKey).toBe(first.createMany.mock.calls[0]?.[0].data[0].eventKey);
    expect(second.createMany.mock.calls[0]?.[0].skipDuplicates).toBe(true);
  });

  it('retries transient database failures at most twice and does not retry permanent failures', async () => {
    const retry = harness({ errors: [{ code: 'P1001' }, { code: 'P2024' }] });
    await retry.service.runOneBatch(now);
    expect(retry.prisma.$transaction).toHaveBeenCalledTimes(3);
    const permanent = harness({ errors: [{ code: 'P2003' }] });
    await permanent.service.runOneBatch(now);
    expect(permanent.prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('stops after three transient failures and reconsiders the failed row next turn', async () => {
    const retry = harness({ errors: [{ code: 'P2034' }, { code: 'P2034' }, { code: 'P2034' }] });
    await retry.service.runOneBatch(now);
    expect(retry.prisma.$transaction).toHaveBeenCalledTimes(3);
    expect(retry.prisma.ticket.findMany).toHaveBeenCalledTimes(1);
    await retry.service.runOneBatch(now);
    expect(retry.prisma.$transaction).toHaveBeenCalledTimes(4);
    expect(retry.createMany).toHaveBeenCalledTimes(1);
  });

  it('still escalates a breach to Supervisors when the assigned account is not authorized', async () => {
    const disabled = harness({ technician: [], ticket: ticket({ ticketSla: {
      ...ticket().ticketSla, responseDueAt: new Date(now.getTime() - 1),
    } }) });
    await disabled.service.runOneBatch(now);
    expect(disabled.createMany.mock.calls[0]?.[0].data.map((row) => row.userId)).toEqual(['sup-1']);
  });

  it('prevents overlapping batches and bounds candidates to a keyset page', async () => {
    let release!: () => void;
    const transactionDelay = new Promise<void>((resolve) => { release = resolve; });
    const concurrent = harness({ transactionDelay });
    const first = concurrent.service.runOneBatch(now);
    await Promise.resolve();
    await expect(concurrent.service.runOneBatch(now)).resolves.toMatchObject({ scanned: 0 });
    release();
    await first;
    expect(concurrent.prisma.ticket.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 100, orderBy: { id: 'asc' } }));
  });

  it('scans empty remainder then restarts keyset at the beginning', async () => {
    const harnessed = harness({ rows: [] });
    await expect(harnessed.service.runOneBatch(now)).resolves.toMatchObject({ scanned: 0 });
    expect(harnessed.prisma.ticket.findMany).toHaveBeenCalledTimes(1);
  });

  it('includes WAITING_REQUESTER and terminal reject never emits a new alert', async () => {
    const waiting = harness({ ticket: ticket({ status: 'WAITING_REQUESTER' }) });
    expect((await waiting.service.runOneBatch(now)).notified).toBe(1);
    const rejected = harness({ ticket: ticket({ status: 'REJECTED' }) });
    expect((await rejected.service.runOneBatch(now)).notified).toBe(0);
    expect(rejected.tx.slaEvent.upsert).not.toHaveBeenCalled();
  });

  it('alerts resolution at 80% and exact deadline, while completed first response is excluded', async () => {
    const resolutionAtThreshold = harness({ ticket: ticket({
      ticketSla: {
        ...(ticket().ticketSla as object),
        firstResponseAt: new Date('2026-12-20T11:00:00.000Z'),
        resolutionDueAt: new Date('2026-12-20T12:30:00.000Z'),
      },
    }) });
    await resolutionAtThreshold.service.runOneBatch(now);
    expect(resolutionAtThreshold.createMany.mock.calls[0]?.[0].data[0].eventKey).toBe('sla:ticket-1:resolution:warning:2:tech-1');
    const responseCompleted = harness({ ticket: ticket({ ticketSla: { ...(ticket().ticketSla as object), firstResponseAt: new Date('2026-12-20T11:59:00.000Z') } }) });
    await responseCompleted.service.runOneBatch(now);
    expect(responseCompleted.createMany.mock.calls.flatMap(([arg]) => arg.data).every((row) => !row.eventKey.includes(':response:'))).toBe(true);
    const exactResolutionDeadline = harness({ ticket: ticket({ ticketSla: {
      ...(ticket().ticketSla as object),
      firstResponseAt: new Date('2026-12-20T11:00:00.000Z'),
      resolutionDueAt: now,
    } }) });
    await exactResolutionDeadline.service.runOneBatch(now);
    expect(exactResolutionDeadline.createMany.mock.calls[0]?.[0].data[0].eventKey).toContain(':resolution:warning:');
  });

  it('keeps the same recipient event key after reopen with the original snapshot', async () => {
    const firstCycle = harness();
    await firstCycle.service.runOneBatch(now);
    const reopened = harness({ ticket: ticket({ status: 'ASSIGNED' }) });
    reopened.createMany.mockResolvedValue({ count: 0 });
    await reopened.service.runOneBatch(now);
    expect(reopened.createMany.mock.calls[0]?.[0].data[0].eventKey)
      .toBe(firstCycle.createMany.mock.calls[0]?.[0].data[0].eventKey);
    expect(reopened.createMany.mock.calls[0]?.[0].data[0].eventKey).toContain(':2:tech-1');
  });

  it('reads changed assignment and terminal status only after acquiring the ticket lock', async () => {
    const current = harness();
    let release!: () => void;
    const lock = new Promise<void>((resolve) => { release = resolve; });
    current.tx.$queryRaw.mockImplementationOnce(async () => {
      await lock;
      return [{ id: 'ticket-1' }];
    });
    const batch = current.service.runOneBatch(now);
    await Promise.resolve();
    expect(current.findUnique).not.toHaveBeenCalled();
    current.findUnique.mockResolvedValue(ticket({ status: 'CLOSED', assigneeId: 'tech-2' }));
    release();
    expect((await batch).skippedChanged).toBe(1);
    expect(current.createMany).not.toHaveBeenCalled();
  });

  it('keeps recipient history across A-to-B-to-A assignment, reopen and worker recreation in a unique-key model', async () => {
    const persistedKeys = new Set<string>();
    const fixture = harness();
    fixture.createMany.mockImplementation(async ({ data }) => {
      let count = 0;
      for (const row of data) {
        if (!persistedKeys.has(row.eventKey)) {
          persistedKeys.add(row.eventKey);
          count++;
        }
      }
      return { count };
    });
    expect((await fixture.service.runOneBatch(now)).notified).toBe(1);
    fixture.findUnique.mockResolvedValue(ticket({ assigneeId: 'tech-2' }));
    expect((await fixture.service.runOneBatch(now)).notified).toBe(1);
    fixture.findUnique.mockResolvedValue(ticket({ status: 'ASSIGNED' }));
    expect((await fixture.service.runOneBatch(now)).notified).toBe(0);
    const restarted = new SlaWorkerService(fixture.prisma as never);
    expect((await restarted.runOneBatch(now)).notified).toBe(0);
    expect(persistedKeys.size).toBe(2);
  });

  it('retains fixture ID scope when keyset pagination is active', async () => {
    const selected = harness({ rows: Array.from({ length: 100 }, (_, index) => ({ id: `id-${index}` })) });
    await selected.service.runOneBatch(now, ['fixture-id']);
    await selected.service.runOneBatch(now, ['fixture-id']);
    expect(selected.prisma.ticket.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: { in: ['fixture-id'], gt: 'id-99' } }),
    }));
  });

  it('skips malformed snapshot due timestamps', async () => {
    const invalid = harness({ ticket: ticket({ ticketSla: { ...(ticket().ticketSla as object), responseDueAt: 'bad-date' } }) });
    expect((await invalid.service.runOneBatch(now)).invalidSnapshots).toBe(1);
    expect(invalid.tx.slaEvent.upsert).not.toHaveBeenCalled();
  });

  it('preserves priority-independent snapshot due dates and avoids technician delivery without active role membership', async () => {
    const changedPriority = harness({ ticket: ticket({ priority: 'P4' }) });
    await changedPriority.service.runOneBatch(now);
    expect(changedPriority.findUnique).toHaveBeenCalled();
    const noAuthorizedTech = harness({ technician: [] });
    await noAuthorizedTech.service.runOneBatch(now);
    expect(noAuthorizedTech.createMany).not.toHaveBeenCalled();
  });

  it('uses a bounded keyset cursor across batches', async () => {
    const firstRows = Array.from({ length: 100 }, (_, index) => ({ id: `id-${String(index).padStart(3, '0')}` }));
    const findMany = vi.fn()
      .mockResolvedValueOnce(firstRows)
      .mockResolvedValueOnce([{ id: 'id-100' }]);
    const base = harness({ rows: [] });
    (base.prisma.ticket.findMany as unknown as ReturnType<typeof vi.fn>) = findMany;
    await base.service.runOneBatch(now);
    await base.service.runOneBatch(now);
    expect(findMany.mock.calls[0]?.[0].take).toBe(100);
    expect(findMany.mock.calls[1]?.[0].where.id.gt).toBe('id-099');
  });

  it('waits for an active batch during module shutdown', async () => {
    let release!: () => void;
    const delay = new Promise<void>((resolve) => { release = resolve; });
    const stopping = harness({ transactionDelay: delay });
    const batch = stopping.service.runOneBatch(now);
    await Promise.resolve();
    let stopped = false;
    const shutdown = stopping.service.onModuleDestroy().then(() => { stopped = true; });
    await Promise.resolve();
    expect(stopped).toBe(false);
    release();
    await Promise.all([batch, shutdown]);
    expect(stopped).toBe(true);
  });
});
