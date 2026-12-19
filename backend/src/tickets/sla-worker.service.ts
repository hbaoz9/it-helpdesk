import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { Prisma, type SlaEventType, type TicketStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { lockUserAccounts } from '../prisma/lock-user-accounts.js';
import { computeTicketSla } from './ticket-sla.js';

const INTERVAL_MS = 60_000;
const BATCH_SIZE = 100;
const MAX_ADDITIONAL_RETRIES = 2;
const OPEN_STATUSES: TicketStatus[] = ['NEW', 'TRIAGED', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_REQUESTER'];
const TERMINAL_STATUSES: TicketStatus[] = ['RESOLVED', 'CLOSED', 'REJECTED'];

type Metric = 'response' | 'resolution';
type Stage = 'warning' | 'breached';

interface WorkerBatchResult {
  scanned: number;
  notified: number;
  invalidSnapshots: number;
  skippedChanged: number;
}

const EMPTY_RESULT: WorkerBatchResult = { scanned: 0, notified: 0, invalidSnapshots: 0, skippedChanged: 0 };

function errorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  if ('code' in error && typeof error.code === 'string') return error.code;
  if ('cause' in error) return errorCode(error.cause);
  return undefined;
}

function isRetryableDatabaseError(error: unknown): boolean {
  return ['P1001', 'P1002', 'P1008', 'P1017', 'P2024', 'P2034', '40001', '40P01', '57P01', '08000', '08003', '08006', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE'].includes(errorCode(error) ?? '');
}

function validSnapshot(sla: {
  policyRevision: number;
  responseTargetMinutes: number | null;
  resolutionTargetMinutes: number | null;
  responseDueAt: Date | null;
  resolutionDueAt: Date | null;
  firstResponseAt?: Date | null;
} | null, createdAt: Date): boolean {
  if (!sla || !Number.isInteger(sla.policyRevision) || sla.policyRevision < 1) return false;
  if (!Number.isInteger(sla.responseTargetMinutes) || (sla.responseTargetMinutes ?? 0) <= 0) return false;
  if (!Number.isInteger(sla.resolutionTargetMinutes) || (sla.resolutionTargetMinutes ?? 0) <= 0) return false;
  if (!(createdAt instanceof Date) || !(sla.responseDueAt instanceof Date) || !(sla.resolutionDueAt instanceof Date)) return false;
  if (sla.firstResponseAt !== undefined && sla.firstResponseAt !== null &&
    (!(sla.firstResponseAt instanceof Date) || !Number.isFinite(sla.firstResponseAt.getTime()))) return false;
  const created = createdAt.getTime();
  const responseDue = sla.responseDueAt.getTime();
  const resolutionDue = sla.resolutionDueAt.getTime();
  return Number.isFinite(created) && Number.isFinite(responseDue) && Number.isFinite(resolutionDue)
    && responseDue >= created && resolutionDue >= created;
}

function eventType(metric: Metric, stage: Stage): SlaEventType {
  if (metric === 'response') return stage === 'warning' ? 'RESPONSE_WARNING' : 'RESPONSE_BREACHED';
  return stage === 'warning' ? 'RESOLUTION_WARNING' : 'RESOLUTION_BREACHED';
}

@Injectable()
export class SlaWorkerService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(SlaWorkerService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private cursor: string | null = null;
  private activeBatch: Promise<WorkerBatchResult> | null = null;
  private stopping = false;

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.runOneBatch(), INTERVAL_MS);
    this.timer.unref();
    void this.runOneBatch();
  }

  async runOneBatch(now = new Date(), candidateIds?: string[]): Promise<WorkerBatchResult> {
    if (this.running || this.stopping) return { ...EMPTY_RESULT };
    this.running = true;
    this.activeBatch = this.runBatch(now, candidateIds);
    try {
      return await this.activeBatch;
    } finally {
      this.activeBatch = null;
      this.running = false;
    }
  }
  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    if (this.activeBatch) await this.activeBatch;
  }

  private async runBatch(now: Date, candidateIds?: string[]): Promise<WorkerBatchResult> {
    try {
      let retries = 0;
      let rows: Array<{ id: string }> | undefined;
      let index = 0;
      const result = { ...EMPTY_RESULT };
      while (true) {
        try {
          rows ??= await this.prisma.ticket.findMany({
            where: {
              status: { in: OPEN_STATUSES },
              id: {
                ...(candidateIds ? { in: candidateIds } : {}),
                ...(this.cursor ? { gt: this.cursor } : {}),
              },
            },
            orderBy: { id: 'asc' },
            take: BATCH_SIZE,
            select: { id: true },
          });
          if (rows.length === 0 && this.cursor) {
            this.cursor = null;
            return { ...EMPTY_RESULT };
          }
          result.scanned = rows.length;
          for (; index < rows.length; index++) {
            const row = rows[index]!;
            try {
              const outcome = await this.processTicket(row.id, now);
              result.notified += outcome.notified;
              result.invalidSnapshots += outcome.invalidSnapshots;
              result.skippedChanged += outcome.skippedChanged;
            } catch (error) {
              if (isRetryableDatabaseError(error)) throw error;
              this.logger.warn(`SLA ticket processing failed (${errorCode(error) ?? 'non-retryable'}); ticket will be reconsidered`);
              result.skippedChanged++;
            }
            this.cursor = row.id;
          }
          if (rows.length < BATCH_SIZE) this.cursor = null;
          this.logger.log(`SLA batch scanned=${result.scanned} notified=${result.notified} invalidSnapshots=${result.invalidSnapshots} skippedChanged=${result.skippedChanged}`);
          return result;
        } catch (error) {
          if (!isRetryableDatabaseError(error) || retries >= MAX_ADDITIONAL_RETRIES) throw error;
          retries++;
          this.logger.warn(`Transient database error in SLA batch; retry ${retries}/${MAX_ADDITIONAL_RETRIES}`);
        }
      }
    } catch (error) {
      this.logger.error(`SLA batch failed (${errorCode(error) ?? 'database error'}); it will be retried on the next scan`);
      return { ...EMPTY_RESULT };
    }
  }

  private async processTicket(ticketId: string, now: Date): Promise<Pick<WorkerBatchResult, 'notified' | 'invalidSnapshots' | 'skippedChanged'>> {
    return this.prisma.$transaction(async (tx) => {
      // Serialize with status/assignment updates; read current data only after obtaining the row lock.
      await tx.$queryRaw(Prisma.sql`SELECT id FROM tickets WHERE id = ${ticketId}::uuid FOR UPDATE`);
      const ticket = await tx.ticket.findUnique({
        where: { id: ticketId },
        select: {
          id: true, code: true, priority: true, status: true, createdAt: true, resolvedAt: true, closedAt: true,
          assigneeId: true,
          ticketSla: { include: { slaPolicy: { select: { priority: true } } } },
        },
      });
      if (!ticket || TERMINAL_STATUSES.includes(ticket.status)) return { notified: 0, invalidSnapshots: 0, skippedChanged: 1 };
      if (!OPEN_STATUSES.includes(ticket.status)) return { notified: 0, invalidSnapshots: 0, skippedChanged: 1 };
      if (!validSnapshot(ticket.ticketSla, ticket.createdAt)) return { notified: 0, invalidSnapshots: 1, skippedChanged: 0 };

      const sla = ticket.ticketSla!;
      const snapshot = computeTicketSla(ticket, {
        ...sla,
        responseTargetMinutes: sla.responseTargetMinutes!,
        resolutionTargetMinutes: sla.resolutionTargetMinutes!,
      }, now);
      const metrics: Array<{ metric: Metric; status: string; dueAt: Date; complete: boolean }> = [
        { metric: 'response', status: snapshot.responseStatus, dueAt: sla.responseDueAt, complete: sla.firstResponseAt !== null },
        { metric: 'resolution', status: snapshot.resolutionStatus, dueAt: sla.resolutionDueAt, complete: false },
      ];
      const alerts = metrics.flatMap((item): Array<typeof item & { stage: Stage }> => {
        if (item.complete) return [];
        if (item.status === 'AT_RISK') return [{ ...item, stage: 'warning' }];
        if (item.status === 'BREACHED') return [{ ...item, stage: 'breached' }];
        return [];
      });
      if (!alerts.length) return { notified: 0, invalidSnapshots: 0, skippedChanged: 0 };

      const supervisorCandidates = !ticket.assigneeId || alerts.some(({ stage }) => stage === 'breached')
        ? await this.findActiveSupervisors(tx)
        : [];
      const candidates = [...new Set(ticket.assigneeId ? [ticket.assigneeId, ...supervisorCandidates] : supervisorCandidates)];
      if (candidates.length) await lockUserAccounts(tx, candidates);
      // READ COMMITTED gives these queries a fresh snapshot after any lock wait.
      const supervisors = supervisorCandidates.length ? await this.findActiveSupervisors(tx, supervisorCandidates) : [];
      const technician = ticket.assigneeId
        ? await tx.user.findMany({ where: { id: ticket.assigneeId, active: true, userRoles: { some: { role: { code: 'TECHNICIAN' } } } }, select: { id: true } })
        : [];

      let notified = 0;
      for (const { metric, stage } of alerts) {
        const recipientIds = new Set(technician.map(({ id }) => id));
        if (!ticket.assigneeId || stage === 'breached') {
          for (const id of supervisors) recipientIds.add(id);
        }
        const type = eventType(metric, stage);
        await tx.slaEvent.upsert({
          where: { ticketId_eventType_policyRevision: { ticketId, eventType: type, policyRevision: sla.policyRevision } },
          create: { ticketId, eventType: type, policyRevision: sla.policyRevision, createdAt: now },
          update: {},
        });
        if (!recipientIds.size) continue;
        const rows = [...recipientIds].map((recipientId) => ({
          userId: recipientId,
          ticketId,
          eventKey: `sla:${ticketId}:${metric}:${stage}:${sla.policyRevision}:${recipientId}`,
          title: `SLA ${metric} ${stage === 'warning' ? 'AT_RISK' : 'BREACHED'} (${ticket.code})`,
          message: `Ticket ${ticket.code} · SLA ${metric} · ${stage === 'warning' ? 'AT_RISK' : 'BREACHED'}`,
          createdAt: now,
        }));
        const created = await tx.notification.createMany({ data: rows, skipDuplicates: true });
        notified += created.count;
      }
      return { notified, invalidSnapshots: 0, skippedChanged: 0 };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  private async findActiveSupervisors(tx: Prisma.TransactionClient, candidateIds?: string[]): Promise<string[]> {
    const supervisors = await tx.user.findMany({
      where: { ...(candidateIds ? { id: { in: candidateIds } } : {}), active: true, userRoles: { some: { role: { code: 'SUPERVISOR' } } } },
      select: { id: true },
    });
    return supervisors.map(({ id }) => id);
  }
}
