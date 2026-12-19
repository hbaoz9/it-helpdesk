import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  Prisma,
  type TicketSla,
  type TicketImpact,
  type TicketPriority,
  type TicketStatus,
  type TicketUrgency,
} from '../generated/prisma/client.js';
import { CategoriesService } from '../categories/categories.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { requesterTicketAssetScope } from '../assets/ticket-asset-scope.js';
import { ticketHardware } from '../inventory/inventory.service.js';
import { ASSIGNABLE_CONDITIONS, recentIncidentWindow, warrantyAttention } from '../assets/asset-attention.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { CreateTicketDto } from './dto/create-ticket.dto.js';
import type { TicketQueryDto } from './dto/ticket-query.dto.js';
import { escapeTicketSearch, getSupervisorQueryScope } from './supervisor-query-scope.js';
import type { TicketActionDto } from './dto/ticket-action.dto.js';
import type { TicketCommentDto } from './dto/ticket-comment.dto.js';
import type {
  AssignTicketDto,
  OverridePriorityDto,
  TriageTicketDto,
} from './dto/supervisor-ticket.dto.js';
import {
  computeTicketSla,
  type PersistedSlaTarget,
  type TicketSlaSnapshot,
} from './ticket-sla.js';
import {
  assignedSlaPage,
  assignedSlaSummary,
  supervisorSlaCount,
  supervisorSlaPage,
} from './assigned-sla-query.js';

export interface SupervisorTechnicianSummary {
  id: string;
  fullName: string;
  email: string;
  activeAssignedCount: number;
  assignedCount: number;
  inProgressCount: number;
  waitingRequesterCount: number;
  resolvedCount: number;
  closedCount: number;
}

export interface SupervisorDashboardSummary {
  totalTickets: number;
  unassignedCount: number;
  triageQueueCount: number;
  inProgressCount: number;
  resolvedCount: number;
  byStatus: Record<TicketStatus, number>;
  byPriority: Record<TicketPriority, number>;
  sla: {
    onTrack: number;
    atRisk: number;
    breached: number;
    met: number;
    completedBreached: number;
    excluded: number;
    unknown: number;
    activeUnknown: number;
  };
  workloadByTechnician: SupervisorTechnicianSummary[];
}

const OPEN_TICKET_STATUSES: TicketStatus[] = [
  'NEW',
  'TRIAGED',
  'ASSIGNED',
  'IN_PROGRESS',
  'WAITING_REQUESTER',
];

import type { TicketTextActionDto } from './dto/ticket-text-action.dto.js';

@Injectable()
export class TicketsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(TicketsService.name);
  private closeTimer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly categoriesService: CategoriesService,
  ) {}

  getPrismaClient(): PrismaService {
    return this.prisma;
  }

  getCategoriesService(): CategoriesService {
    return this.categoriesService;
  }

  onApplicationBootstrap(): void {
    this.closeTimer = setInterval(() => {
      void this.closeExpiredTickets().catch(() =>
        this.logger.warn('Ticket auto-close sweep failed'),
      );
    }, 60_000);
    this.closeTimer.unref();
    void this.closeExpiredTickets().catch(() =>
      this.logger.warn('Ticket auto-close sweep failed'),
    );
  }

  onModuleDestroy(): void {
    if (this.closeTimer) clearInterval(this.closeTimer);
  }

  async closeExpiredTickets(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - 72 * 60 * 60 * 1000);
    const candidates = await this.prisma.ticket.findMany({
      where: { status: 'RESOLVED', resolvedAt: { lte: cutoff } },
      select: { id: true, version: true },
      orderBy: { resolvedAt: 'asc' },
      take: 100,
    });
    let closed = 0;
    for (const candidate of candidates) {
      try {
        const changed = await this.prisma.$transaction(async (tx) => {
          const updated = await tx.ticket.updateMany({
            where: {
              id: candidate.id,
              status: 'RESOLVED',
              version: candidate.version,
              resolvedAt: { lte: cutoff },
            },
            data: {
              status: 'CLOSED',
              closedAt: now,
              version: { increment: 1 },
            },
          });
          if (updated.count !== 1) return false;
          await tx.ticketActivity.create({
            data: {
              ticketId: candidate.id,
              type: 'STATUS',
              visibility: 'PUBLIC',
              fromStatus: 'RESOLVED',
              toStatus: 'CLOSED',
              createdAt: now,
            },
          });
          return true;
        });
        if (changed) closed++;
      } catch {
        this.logger.warn('One Ticket auto-close failed; it will be retried');
      }
    }
    return closed;
  }

  async findAll(user: AuthenticatedUser, query: TicketQueryDto) {
    this.requireTicketRole(user);
    let where: Prisma.TicketWhereInput;
    if (query.scope === 'requested') {
      this.requireRequester(user);
      where = { requesterId: user.id };
    } else if (query.scope === 'assigned') {
      this.requireTechnician(user);
      where = { assigneeId: user.id };
    } else if (query.scope === 'supervisor') {
      this.requireSupervisor(user);
      where = this.buildSupervisorWhere(query);
    } else {
      where = { AND: [this.accessScope(user)] };
    }

    if (query.scope !== 'supervisor') {
      if (query.categoryId) where.categoryId = query.categoryId;
      if (query.status) where.status = query.status as TicketStatus;
      if (query.priority) where.priority = query.priority as TicketPriority;
      if (query.search) {
        where.OR = [
          { code: { contains: query.search, mode: 'insensitive' } },
          { title: { contains: query.search, mode: 'insensitive' } },
          { description: { contains: query.search, mode: 'insensitive' } },
          { requester: { fullName: { contains: query.search, mode: 'insensitive' } } },
        ];
      }
    }

    const skip = ((query.page ?? 1) - 1) * (query.limit ?? 100);
    const take = query.limit ?? 100;
    const includeSla =
      query.scope === 'assigned' || query.scope === 'supervisor';
    const filterBySla = includeSla && query.slaStatus !== undefined;
    const now = new Date();
    const pageIds = filterBySla
      ? await this.prisma.$queryRaw<{ id: string }[]>(
          query.scope === 'assigned'
            ? assignedSlaPage(user.id, now, query)
            : supervisorSlaPage(now, query),
        )
      : null;
    if (pageIds?.length === 0) return [];
    const tickets = await this.prisma.ticket.findMany({
      where: pageIds
        ? { AND: [where, { id: { in: pageIds.map(({ id }) => id) } }] }
        : where,
      include: {
        category: true,
        requester: { select: { id: true, fullName: true } },
        assignee: { select: { id: true, fullName: true } },
        ...(includeSla
          ? { ticketSla: { include: { slaPolicy: { select: { priority: true } } } } }
          : {}),
      },
      orderBy:
        query.scope === 'supervisor'
          ? [{ createdAt: 'desc' }, { id: 'desc' }]
          : { createdAt: 'desc' },
      // SLA status is computed from timestamps, so filter it before paginating.
      ...(!filterBySla ? { skip, take } : {}),
    });

    if (includeSla) {
      const ticketsWithSla = tickets.map(({ ticketSla, ...ticket }) => ({
        ...ticket,
        sla: this.hasSlaSnapshot(ticketSla)
          ? computeTicketSla(ticket, ticketSla, now)
          : null,
      }));
      if (!pageIds) return ticketsWithSla;
      const order = new Map(pageIds.map(({ id }, index) => [id, index]));
      return ticketsWithSla.sort(
        (a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
      );
    }

    return tickets.map(({ ticketSla, ...ticket }) => {
      void ticketSla;
      return ticket;
    });
  }

  async countSupervisor(
    user: AuthenticatedUser,
    query: TicketQueryDto,
    now = new Date(),
  ): Promise<{ total: number }> {
    this.requireSupervisor(user);
    if (query.slaStatus !== undefined) {
      const rows = await this.prisma.$queryRaw<{ total: bigint }[]>(
        supervisorSlaCount(now, query),
      );
      return { total: Number(rows[0]?.total ?? 0) };
    }
    const total = await this.prisma.ticket.count({
      where: this.buildSupervisorWhere(query),
    });
    return { total };
  }

  async findById(
    user: AuthenticatedUser,
    id: string,
    scope?: 'requested' | 'assigned' | 'supervisor',
  ) {
    this.requireTicketRole(user);
    let where: Prisma.TicketWhereInput;
    if (scope === 'requested') {
      this.requireRequester(user);
      where = { id, requesterId: user.id };
    } else if (scope === 'assigned') {
      this.requireTechnician(user);
      where = this.assignedTicketWhere(user, id);
    } else if (scope === 'supervisor') {
      this.requireSupervisor(user);
      where = { id };
    } else {
      where = { id, AND: [this.accessScope(user)] };
    }

    const ticket = await this.prisma.ticket.findFirst({
      where,
      include: {
        category: true,
        requester: { select: { id: true, fullName: true, email: true } },
        assignee: { select: { id: true, fullName: true } },
        asset: {
          select: {
            id: true,
            assetTag: true,
            name: true,
            status: true,
            location: true,
            category: { select: { id: true, name: true } },
          },
        },
      },
    });
    if (!ticket) {
      throw new NotFoundException('Ticket not found');
    }
    const internalView = scope === 'assigned' || scope === 'supervisor' ||
      (!scope && (user.roles.includes('SUPERVISOR') ||
        (user.roles.includes('TECHNICIAN') && ticket.assigneeId === user.id)));
    if (ticket.assetId && !internalView) {
      const asset = await this.prisma.asset.findFirst({
        where: { ...requesterTicketAssetScope(user.id), id: ticket.assetId },
        select: {
          id: true,
          assetTag: true,
          name: true,
          status: true,
          location: true,
          manufacturer: true,
          model: true,
          condition: true,
          category: { select: { id: true, name: true } },
        },
      });
      const hardware = asset ? await ticketHardware(this.prisma, asset.id, ticket.requesterId, ticket.createdAt) : null;
      return { ...ticket, asset: asset ? { ...asset, hardware } : null };
    }
    if (ticket.asset) {
      const hardware = await ticketHardware(this.prisma, ticket.asset.id, ticket.requesterId, ticket.createdAt);
      return { ...ticket, asset: { ...ticket.asset, hardware } };
    }
    return ticket;
  }

  async getTechnicianSummary(user: AuthenticatedUser) {
    this.requireTechnician(user);
    const now = new Date();
    const resolvedCutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const [total, inProgress, waitingRequester, resolved, highPriority, requesterReplyActivities, slaCounts] = await Promise.all([
      this.prisma.ticket.count({ where: { assigneeId: user.id } }),
      this.prisma.ticket.count({ where: { assigneeId: user.id, status: 'IN_PROGRESS' } }),
      this.prisma.ticket.count({ where: { assigneeId: user.id, status: 'WAITING_REQUESTER' } }),
      this.prisma.ticket.count({
        where: {
          assigneeId: user.id,
          status: { in: ['RESOLVED', 'CLOSED'] },
          resolvedAt: { gte: resolvedCutoff },
        },
      }),
      this.prisma.ticket.count({ where: { assigneeId: user.id, status: { notIn: ['RESOLVED', 'CLOSED', 'REJECTED'] }, priority: 'P1' } }),
      this.prisma.ticketActivity.findMany({
        where: {
          type: 'STATUS',
          visibility: 'PUBLIC',
          fromStatus: 'WAITING_REQUESTER',
          toStatus: 'IN_PROGRESS',
          ticket: { assigneeId: user.id, status: 'IN_PROGRESS' },
        },
        select: { ticketId: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 100,
      }),
      this.prisma.$queryRaw<{ atRisk: bigint; breached: bigint; unknown: bigint }[]>(
        assignedSlaSummary(user.id, now),
      ),
    ]);
    const requesterReplies = new Set(requesterReplyActivities.map((activity) => activity.ticketId)).size;
    const slaSummary = {
      slaAtRisk: Number(slaCounts[0]?.atRisk ?? 0),
      slaBreached: Number(slaCounts[0]?.breached ?? 0),
      slaUnknown: Number(slaCounts[0]?.unknown ?? 0),
    };

    return {
      total, inProgress, waitingRequester, resolved, highPriority, requesterReplies,
      ...slaSummary,
    };
  }

  async getTechnicianActivity(user: AuthenticatedUser, id: string) {
    this.requireTechnician(user);
    await this.assertAssignedTicket(this.prisma.ticket, user, id);
    return this.prisma.ticketActivity.findMany({
      where: { ticketId: id },
      select: {
        id: true,
        type: true,
        visibility: true,
        content: true,
        fromStatus: true,
        toStatus: true,
        createdAt: true,
        actor: { select: { id: true, fullName: true } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async startAssignedTicket(user: AuthenticatedUser, id: string, dto: TicketActionDto) {
    this.requireTechnician(user);
    await this.prisma.$transaction(async (tx) => {
      const ticket = await this.assertAssignedTicket(tx.ticket, user, id);
      if (ticket.status !== 'ASSIGNED') {
        throw new ConflictException('Only assigned tickets can be started');
      }
      const updated = await tx.ticket.updateMany({
        where: { id, assigneeId: user.id, status: ticket.status, version: dto.version },
        data: { status: 'IN_PROGRESS', version: { increment: 1 } },
      });
      if (updated.count !== 1) throw new ConflictException('Ticket changed. Reload and try again');
      const now = new Date();
      await tx.ticketSla.updateMany({
        where: { ticketId: id, firstResponseAt: null },
        data: { firstResponseAt: now },
      });
      await tx.ticketActivity.create({
        data: {
          ticketId: id, actorId: user.id, type: 'STATUS', visibility: 'PUBLIC',
          fromStatus: ticket.status, toStatus: 'IN_PROGRESS',
          createdAt: now,
        },
      });
    });
    return this.findById(user, id, 'assigned');
  }

  async addTechnicianComment(user: AuthenticatedUser, id: string, dto: TicketTextActionDto) {
    return this.addAssignedComment(user, id, dto, 'PUBLIC');
  }

  async addTechnicianNote(user: AuthenticatedUser, id: string, dto: TicketTextActionDto) {
    return this.addAssignedComment(user, id, dto, 'INTERNAL');
  }

  private async addAssignedComment(
    user: AuthenticatedUser,
    id: string,
    dto: TicketTextActionDto,
    visibility: 'PUBLIC' | 'INTERNAL',
  ) {
    this.requireTechnician(user);
    return this.prisma.$transaction(async (tx) => {
      const ticket = await this.assertAssignedTicket(tx.ticket, user, id);
      if (ticket.status !== 'IN_PROGRESS') {
        throw new ConflictException('Ticket must be in progress to add a comment or note');
      }
      const updated = await tx.ticket.updateMany({
        where: { id, assigneeId: user.id, status: 'IN_PROGRESS', version: dto.version },
        data: { version: { increment: 1 } },
      });
      if (updated.count !== 1) throw new ConflictException('Ticket changed. Reload and try again');
      return tx.ticketActivity.create({
        data: {
          ticketId: id, actorId: user.id, type: 'COMMENT', visibility, content: dto.content,
        },
        select: {
          id: true, type: true, visibility: true, content: true, fromStatus: true, toStatus: true,
          createdAt: true, actor: { select: { id: true, fullName: true } },
        },
      });
    });
  }

  async requestInformation(user: AuthenticatedUser, id: string, dto: TicketTextActionDto) {
    this.requireTechnician(user);
    await this.prisma.$transaction(async (tx) => {
      const ticket = await this.assertAssignedTicket(tx.ticket, user, id);
      if (ticket.status !== 'IN_PROGRESS') {
        throw new ConflictException('Only in-progress tickets can request information');
      }
      const updated = await tx.ticket.updateMany({
        where: { id, assigneeId: user.id, status: 'IN_PROGRESS', version: dto.version },
        data: { status: 'WAITING_REQUESTER', version: { increment: 1 } },
      });
      if (updated.count !== 1) throw new ConflictException('Ticket changed. Reload and try again');
      await tx.ticketActivity.create({
        data: {
          ticketId: id, actorId: user.id, type: 'STATUS', visibility: 'PUBLIC',
          content: dto.content, fromStatus: 'IN_PROGRESS', toStatus: 'WAITING_REQUESTER',
        },
      });
    });
    return this.findById(user, id, 'assigned');
  }

  async resolveAssignedTicket(user: AuthenticatedUser, id: string, dto: TicketTextActionDto) {
    this.requireTechnician(user);
    await this.prisma.$transaction(async (tx) => {
      const ticket = await this.assertAssignedTicket(tx.ticket, user, id);
      if (ticket.status !== 'IN_PROGRESS') {
        throw new ConflictException('Only in-progress tickets can be resolved');
      }
      const now = new Date();
      const updated = await tx.ticket.updateMany({
        where: { id, assigneeId: user.id, status: 'IN_PROGRESS', version: dto.version },
        data: {
          status: 'RESOLVED', resolutionNote: dto.content, resolvedAt: now,
          closedAt: null, version: { increment: 1 },
        },
      });
      if (updated.count !== 1) throw new ConflictException('Ticket changed. Reload and try again');
      await tx.ticketSla.updateMany({
        where: { ticketId: id },
        data: { lastResolvedAt: now },
      });
      const remoteSessionDelegate = (
        tx as {
          remoteSupportSession?: Prisma.TransactionClient['remoteSupportSession'];
        }
      ).remoteSupportSession;
      if (remoteSessionDelegate) {
        await remoteSessionDelegate.updateMany({
          where: {
            ticketId: id,
            status: { in: ['REQUESTED', 'APPROVED', 'IN_PROGRESS'] },
          },
          data: {
            status: 'CANCELLED',
            endedAt: now,
            cancelReason:
              'Hủy tự động khi Ticket chuyển sang trạng thái Đã giải quyết (RESOLVED)',
          },
        });
      }
      await tx.ticketActivity.create({
        data: {
          ticketId: id, actorId: user.id, type: 'STATUS', visibility: 'PUBLIC',
          content: dto.content, fromStatus: 'IN_PROGRESS', toStatus: 'RESOLVED', createdAt: now,
        },
      });
    });
    return this.findById(user, id, 'assigned');
  }

  async countRequested(user: AuthenticatedUser, query: TicketQueryDto) {
    this.requireRequester(user);
    const where: Prisma.TicketWhereInput = { requesterId: user.id };
    if (query.categoryId) where.categoryId = query.categoryId;
    if (query.status) where.status = query.status as TicketStatus;
    if (query.priority) where.priority = query.priority as TicketPriority;
    if (query.search) {
      where.OR = [
        { code: { contains: query.search, mode: 'insensitive' } },
        { title: { contains: query.search, mode: 'insensitive' } },
        { description: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    return { total: await this.prisma.ticket.count({ where }) };
  }

  async getRequesterActivity(user: AuthenticatedUser, id: string) {
    this.requireRequester(user);
    const ticket = await this.prisma.ticket.findFirst({
      where: { id, requesterId: user.id },
      select: { id: true },
    });
    if (!ticket) throw new NotFoundException('Ticket not found');
    return this.prisma.ticketActivity.findMany({
      where: { ticketId: id, visibility: 'PUBLIC' },
      select: {
        id: true,
        type: true,
        content: true,
        fromStatus: true,
        toStatus: true,
        createdAt: true,
        actor: { select: { id: true, fullName: true } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async addRequesterComment(
    user: AuthenticatedUser,
    id: string,
    dto: TicketCommentDto,
  ) {
    this.requireRequester(user);
    const activity = await this.prisma.$transaction(async (tx) => {
      const ticket = await tx.ticket.findFirst({
        where: { id, requesterId: user.id },
        select: { status: true },
      });
      if (!ticket) throw new NotFoundException('Ticket not found');
      if (!OPEN_TICKET_STATUSES.includes(ticket.status)) {
        throw new ConflictException('This ticket is not open for comments');
      }
      const updated = await tx.ticket.updateMany({
        where: {
          id,
          requesterId: user.id,
          version: dto.version,
          status: { in: OPEN_TICKET_STATUSES },
        },
        data: ticket.status === 'WAITING_REQUESTER'
          ? { status: 'IN_PROGRESS', version: { increment: 1 } }
          : { version: { increment: 1 } },
      });
      if (updated.count !== 1) {
        throw new ConflictException('Ticket changed. Reload and try again');
      }
      if (ticket.status === 'WAITING_REQUESTER') {
        await tx.ticketActivity.create({
          data: {
            ticketId: id,
            actorId: user.id,
            type: 'STATUS',
            visibility: 'PUBLIC',
            fromStatus: 'WAITING_REQUESTER',
            toStatus: 'IN_PROGRESS',
          },
        });
      }
      return tx.ticketActivity.create({
        data: {
          ticketId: id,
          actorId: user.id,
          type: 'COMMENT',
          visibility: 'PUBLIC',
          content: dto.content,
        },
        select: {
          id: true,
          type: true,
          content: true,
          fromStatus: true,
          toStatus: true,
          createdAt: true,
          actor: { select: { id: true, fullName: true } },
        },
      });
    });
    return activity;
  }

  async closeRequesterTicket(
    user: AuthenticatedUser,
    id: string,
    dto: TicketActionDto,
  ) {
    this.requireRequester(user);
    await this.prisma.$transaction(async (tx) => {
      const ticket = await tx.ticket.findFirst({
        where: { id, requesterId: user.id },
        select: { status: true },
      });
      if (!ticket) throw new NotFoundException('Ticket not found');
      if (ticket.status !== 'RESOLVED') {
        throw new ConflictException('Only resolved tickets can be closed');
      }
      const now = new Date();
      const updated = await tx.ticket.updateMany({
        where: {
          id,
          requesterId: user.id,
          status: 'RESOLVED',
          version: dto.version,
        },
        data: { status: 'CLOSED', closedAt: now, version: { increment: 1 } },
      });
      if (updated.count !== 1) {
        throw new ConflictException('Ticket changed. Reload and try again');
      }
      await tx.ticketActivity.create({
        data: {
          ticketId: id,
          actorId: user.id,
          type: 'STATUS',
          visibility: 'PUBLIC',
          fromStatus: 'RESOLVED',
          toStatus: 'CLOSED',
          createdAt: now,
        },
      });
    });
    return this.findById(user, id, 'requested');
  }

  async reopenRequesterTicket(
    user: AuthenticatedUser,
    id: string,
    dto: TicketActionDto,
    now = new Date(),
  ) {
    this.requireRequester(user);
    const cutoff = new Date(now.getTime() - 72 * 60 * 60 * 1000);
    await this.prisma.$transaction(async (tx) => {
      const ticket = await tx.ticket.findFirst({
        where: { id, requesterId: user.id },
        select: { status: true, resolvedAt: true, assigneeId: true },
      });
      if (!ticket) throw new NotFoundException('Ticket not found');
      if (ticket.status !== 'RESOLVED') {
        throw new ConflictException('Only resolved tickets can be reopened');
      }
      if (
        !ticket.resolvedAt ||
        ticket.resolvedAt <= cutoff ||
        ticket.resolvedAt > now
      ) {
        throw new ConflictException(
          'The 72-hour reopen window has expired or is unavailable',
        );
      }
      const nextStatus: TicketStatus = ticket.assigneeId
        ? 'ASSIGNED'
        : 'TRIAGED';
      const updated = await tx.ticket.updateMany({
        where: {
          id,
          requesterId: user.id,
          status: 'RESOLVED',
          version: dto.version,
          resolvedAt: { gt: cutoff, lte: now },
        },
        data: {
          status: nextStatus,
          resolvedAt: null,
          closedAt: null,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException('Ticket changed. Reload and try again');
      }
      await tx.ticketActivity.create({
        data: {
          ticketId: id,
          actorId: user.id,
          type: 'STATUS',
          visibility: 'PUBLIC',
          fromStatus: 'RESOLVED',
          toStatus: nextStatus,
          content: dto.reason,
          createdAt: now,
        },
      });
    });
    return this.findById(user, id, 'requested');
  }

  async create(user: AuthenticatedUser, dto: CreateTicketDto) {
    if (!user.roles.includes('REQUESTER')) {
      throw new ForbiddenException('Ticket creation requires REQUESTER role');
    }
    const category = await this.prisma.category.findFirst({
      where: { id: dto.categoryId, active: true },
      select: { id: true },
    });
    if (!category) {
      throw new BadRequestException('Category is unavailable');
    }
    const impact = dto.impact as TicketImpact;
    const urgency = dto.urgency as TicketUrgency;
    const priority = this.calculatePriority(impact, urgency);

    return this.prisma.$transaction(async (tx) => {
      if (dto.assetId) {
        // Coordinate with the Asset lifecycle's row lock: a return must either
        // finish before this permission check, or wait until the ticket is saved.
        await tx.$queryRaw`
          SELECT id FROM assets
          WHERE id = ${dto.assetId}::uuid AND deleted_at IS NULL
          FOR SHARE
        `;
        const asset = await tx.asset.findFirst({
          where: { id: dto.assetId, ...requesterTicketAssetScope(user.id) },
          select: { id: true },
        });
        if (!asset) {
          throw new BadRequestException({
            statusCode: 400,
            message: 'Asset is unavailable',
            code: 'TICKET_ASSET_UNAVAILABLE',
          });
        }
      }
      const policy = await tx.slaPolicy.findUnique({ where: { priority } });
      if (
        !policy?.active ||
        policy.responseMinutes <= 0 ||
        policy.resolutionMinutes <= 0
      ) {
        throw new ServiceUnavailableException(`No active SLA policy for ${priority}`);
      }
      const now = new Date();
      return tx.ticket.create({
        data: {
          code: `INC-${now.getFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`,
          type: 'INCIDENT',
          title: dto.title,
          description: dto.description,
          categoryId: category.id,
          assetId: dto.assetId,
          impact,
          urgency,
          priority,
          requesterId: user.id,
          createdAt: now,
          ticketSla: {
            create: {
              slaPolicyId: policy.id,
              policyRevision: policy.revision,
              responseTargetMinutes: policy.responseMinutes,
              resolutionTargetMinutes: policy.resolutionMinutes,
              responseDueAt: new Date(now.getTime() + policy.responseMinutes * 60_000),
              resolutionDueAt: new Date(now.getTime() + policy.resolutionMinutes * 60_000),
            },
          },
        },
        include: {
          category: true,
          requester: { select: { id: true, fullName: true, email: true } },
          assignee: { select: { id: true, fullName: true } },
        },
      });
    });
  }

  /* =========================================================================
     SUPERVISOR WORKFLOW, ASSIGNMENT, DASHBOARD & SLA FOUNDATION
  ========================================================================= */

  async listTechnicians(
    user: AuthenticatedUser,
  ): Promise<SupervisorTechnicianSummary[]> {
    this.requireSupervisor(user);
    const technicians = await this.prisma.user.findMany({
      where: {
        active: true,
        userRoles: {
          some: {
            role: { code: 'TECHNICIAN' },
          },
        },
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        assignedTickets: {
          select: { status: true },
        },
      },
      orderBy: { fullName: 'asc' },
    });

    return technicians.map((tech) => {
      let assignedCount = 0;
      let inProgressCount = 0;
      let waitingRequesterCount = 0;
      let resolvedCount = 0;
      let closedCount = 0;

      for (const ticket of tech.assignedTickets) {
        if (ticket.status === 'ASSIGNED') assignedCount++;
        else if (ticket.status === 'IN_PROGRESS') inProgressCount++;
        else if (ticket.status === 'WAITING_REQUESTER') waitingRequesterCount++;
        else if (ticket.status === 'RESOLVED') resolvedCount++;
        else if (ticket.status === 'CLOSED') closedCount++;
      }

      return {
        id: tech.id,
        fullName: tech.fullName,
        email: tech.email,
        activeAssignedCount:
          assignedCount + inProgressCount + waitingRequesterCount,
        assignedCount,
        inProgressCount,
        waitingRequesterCount,
        resolvedCount,
        closedCount,
      };
    });
  }

  async triageTicket(
    user: AuthenticatedUser,
    id: string,
    dto: TriageTicketDto,
    now = new Date(),
  ) {
    this.requireSupervisor(user);
    await this.prisma.$transaction(async (tx) => {
      const ticket = await tx.ticket.findFirst({
        where: { id },
        select: {
          id: true,
          code: true,
          title: true,
          status: true,
          requesterId: true,
          categoryId: true,
          impact: true,
          urgency: true,
          priority: true,
        },
      });
      if (!ticket) throw new NotFoundException('Ticket not found');
      if (ticket.status !== 'NEW') {
        throw new ConflictException('Only NEW tickets can be triaged');
      }

      let nextCategoryId = ticket.categoryId;
      if (dto.categoryId && dto.categoryId !== ticket.categoryId) {
        const category = await tx.category.findFirst({
          where: { id: dto.categoryId, active: true },
          select: { id: true },
        });
        if (!category) {
          throw new BadRequestException('Category is unavailable');
        }
        nextCategoryId = category.id;
      }

      const nextImpact = (dto.impact ?? ticket.impact) as TicketImpact;
      const nextUrgency = (dto.urgency ?? ticket.urgency) as TicketUrgency;
      const matrixPriority = this.calculatePriority(nextImpact, nextUrgency);
      const nextPriority = (dto.priority ?? matrixPriority) as TicketPriority;

      if (
        dto.priority &&
        dto.priority !== matrixPriority &&
        (!dto.reason || dto.reason.trim().length < 3)
      ) {
        throw new BadRequestException(
          'Priority override during triage requires a reason of at least 3 characters',
        );
      }

      const updated = await tx.ticket.updateMany({
        where: { id, status: 'NEW', version: dto.version },
        data: {
          status: 'TRIAGED',
          categoryId: nextCategoryId,
          impact: nextImpact,
          urgency: nextUrgency,
          priority: nextPriority,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException('Ticket changed. Reload and try again');
      }

      const auditDetails: string[] = [
        `Phân loại Ticket (Impact: ${nextImpact}, Urgency: ${nextUrgency} → Priority: ${nextPriority})`,
      ];
      if (dto.priority && dto.priority !== matrixPriority) {
        auditDetails.push(`Điều chỉnh từ ${matrixPriority} sang ${nextPriority}`);
      }
      if (dto.reason) {
        auditDetails.push(`Ghi chú: ${dto.reason}`);
      }

      await tx.ticketActivity.create({
        data: {
          ticketId: id,
          actorId: user.id,
          type: 'STATUS',
          visibility: 'PUBLIC',
          fromStatus: 'NEW',
          toStatus: 'TRIAGED',
          content: auditDetails.join(' · '),
          createdAt: now,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: 'TICKET_TRIAGED',
          entityType: 'TICKET',
          entityId: id,
          ticketId: id,
          reason: dto.reason ?? null,
          beforeJson: JSON.stringify({
            status: ticket.status,
            categoryId: ticket.categoryId,
            impact: ticket.impact,
            urgency: ticket.urgency,
            priority: ticket.priority,
          }),
          afterJson: JSON.stringify({
            status: 'TRIAGED',
            categoryId: nextCategoryId,
            impact: nextImpact,
            urgency: nextUrgency,
            priority: nextPriority,
          }),
          createdAt: now,
        },
      });

      const ticketLabel = ticket.code ?? id;
      const ticketTitle = ticket.title ?? ticketLabel;
      if (ticket.requesterId && ticket.requesterId !== user.id) {
        await tx.notification.create({
          data: {
            userId: ticket.requesterId,
            ticketId: id,
            eventKey: `ticket_triaged:${id}:v${dto.version + 1}`,
            title: `Ticket ${ticketLabel} đã được phân loại (${nextPriority})`,
            message: `${user.fullName} đã phân loại yêu cầu "${ticketTitle}" sang trạng thái TRIAGED với mức ưu tiên ${nextPriority}.${dto.reason ? ` Ghi chú: ${dto.reason}` : ''}`,
            createdAt: now,
          },
        });
      }
    });

    return this.findById(user, id);
  }

  async assignTicket(
    user: AuthenticatedUser,
    id: string,
    dto: AssignTicketDto,
    now = new Date(),
  ) {
    this.requireSupervisor(user);
    await this.prisma.$transaction(async (tx) => {
      const ticket = await tx.ticket.findFirst({
        where: { id },
        select: {
          id: true,
          code: true,
          title: true,
          priority: true,
          status: true,
          requesterId: true,
          assigneeId: true,
          assignee: { select: { id: true, fullName: true } },
        },
      });
      if (!ticket) throw new NotFoundException('Ticket not found');

      if (ticket.status === 'NEW') {
        throw new ConflictException('Ticket must be triaged before assignment');
      }
      if (['RESOLVED', 'CLOSED', 'REJECTED'].includes(ticket.status)) {
        throw new ConflictException(
          'Cannot assign a resolved, closed, or rejected ticket',
        );
      }
      if (dto.assigneeId === ticket.requesterId) {
        throw new BadRequestException(
          'Technician cannot be assigned to their own requested ticket',
        );
      }
      if (ticket.assigneeId === dto.assigneeId) {
        throw new BadRequestException(
          'Ticket is already assigned to this technician',
        );
      }

      const technician = await tx.user.findFirst({
        where: {
          id: dto.assigneeId,
          active: true,
          userRoles: {
            some: {
              role: { code: 'TECHNICIAN' },
            },
          },
        },
        select: { id: true, fullName: true },
      });
      if (!technician) {
        throw new BadRequestException(
          'Selected assignee is not an active technician',
        );
      }

      const nextStatus: TicketStatus =
        ticket.status === 'TRIAGED' ? 'ASSIGNED' : ticket.status;

      const updated = await tx.ticket.updateMany({
        where: {
          id,
          status: ticket.status,
          version: dto.version,
        },
        data: {
          assigneeId: technician.id,
          status: nextStatus,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException('Ticket changed. Reload and try again');
      }

      const isReassign =
        ticket.assignee !== null && ticket.assignee.id !== technician.id;
      if (isReassign) {
        const remoteSessionDelegate = (
          tx as {
            remoteSupportSession?: Prisma.TransactionClient['remoteSupportSession'];
          }
        ).remoteSupportSession;
        if (remoteSessionDelegate) {
          await remoteSessionDelegate.updateMany({
            where: {
              ticketId: id,
              status: { in: ['REQUESTED', 'APPROVED', 'IN_PROGRESS'] },
            },
            data: {
              status: 'CANCELLED',
              endedAt: now,
              cancelReason: `Hủy tự động do điều chuyển kỹ thuật viên (${ticket.assignee!.fullName} → ${technician.fullName})`,
            },
          });
        }
      }
      const baseNote = isReassign
        ? `Phân công lại kỹ thuật viên: ${ticket.assignee!.fullName} → ${technician.fullName}`
        : `Phân công kỹ thuật viên: ${technician.fullName}`;
      const content = dto.reason ? `${baseNote} · Lý do: ${dto.reason}` : baseNote;

      await tx.ticketActivity.create({
        data: {
          ticketId: id,
          actorId: user.id,
          type: 'STATUS',
          visibility: 'PUBLIC',
          fromStatus: ticket.status,
          toStatus: nextStatus,
          content,
          createdAt: now,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: isReassign ? 'TICKET_REASSIGNED' : 'TICKET_ASSIGNED',
          entityType: 'TICKET',
          entityId: id,
          ticketId: id,
          reason: dto.reason ?? null,
          beforeJson: JSON.stringify({
            status: ticket.status,
            assigneeId: ticket.assigneeId,
            assigneeName: ticket.assignee?.fullName ?? null,
          }),
          afterJson: JSON.stringify({
            status: nextStatus,
            assigneeId: technician.id,
            assigneeName: technician.fullName,
          }),
          createdAt: now,
        },
      });

      const ticketLabel = ticket.code ?? id;
      const ticketTitle = ticket.title ?? ticketLabel;
      const nextVersion = dto.version + 1;
      const prioritySuffix = ticket.priority ? ` (${ticket.priority})` : '';

      await tx.notification.create({
        data: {
          userId: technician.id,
          ticketId: id,
          eventKey: `ticket_${isReassign ? 'reassigned_to' : 'assigned'}:${id}:v${nextVersion}:${technician.id}`,
          title: isReassign
            ? `Bạn được điều chuyển Ticket ${ticketLabel}`
            : `Bạn được phân công Ticket ${ticketLabel}`,
          message: `${user.fullName} đã ${isReassign ? `điều chuyển từ ${ticket.assignee!.fullName} sang bạn` : 'phân công cho bạn'} xử lý yêu cầu "${ticketTitle}"${prioritySuffix}.${dto.reason ? ` Lý do: ${dto.reason}` : ''}`,
          createdAt: now,
        },
      });

      if (isReassign && ticket.assignee && ticket.assignee.id !== technician.id) {
        await tx.notification.create({
          data: {
            userId: ticket.assignee.id,
            ticketId: id,
            eventKey: `ticket_reassigned_from:${id}:v${nextVersion}:${ticket.assignee.id}`,
            title: `Ticket ${ticketLabel} đã được điều chuyển`,
            message: `${user.fullName} đã điều chuyển yêu cầu "${ticketTitle}" cho kỹ thuật viên ${technician.fullName}.${dto.reason ? ` Lý do: ${dto.reason}` : ''}`,
            createdAt: now,
          },
        });
      }

      if (
        ticket.requesterId &&
        ticket.requesterId !== technician.id &&
        ticket.requesterId !== ticket.assignee?.id &&
        ticket.requesterId !== user.id
      ) {
        await tx.notification.create({
          data: {
            userId: ticket.requesterId,
            ticketId: id,
            eventKey: `ticket_${isReassign ? 'reassigned' : 'assigned'}_requester:${id}:v${nextVersion}`,
            title: isReassign
              ? `Ticket ${ticketLabel} đã thay đổi kỹ thuật viên`
              : `Ticket ${ticketLabel} đã có kỹ thuật viên phụ trách`,
            message: `${user.fullName} đã ${isReassign ? 'chuyển' : 'phân công'} yêu cầu "${ticketTitle}" cho kỹ thuật viên ${technician.fullName}.`,
            createdAt: now,
          },
        });
      }
    });

    return this.findById(user, id);
  }

  async rejectTicket(
    user: AuthenticatedUser,
    id: string,
    dto: TicketActionDto,
    now = new Date(),
  ) {
    this.requireSupervisor(user);
    await this.prisma.$transaction(async (tx) => {
      const ticket = await tx.ticket.findFirst({
        where: { id },
        select: {
          id: true,
          code: true,
          title: true,
          status: true,
          requesterId: true,
        },
      });
      if (!ticket) throw new NotFoundException('Ticket not found');

      if (ticket.status !== 'NEW' && ticket.status !== 'TRIAGED') {
        throw new ConflictException(
          'Only NEW or TRIAGED tickets can be rejected',
        );
      }

      const updated = await tx.ticket.updateMany({
        where: { id, status: ticket.status, version: dto.version },
        data: {
          status: 'REJECTED',
          closedAt: now,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException('Ticket changed. Reload and try again');
      }

      await tx.ticketActivity.create({
        data: {
          ticketId: id,
          actorId: user.id,
          type: 'STATUS',
          visibility: 'PUBLIC',
          fromStatus: ticket.status,
          toStatus: 'REJECTED',
          content: `Từ chối yêu cầu · Lý do: ${dto.reason}`,
          createdAt: now,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: 'TICKET_REJECTED',
          entityType: 'TICKET',
          entityId: id,
          ticketId: id,
          reason: dto.reason ?? null,
          beforeJson: JSON.stringify({ status: ticket.status }),
          afterJson: JSON.stringify({ status: 'REJECTED' }),
          createdAt: now,
        },
      });

      const ticketLabel = ticket.code ?? id;
      const ticketTitle = ticket.title ?? ticketLabel;
      if (ticket.requesterId && ticket.requesterId !== user.id) {
        await tx.notification.create({
          data: {
            userId: ticket.requesterId,
            ticketId: id,
            eventKey: `ticket_rejected:${id}:v${dto.version + 1}`,
            title: `Ticket ${ticketLabel} đã bị từ chối`,
            message: `${user.fullName} đã từ chối yêu cầu "${ticketTitle}". Lý do: ${dto.reason}`,
            createdAt: now,
          },
        });
      }
    });

    return this.findById(user, id);
  }

  async overridePriority(
    user: AuthenticatedUser,
    id: string,
    dto: OverridePriorityDto,
    now = new Date(),
  ) {
    this.requireSupervisor(user);
    await this.prisma.$transaction(async (tx) => {
      const ticket = await tx.ticket.findFirst({
        where: { id },
        select: {
          id: true,
          code: true,
          title: true,
          status: true,
          priority: true,
          requesterId: true,
          assigneeId: true,
        },
      });
      if (!ticket) throw new NotFoundException('Ticket not found');

      if (ticket.status === 'CLOSED' || ticket.status === 'REJECTED') {
        throw new ConflictException(
          'Cannot override priority of a closed or rejected ticket',
        );
      }

      const nextPriority = dto.priority as TicketPriority;
      if (nextPriority === ticket.priority) {
        throw new BadRequestException(
          'New priority must differ from current priority',
        );
      }

      const updated = await tx.ticket.updateMany({
        where: { id, status: ticket.status, version: dto.version },
        data: {
          priority: nextPriority,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException('Ticket changed. Reload and try again');
      }

      await tx.ticketActivity.create({
        data: {
          ticketId: id,
          actorId: user.id,
          type: 'STATUS',
          visibility: 'PUBLIC',
          fromStatus: ticket.status,
          toStatus: ticket.status,
          content: `Điều chỉnh mức ưu tiên: ${ticket.priority} → ${nextPriority} · Lý do: ${dto.reason}`,
          createdAt: now,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: 'TICKET_PRIORITY_OVERRIDDEN',
          entityType: 'TICKET',
          entityId: id,
          ticketId: id,
          reason: dto.reason,
          beforeJson: JSON.stringify({
            priority: ticket.priority,
            status: ticket.status,
          }),
          afterJson: JSON.stringify({
            priority: nextPriority,
            status: ticket.status,
          }),
          createdAt: now,
        },
      });

      const ticketLabel = ticket.code ?? id;
      const ticketTitle = ticket.title ?? ticketLabel;
      const nextVersion = dto.version + 1;

      if (ticket.assigneeId) {
        await tx.notification.create({
          data: {
            userId: ticket.assigneeId,
            ticketId: id,
            eventKey: `ticket_priority_override:${id}:v${nextVersion}:${ticket.assigneeId}`,
            title: `Ticket ${ticketLabel} đổi mức ưu tiên: ${ticket.priority} → ${nextPriority}`,
            message: `${user.fullName} đã điều chỉnh mức ưu tiên yêu cầu "${ticketTitle}" từ ${ticket.priority} sang ${nextPriority}. Lý do: ${dto.reason}`,
            createdAt: now,
          },
        });
      }

      if (
        ticket.requesterId &&
        ticket.requesterId !== ticket.assigneeId &&
        ticket.requesterId !== user.id
      ) {
        await tx.notification.create({
          data: {
            userId: ticket.requesterId,
            ticketId: id,
            eventKey: `ticket_priority_override_requester:${id}:v${nextVersion}`,
            title: `Ticket ${ticketLabel} đã cập nhật mức ưu tiên (${nextPriority})`,
            message: `${user.fullName} đã điều chỉnh mức ưu tiên yêu cầu "${ticketTitle}" từ ${ticket.priority} sang ${nextPriority}. Lý do: ${dto.reason}`,
            createdAt: now,
          },
        });
      }
    });

    return this.findById(user, id);
  }

  async getSupervisorTicketActivity(user: AuthenticatedUser, id: string) {
    this.requireSupervisor(user);
    const ticket = await this.prisma.ticket.findFirst({
      where: { id },
      select: { id: true },
    });
    if (!ticket) throw new NotFoundException('Ticket not found');

    return this.prisma.ticketActivity.findMany({
      where: { ticketId: id },
      select: {
        id: true,
        type: true,
        visibility: true,
        content: true,
        fromStatus: true,
        toStatus: true,
        createdAt: true,
        actor: { select: { id: true, fullName: true } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async getSupervisorTicketAuditLogs(user: AuthenticatedUser, id: string) {
    this.requireSupervisor(user);
    const ticket = await this.prisma.ticket.findFirst({
      where: { id },
      select: { id: true },
    });
    if (!ticket) throw new NotFoundException('Ticket not found');

    return this.prisma.auditLog.findMany({
      where: { ticketId: id },
      include: {
        actor: { select: { id: true, fullName: true, email: true } },
        ticket: { select: { id: true, code: true, title: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  async getTicketSla(
    user: AuthenticatedUser,
    id: string,
    now = new Date(),
  ): Promise<TicketSlaSnapshot> {
    this.requireTicketRole(user);
    const ticket = await this.prisma.ticket.findFirst({
      where: { id, AND: [this.accessScope(user)] },
      select: {
        id: true,
        priority: true,
        status: true,
        createdAt: true,
        resolvedAt: true,
        closedAt: true,
        ticketSla: { include: { slaPolicy: { select: { priority: true } } } },
      },
    });
    if (!ticket) throw new NotFoundException('Ticket not found');

    return computeTicketSla(
      ticket,
      this.requireSlaSnapshot(ticket.ticketSla),
      now,
    );
  }

  async getSupervisorDashboard(
    user: AuthenticatedUser,
    now = new Date(),
  ): Promise<SupervisorDashboardSummary> {
    this.requireSupervisor(user);
    const [tickets, workloadByTechnician] = await Promise.all([
      this.prisma.ticket.findMany({
        select: {
          id: true,
          assigneeId: true,
          priority: true,
          status: true,
          createdAt: true,
          resolvedAt: true,
          closedAt: true,
          ticketSla: { include: { slaPolicy: { select: { priority: true } } } },
        },
      }),
      this.listTechnicians(user),
    ]);

    const byStatus: Record<TicketStatus, number> = {
      NEW: 0,
      TRIAGED: 0,
      ASSIGNED: 0,
      IN_PROGRESS: 0,
      WAITING_REQUESTER: 0,
      RESOLVED: 0,
      CLOSED: 0,
      REJECTED: 0,
    };

    const byPriority: Record<TicketPriority, number> = {
      P1: 0,
      P2: 0,
      P3: 0,
      P4: 0,
    };

    const sla = {
      onTrack: 0,
      atRisk: 0,
      breached: 0,
      met: 0,
      completedBreached: 0,
      excluded: 0,
      unknown: 0,
      activeUnknown: 0,
    };

    let unassignedCount = 0;
    let triageQueueCount = 0;

    for (const ticket of tickets) {
      byStatus[ticket.status]++;
      byPriority[ticket.priority]++;

      const isOpen = OPEN_TICKET_STATUSES.includes(ticket.status);
      const isCompleted =
        ticket.status === 'RESOLVED' || ticket.status === 'CLOSED';

      if (!ticket.assigneeId && isOpen) {
        unassignedCount++;
      }
      if (ticket.status === 'NEW' || ticket.status === 'TRIAGED') {
        triageQueueCount++;
      }

      if (!this.hasSlaSnapshot(ticket.ticketSla)) {
        sla.unknown++;
        if (isOpen) {
          sla.activeUnknown++;
        }
        continue;
      }

      const slaSnap = computeTicketSla(ticket, ticket.ticketSla, now);

      if (ticket.status === 'REJECTED' || slaSnap.overallStatus === 'EXCLUDED') {
        sla.excluded++;
      } else if (isCompleted) {
        // Completed (RESOLVED / CLOSED) tickets must never be counted into active
        // onTrack / atRisk / breached SLA risk counters.
        if (slaSnap.overallStatus === 'MET') sla.met++;
        else if (slaSnap.overallStatus === 'BREACHED') sla.completedBreached++;
        else sla.excluded++;
      } else if (slaSnap.overallStatus === 'BREACHED') {
        sla.breached++;
      } else if (slaSnap.overallStatus === 'AT_RISK') {
        sla.atRisk++;
      } else if (slaSnap.overallStatus === 'ON_TRACK') {
        sla.onTrack++;
      } else if (slaSnap.overallStatus === 'MET') {
        sla.met++;
      } else {
        sla.excluded++;
      }
    }

    const inProgressCount =
      byStatus.ASSIGNED + byStatus.IN_PROGRESS + byStatus.WAITING_REQUESTER;
    const resolvedCount = byStatus.RESOLVED + byStatus.CLOSED;

    return {
      totalTickets: tickets.length,
      unassignedCount,
      triageQueueCount,
      inProgressCount,
      resolvedCount,
      byStatus,
      byPriority,
      sla,
      workloadByTechnician,
    };
  }

  /**
   * Foundation for Week 5 SLA Background Worker: scans open tickets for SLA warnings (>=80%) or breaches (>100%).
   */
  async scanSlaCandidates(now = new Date()): Promise<TicketSlaSnapshot[]> {
    const openTickets = await this.prisma.ticket.findMany({
      where: { status: { in: OPEN_TICKET_STATUSES } },
      select: {
        id: true,
        priority: true,
        status: true,
        createdAt: true,
        resolvedAt: true,
        closedAt: true,
        ticketSla: { include: { slaPolicy: { select: { priority: true } } } },
      },
    });

    const alerts: TicketSlaSnapshot[] = [];
    for (const ticket of openTickets) {
      if (!this.hasSlaSnapshot(ticket.ticketSla)) continue;
      const snap = computeTicketSla(ticket, ticket.ticketSla, now);
      if (
        snap.overallStatus === 'AT_RISK' ||
        snap.overallStatus === 'BREACHED'
      ) {
        alerts.push(snap);
      }
    }
    return alerts;
  }

  calculatePriority(
    impact: TicketImpact,
    urgency: TicketUrgency,
  ): TicketPriority {
    const matrix: Record<TicketImpact, Record<TicketUrgency, TicketPriority>> =
      {
        LOW: { LOW: 'P4', MEDIUM: 'P4', HIGH: 'P3' },
        MEDIUM: { LOW: 'P4', MEDIUM: 'P3', HIGH: 'P2' },
        HIGH: { LOW: 'P3', MEDIUM: 'P2', HIGH: 'P1' },
      };
    return matrix[impact][urgency];
  }

  private buildSupervisorWhere(query: TicketQueryDto): Prisma.TicketWhereInput {
    const where: Prisma.TicketWhereInput = {};
    const scope = getSupervisorQueryScope(query);
    if (query.categoryId) where.categoryId = query.categoryId;
    if (query.status) {
      where.status = scope.statuses?.length === 0 ? { in: [] } : query.status as TicketStatus;
    } else if (scope.statuses) {
      where.status = { in: scope.statuses };
    }
    if (query.priority) where.priority = query.priority as TicketPriority;
    if (scope.unassigned) {
      where.assigneeId = null;
    } else if (query.assigneeId) {
      where.assigneeId = query.assigneeId;
    } else if (scope.anyAssigned) {
      where.assigneeId = { not: null };
    }
    if (query.search) {
      const text = {
        contains: query.supervisorView ? escapeTicketSearch(query.search) : query.search,
        mode: 'insensitive' as const,
      };
      where.OR = [
        { code: text },
        { title: text },
        { requester: { fullName: text } },
        ...(scope.searchCategory ? [{ category: { name: text } }] : []),
        ...(scope.searchDescription ? [{ description: text }] : []),
        ...(scope.searchAssignee ? [{ assignee: { fullName: text } }] : []),
      ];
    }
    return where;
  }

  private accessScope(user: AuthenticatedUser): Prisma.TicketWhereInput {
    if (user.roles.includes('SUPERVISOR')) return {};
    const scopes: Prisma.TicketWhereInput[] = [];
    if (user.roles.includes('REQUESTER')) scopes.push({ requesterId: user.id });
    if (user.roles.includes('TECHNICIAN')) scopes.push({ assigneeId: user.id });
    return scopes.length === 1 ? scopes[0] : { OR: scopes };
  }

  async getTechnicianInsight(user: AuthenticatedUser, id: string) {
    this.requireTechnician(user);
    const ticket = await this.prisma.ticket.findFirst({
      where: this.assignedTicketWhere(user, id),
      select: {
        assetId: true, categoryId: true,
        asset: { select: { deletedAt: true, status: true, condition: true, warrantyExpires: true } },
      },
    });
    if (!ticket) throw new NotFoundException('Ticket not found');

    const now = new Date();
    const common = {
      assigneeId: user.id,
      type: 'INCIDENT',
      status: { not: 'REJECTED' },
    } satisfies Prisma.TicketWhereInput;
    const select = { id: true, code: true, title: true, status: true, createdAt: true } as const;
    const orderBy = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];
    const activeAsset = ticket.asset && !ticket.asset.deletedAt ? ticket.asset : null;
    const assetScope = activeAsset && ticket.assetId ? { assetId: ticket.assetId } : null;
    const recentScope = { ...common, ...assetScope, id: { not: id }, createdAt: recentIncidentWindow(now) };
    const [recent, recentCount] = assetScope ? await Promise.all([
      this.prisma.ticket.findMany({ where: recentScope, select, orderBy, take: 5 }),
      this.prisma.ticket.count({ where: recentScope }),
    ]) : [[], 0] as const;
    const excluded = [id, ...recent.map((item) => item.id)];
    const sameAsset = assetScope ? await this.prisma.ticket.findMany({
      where: { ...common, ...assetScope, id: { notIn: excluded } },
      select, orderBy, take: 3,
    }) : [];
    const other = sameAsset.length < 3 ? await this.prisma.ticket.findMany({
      where: { ...common, categoryId: ticket.categoryId, id: { notIn: [...excluded, ...sameAsset.map((item) => item.id)] } },
      select, orderBy, take: 3 - sameAsset.length,
    }) : [];

    return {
      assetAttention: activeAsset ? {
        warranty: warrantyAttention(activeAsset.warrantyExpires, now),
        needsInspection: activeAsset.status === 'AVAILABLE' && !ASSIGNABLE_CONDITIONS.includes(activeAsset.condition),
        recentCount,
      } : null,
      recent,
      references: [
        ...sameAsset.map((item) => ({ ...item, match: 'asset' as const })),
        ...other.map((item) => ({ ...item, match: 'category' as const })),
      ],
    };
  }

  private assignedTicketWhere(user: AuthenticatedUser, id: string) {
    return { id, assigneeId: user.id };
  }

  private async assertAssignedTicket(
    ticketStore: Prisma.TransactionClient['ticket'],
    user: AuthenticatedUser,
    id: string,
  ) {
    const ticket = await ticketStore.findFirst({
      where: this.assignedTicketWhere(user, id),
      select: { id: true, status: true },
    });
    if (!ticket) throw new NotFoundException('Ticket not found');
    return ticket;
  }

  private requireTicketRole(user: AuthenticatedUser): void {
    if (
      !user.roles.some((role) =>
        ['REQUESTER', 'TECHNICIAN', 'SUPERVISOR'].includes(role),
      )
    ) {
      throw new ForbiddenException('Ticket access requires a Ticket role');
    }
  }

  private requireRequester(user: AuthenticatedUser): void {
    if (!user.roles.includes('REQUESTER')) {
      throw new ForbiddenException('Requester scope requires REQUESTER role');
    }
  }

  private requireSupervisor(user: AuthenticatedUser): void {
    if (!user.roles.includes('SUPERVISOR')) {
      throw new ForbiddenException('Action requires SUPERVISOR role');
    }
  }

  private requireTechnician(user: AuthenticatedUser): void {
    if (!user.roles.includes('TECHNICIAN')) {
      throw new ForbiddenException('Technician scope requires TECHNICIAN role');
    }
  }

  private hasSlaSnapshot(sla: TicketSla | null): sla is TicketSla & PersistedSlaTarget {
    return (
      sla !== null &&
      sla.responseTargetMinutes != null &&
      sla.responseTargetMinutes > 0 &&
      sla.resolutionTargetMinutes != null &&
      sla.resolutionTargetMinutes > 0 &&
      sla.responseDueAt instanceof Date &&
      !Number.isNaN(sla.responseDueAt.getTime()) &&
      sla.resolutionDueAt instanceof Date &&
      !Number.isNaN(sla.resolutionDueAt.getTime())
    );
  }

  private requireSlaSnapshot(sla: TicketSla | null): PersistedSlaTarget {
    if (!this.hasSlaSnapshot(sla)) {
      throw new ServiceUnavailableException('SLA snapshot unavailable for legacy ticket');
    }
    return sla;
  }
}
