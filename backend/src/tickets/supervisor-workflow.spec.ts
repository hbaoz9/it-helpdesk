import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CategoriesService } from '../categories/categories.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TicketActionDto } from './dto/ticket-action.dto.js';
import { TicketQueryDto } from './dto/ticket-query.dto.js';
import {
  AssignTicketDto,
  OverridePriorityDto,
  TriageTicketDto,
} from './dto/supervisor-ticket.dto.js';
import { computeTicketSla } from './ticket-sla.js';
import { TicketsService } from './tickets.service.js';

const supervisor = {
  id: 'sup-id',
  email: 'supervisor@helpdesk.local',
  fullName: 'Supervisor',
  roles: ['SUPERVISOR' as const],
};

const requester = {
  id: 'req-id',
  email: 'requester@helpdesk.local',
  fullName: 'Requester',
  roles: ['REQUESTER' as const],
};

const technician = {
  id: 'tech-1',
  email: 'tech1@helpdesk.local',
  fullName: 'Tech One',
  roles: ['TECHNICIAN' as const],
};

const adminOnly = {
  id: 'admin-id',
  email: 'admin@helpdesk.local',
  fullName: 'Admin',
  roles: ['ADMIN' as const],
};

function serviceWith(prisma: Record<string, unknown>): TicketsService {
  return new TicketsService(
    prisma as unknown as PrismaService,
    {} as CategoriesService,
  );
}

describe('Supervisor Ticket Workflow, Dashboard & SLA Foundation', () => {
  describe('Supervisor DTO validation', () => {
    it('validates TriageTicketDto, AssignTicketDto, and OverridePriorityDto', () => {
      const triage = TriageTicketDto.validate({
        version: 1,
        impact: 'HIGH',
        urgency: 'MEDIUM',
        reason: '  Xác nhận ảnh hưởng phòng kế toán  ',
      });
      expect(triage).toMatchObject({
        version: 1,
        impact: 'HIGH',
        urgency: 'MEDIUM',
        reason: 'Xác nhận ảnh hưởng phòng kế toán',
      });

      const assign = AssignTicketDto.validate({
        version: 2,
        assigneeId: ' 10000000-0000-4000-8000-000000000001 ',
        reason: ' Giao kỹ thuật mạng ',
      });
      expect(assign).toMatchObject({
        version: 2,
        assigneeId: '10000000-0000-4000-8000-000000000001',
        reason: 'Giao kỹ thuật mạng',
      });

      const override = OverridePriorityDto.validate({
        version: 3,
        priority: 'P1',
        reason: '  Sự cố ảnh hưởng kỳ chốt sổ kế toán  ',
      });
      expect(override).toMatchObject({
        version: 3,
        priority: 'P1',
        reason: 'Sự cố ảnh hưởng kỳ chốt sổ kế toán',
      });

      expect(() =>
        AssignTicketDto.validate({ version: 1, assigneeId: 'not-a-uuid' }),
      ).toThrow(BadRequestException);
      expect(() =>
        OverridePriorityDto.validate({
          version: 1,
          priority: 'P1',
          reason: 'ab',
        }),
      ).toThrow(BadRequestException);
    });
  });

  describe('RBAC enforcement for Supervisor endpoints', () => {
    it('denies non-SUPERVISOR accounts (including ADMIN-only) from Supervisor actions', async () => {
      const service = serviceWith({});
      const triageDto = TriageTicketDto.validate({ version: 1 });
      const assignDto = AssignTicketDto.validate({
        version: 1,
        assigneeId: '10000000-0000-4000-8000-000000000001',
      });
      const rejectDto = TicketActionDto.validate(
        { version: 1, reason: 'Trùng yêu cầu' },
        true,
      );
      const overrideDto = OverridePriorityDto.validate({
        version: 1,
        priority: 'P2',
        reason: 'Cần xử lý gấp',
      });

      for (const actor of [requester, technician, adminOnly]) {
        await expect(
          service.triageTicket(actor, 'ticket-1', triageDto),
        ).rejects.toThrow(ForbiddenException);
        await expect(
          service.assignTicket(actor, 'ticket-1', assignDto),
        ).rejects.toThrow(ForbiddenException);
        await expect(
          service.rejectTicket(actor, 'ticket-1', rejectDto),
        ).rejects.toThrow(ForbiddenException);
        await expect(
          service.overridePriority(actor, 'ticket-1', overrideDto),
        ).rejects.toThrow(ForbiddenException);
        await expect(service.getSupervisorDashboard(actor)).rejects.toThrow(
          ForbiddenException,
        );
        await expect(service.listTechnicians(actor)).rejects.toThrow(
          ForbiddenException,
        );
        await expect(
          service.countSupervisor(actor, TicketQueryDto.validate({ scope: 'supervisor' })),
        ).rejects.toThrow(ForbiddenException);
        await expect(
          service.getSupervisorTicketAuditLogs(actor, 'ticket-1'),
        ).rejects.toThrow(ForbiddenException);
        await expect(
          service.findAll(actor, TicketQueryDto.validate({ scope: 'supervisor' })),
        ).rejects.toThrow(ForbiddenException);
      }
    });
  });

  describe('Triage (NEW -> TRIAGED) & Priority Matrix', () => {
    it('triages a NEW ticket, calculates 3x3 priority, and records audit history and notification', async () => {
      const now = new Date('2026-11-20T09:00:00.000Z');
      const tx = {
        ticket: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'ticket-1',
            code: 'INC-2026-0001',
            title: 'Lỗi mạng tầng 3',
            status: 'NEW',
            requesterId: requester.id,
            categoryId: '10000000-0000-4000-8000-000000000001',
            impact: 'MEDIUM',
            urgency: 'LOW',
            priority: 'P4',
          }),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        ticketSla: { updateMany: vi.fn() },
        ticketActivity: { create: vi.fn() },
        auditLog: { create: vi.fn() },
        notification: { create: vi.fn() },
      };
      const service = serviceWith({
        $transaction: vi.fn((cb) => cb(tx)),
        ticket: {
          findFirst: vi
            .fn()
            .mockResolvedValue({ id: 'ticket-1', status: 'TRIAGED', priority: 'P2' }),
        },
      });

      const result = await service.triageTicket(
        supervisor,
        'ticket-1',
        TriageTicketDto.validate({
          version: 1,
          impact: 'HIGH',
          urgency: 'MEDIUM',
          reason: 'Ảnh hưởng cả tầng 3',
        }),
        now,
      );

      expect(result).toEqual({
        id: 'ticket-1',
        status: 'TRIAGED',
        priority: 'P2',
      });
      expect(tx.ticket.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'ticket-1', status: 'NEW', version: 1 },
          data: expect.objectContaining({
            status: 'TRIAGED',
            impact: 'HIGH',
            urgency: 'MEDIUM',
            priority: 'P2',
          }),
        }),
      );
      expect(tx.ticketActivity.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            actorId: supervisor.id,
            fromStatus: 'NEW',
            toStatus: 'TRIAGED',
          }),
        }),
      );
      expect(tx.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            actorId: supervisor.id,
            action: 'TICKET_TRIAGED',
            entityType: 'TICKET',
            entityId: 'ticket-1',
            ticketId: 'ticket-1',
            reason: 'Ảnh hưởng cả tầng 3',
          }),
        }),
      );
      expect(tx.notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: requester.id,
            ticketId: 'ticket-1',
            eventKey: 'ticket_triaged:ticket-1:v2',
          }),
        }),
      );
      expect(tx.ticketSla.updateMany).not.toHaveBeenCalled();
    });

    it('requires a reason if priority is manually overridden during triage (BR-02)', async () => {
      const tx = {
        ticket: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'ticket-1',
            status: 'NEW',
            categoryId: '10000000-0000-4000-8000-000000000001',
            impact: 'LOW',
            urgency: 'LOW',
            priority: 'P4',
          }),
          updateMany: vi.fn(),
        },
        ticketActivity: { create: vi.fn() },
      };
      const service = serviceWith({ $transaction: vi.fn((cb) => cb(tx)) });

      await expect(
        service.triageTicket(
          supervisor,
          'ticket-1',
          TriageTicketDto.validate({
            version: 1,
            priority: 'P1',
          }),
        ),
      ).rejects.toThrow(BadRequestException);
      expect(tx.ticket.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('Assign & Reassign Technician (BR-01 & Audit)', () => {
    const techId1 = '10000000-0000-4000-8000-000000000011';
    const techId2 = '10000000-0000-4000-8000-000000000022';

    it('enforces BR-01 by rejecting assignment of an untriaged NEW ticket', async () => {
      const tx = {
        ticket: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'ticket-1',
            status: 'NEW',
            requesterId: requester.id,
            assigneeId: null,
            assignee: null,
          }),
          updateMany: vi.fn(),
        },
      };
      const service = serviceWith({ $transaction: vi.fn((cb) => cb(tx)) });

      await expect(
        service.assignTicket(
          supervisor,
          'ticket-1',
          AssignTicketDto.validate({ version: 1, assigneeId: techId1 }),
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('prevents assigning a Technician to their own requested ticket', async () => {
      const tx = {
        ticket: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'ticket-1',
            status: 'TRIAGED',
            requesterId: techId1,
            assigneeId: null,
            assignee: null,
          }),
          updateMany: vi.fn(),
        },
      };
      const service = serviceWith({ $transaction: vi.fn((cb) => cb(tx)) });

      await expect(
        service.assignTicket(
          supervisor,
          'ticket-1',
          AssignTicketDto.validate({ version: 2, assigneeId: techId1 }),
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('assigns a TRIAGED ticket to ASSIGNED, writes AuditLog + Notifications, and logs reassignment history', async () => {
      const tx = {
        ticket: {
          findFirst: vi
            .fn()
            .mockResolvedValueOnce({
              id: 'ticket-1',
              code: 'INC-2026-0001',
              title: 'Mất kết nối VPN',
              priority: 'P2',
              status: 'TRIAGED',
              requesterId: requester.id,
              assigneeId: null,
              assignee: null,
            })
            .mockResolvedValueOnce({
              id: 'ticket-1',
              code: 'INC-2026-0001',
              title: 'Mất kết nối VPN',
              priority: 'P2',
              status: 'ASSIGNED',
              requesterId: requester.id,
              assigneeId: techId1,
              assignee: { id: techId1, fullName: 'Tech One' },
            })
            .mockResolvedValueOnce({
              id: 'ticket-1',
              code: 'INC-2026-0001',
              title: 'Mất kết nối VPN',
              priority: 'P2',
              status: 'ASSIGNED',
              requesterId: requester.id,
              assigneeId: techId2,
              assignee: { id: techId2, fullName: 'Tech Two' },
            }),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        user: {
          findFirst: vi
            .fn()
            .mockResolvedValueOnce({ id: techId1, fullName: 'Tech One' })
            .mockResolvedValueOnce({ id: techId2, fullName: 'Tech Two' }),
        },
        ticketActivity: { create: vi.fn() },
        auditLog: { create: vi.fn() },
        notification: { create: vi.fn() },
      };
      const service = serviceWith({
        $transaction: vi.fn((cb) => cb(tx)),
        ticket: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'ticket-1',
            status: 'ASSIGNED',
          }),
        },
      });

      await service.assignTicket(
        supervisor,
        'ticket-1',
        AssignTicketDto.validate({ version: 2, assigneeId: techId1 }),
      );
      expect(tx.ticketActivity.create).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            fromStatus: 'TRIAGED',
            toStatus: 'ASSIGNED',
            content: 'Phân công kỹ thuật viên: Tech One',
          }),
        }),
      );
      expect(tx.auditLog.create).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            actorId: supervisor.id,
            action: 'TICKET_ASSIGNED',
            entityType: 'TICKET',
            ticketId: 'ticket-1',
          }),
        }),
      );
      // Notifies assigned technician + requester
      expect(tx.notification.create).toHaveBeenCalledTimes(2);
      expect(tx.notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: techId1,
            ticketId: 'ticket-1',
            title: 'Bạn được phân công Ticket INC-2026-0001',
          }),
        }),
      );
      expect(tx.notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: requester.id,
            ticketId: 'ticket-1',
          }),
        }),
      );

      tx.notification.create.mockClear();

      await service.assignTicket(
        supervisor,
        'ticket-1',
        AssignTicketDto.validate({
          version: 3,
          assigneeId: techId2,
          reason: 'Điều chuyển ca trực',
        }),
      );
      expect(tx.ticketActivity.create).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            fromStatus: 'ASSIGNED',
            toStatus: 'ASSIGNED',
            content:
              'Phân công lại kỹ thuật viên: Tech One → Tech Two · Lý do: Điều chuyển ca trực',
          }),
        }),
      );
      expect(tx.auditLog.create).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            actorId: supervisor.id,
            action: 'TICKET_REASSIGNED',
            reason: 'Điều chuyển ca trực',
          }),
        }),
      );
      // Notifies new technician, previous technician, and requester
      expect(tx.notification.create).toHaveBeenCalledTimes(3);
      expect(tx.notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ userId: techId2 }),
        }),
      );
      expect(tx.notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ userId: techId1 }),
        }),
      );

      // Reassigning to the same technician is rejected
      await expect(
        service.assignTicket(
          supervisor,
          'ticket-1',
          AssignTicketDto.validate({ version: 4, assigneeId: techId2 }),
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('Reject & Override Priority', () => {
    it('rejects a NEW or TRIAGED ticket with a mandatory reason, records AuditLog + Notification, and blocks rejecting IN_PROGRESS tickets', async () => {
      const tx = {
        ticket: {
          findFirst: vi
            .fn()
            .mockResolvedValueOnce({
              id: 'ticket-1',
              code: 'INC-2026-0002',
              title: 'Yêu cầu trùng',
              status: 'NEW',
              requesterId: requester.id,
            })
            .mockResolvedValueOnce({
              id: 'ticket-1',
              code: 'INC-2026-0002',
              title: 'Yêu cầu trùng',
              status: 'IN_PROGRESS',
              requesterId: requester.id,
            }),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        ticketActivity: { create: vi.fn() },
        auditLog: { create: vi.fn() },
        notification: { create: vi.fn() },
      };
      const service = serviceWith({
        $transaction: vi.fn((cb) => cb(tx)),
        ticket: {
          findFirst: vi
            .fn()
            .mockResolvedValue({ id: 'ticket-1', status: 'REJECTED' }),
        },
      });

      await expect(
        service.rejectTicket(
          supervisor,
          'ticket-1',
          TicketActionDto.validate(
            { version: 1, reason: 'Yêu cầu trùng với INC-2026-0001' },
            true,
          ),
        ),
      ).resolves.toEqual({ id: 'ticket-1', status: 'REJECTED' });
      expect(tx.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: 'TICKET_REJECTED',
            reason: 'Yêu cầu trùng với INC-2026-0001',
          }),
        }),
      );
      expect(tx.notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: requester.id,
            ticketId: 'ticket-1',
          }),
        }),
      );

      await expect(
        service.rejectTicket(
          supervisor,
          'ticket-1',
          TicketActionDto.validate(
            { version: 2, reason: 'Không hợp lệ' },
            true,
          ),
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('overrides priority with mandatory reason, logs AuditLog + Notifications, and blocks no-op override', async () => {
      const tx = {
        ticket: {
          findFirst: vi
            .fn()
            .mockResolvedValueOnce({
              id: 'ticket-1',
              code: 'INC-2026-0003',
              title: 'Lỗi cổng thanh toán',
              status: 'ASSIGNED',
              priority: 'P3',
              requesterId: requester.id,
              assigneeId: technician.id,
            })
            .mockResolvedValueOnce({
              id: 'ticket-1',
              code: 'INC-2026-0003',
              title: 'Lỗi cổng thanh toán',
              status: 'ASSIGNED',
              priority: 'P1',
              requesterId: requester.id,
              assigneeId: technician.id,
            }),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        ticketSla: { updateMany: vi.fn() },
        ticketActivity: { create: vi.fn() },
        auditLog: { create: vi.fn() },
        notification: { create: vi.fn() },
      };
      const service = serviceWith({
        $transaction: vi.fn((cb) => cb(tx)),
        ticket: {
          findFirst: vi
            .fn()
            .mockResolvedValue({ id: 'ticket-1', priority: 'P1' }),
        },
      });

      await expect(
        service.overridePriority(
          supervisor,
          'ticket-1',
          OverridePriorityDto.validate({
            version: 3,
            priority: 'P1',
            reason: 'Ảnh hưởng hệ thống thanh toán',
          }),
        ),
      ).resolves.toEqual({ id: 'ticket-1', priority: 'P1' });

      expect(tx.ticketActivity.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            content:
              'Điều chỉnh mức ưu tiên: P3 → P1 · Lý do: Ảnh hưởng hệ thống thanh toán',
          }),
        }),
      );
      expect(tx.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            actorId: supervisor.id,
            action: 'TICKET_PRIORITY_OVERRIDDEN',
            entityType: 'TICKET',
            ticketId: 'ticket-1',
            reason: 'Ảnh hưởng hệ thống thanh toán',
          }),
        }),
      );
      expect(tx.notification.create).toHaveBeenCalledTimes(2);
      expect(tx.notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: technician.id,
            ticketId: 'ticket-1',
          }),
        }),
      );
      expect(tx.notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: requester.id,
            ticketId: 'ticket-1',
          }),
        }),
      );
      expect(tx.ticketSla.updateMany).not.toHaveBeenCalled();

      await expect(
        service.overridePriority(
          supervisor,
          'ticket-1',
          OverridePriorityDto.validate({
            version: 4,
            priority: 'P1',
            reason: 'Giữ nguyên ưu tiên',
          }),
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('SLA Calculation & Dashboard V1 Aggregation', () => {
    it('uses the persisted policy snapshot even after the active policy changes', async () => {
      const ticketStore = {
        findFirst: vi.fn().mockResolvedValue({
          id: 'ticket-1', priority: 'P1', status: 'IN_PROGRESS',
          createdAt: new Date('2026-11-20T08:00:00.000Z'),
          resolvedAt: null, closedAt: null,
          ticketSla: {
            policyRevision: 2, responseTargetMinutes: 30, resolutionTargetMinutes: 240,
            responseDueAt: new Date('2026-11-20T08:30:00.000Z'),
            resolutionDueAt: new Date('2026-11-20T12:00:00.000Z'),
            firstResponseAt: new Date('2026-11-20T08:20:00.000Z'),
          },
        }),
      };
      const service = serviceWith({ ticket: ticketStore });
      const snapshot = await service.getTicketSla(requester, 'ticket-1', new Date('2026-11-20T09:00:00.000Z'));

      expect(snapshot.responseStatus).toBe('MET');
      expect(snapshot.policyRevision).toBe(2);
      expect(snapshot.responseDueAt).toBe('2026-11-20T08:30:00.000Z');
      expect(ticketStore.findFirst).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'ticket-1', AND: [{ requesterId: requester.id }] },
        select: expect.objectContaining({ ticketSla: expect.objectContaining({
          include: { slaPolicy: { select: { priority: true } } },
        }) }),
      }));
      await expect(service.getTicketSla(adminOnly, 'ticket-1')).rejects.toThrow(ForbiddenException);
      expect(ticketStore.findFirst).toHaveBeenCalledTimes(1);
    });

    it('fails explicitly when a legacy Ticket has no reviewed SLA snapshot', async () => {
      const service = serviceWith({
        ticket: { findFirst: vi.fn().mockResolvedValue({
          id: 'ticket-1', priority: 'P1', status: 'NEW',
          createdAt: new Date('2026-11-20T08:00:00.000Z'),
          resolvedAt: null, closedAt: null, ticketSla: null,
        }) },
      });
      await expect(service.getTicketSla(requester, 'ticket-1')).rejects.toThrow(ServiceUnavailableException);
    });

    it('evaluates ON_TRACK, AT_RISK (80%), BREACHED (100%), and MET SLA states accurately', () => {
      const createdAt = new Date('2026-11-20T08:00:00.000Z');
      const snapshot = {
        policyRevision: 1, responseTargetMinutes: 15, resolutionTargetMinutes: 240,
        responseDueAt: new Date('2026-11-20T08:15:00.000Z'),
        resolutionDueAt: new Date('2026-11-20T12:00:00.000Z'),
        firstResponseAt: null as Date | null,
      };
      const ticket = {
        id: 't-p1',
        priority: 'P1' as const,
        status: 'ASSIGNED' as const,
        createdAt,
        resolvedAt: null,
        closedAt: null,
      };

      expect(
        computeTicketSla(ticket, snapshot, new Date('2026-11-20T08:10:00.000Z'))
          .responseStatus,
      ).toBe('ON_TRACK');
      expect(
        computeTicketSla(ticket, snapshot, new Date('2026-11-20T08:12:00.000Z'))
          .responseStatus,
      ).toBe('AT_RISK');
      expect(
        computeTicketSla(ticket, snapshot, new Date('2026-11-20T08:16:00.000Z'))
          .responseStatus,
      ).toBe('BREACHED');
      expect(
        computeTicketSla(
          ticket,
          { ...snapshot, firstResponseAt: new Date('2026-11-20T08:05:00.000Z') },
          new Date('2026-11-20T09:00:00.000Z'),
        ).responseStatus,
      ).toBe('MET');

      const resolved = {
        ...ticket,
        status: 'RESOLVED' as const,
        resolvedAt: new Date('2026-11-20T09:00:00.000Z'),
      };
      expect(computeTicketSla(resolved, snapshot, new Date('2026-11-21T08:00:00.000Z')).resolutionStatus).toBe('MET');
      expect(computeTicketSla(ticket, { ...snapshot, responseTargetMinutes: 30, responseDueAt: new Date('2026-11-20T08:30:00.000Z') }, new Date('2026-11-20T08:16:00.000Z')).responseStatus).toBe('ON_TRACK');
      expect(computeTicketSla({ ...resolved, status: 'ASSIGNED', resolvedAt: null }, snapshot, new Date('2026-11-20T12:01:00.000Z')).resolutionStatus).toBe('BREACHED');
    });

    it('keeps the P4 snapshot deadline after triage or override changes current Priority to P1', () => {
      const createdAt = new Date('2026-11-20T08:00:00.000Z');
      const target = {
        slaPolicy: { priority: 'P4' as const }, policyRevision: 3,
        responseTargetMinutes: 480, resolutionTargetMinutes: 4320,
        responseDueAt: new Date('2026-11-20T16:00:00.000Z'),
        resolutionDueAt: new Date('2026-11-23T08:00:00.000Z'),
        firstResponseAt: null,
      };
      const ticket = {
        id: 'ticket-1', priority: 'P1' as const, status: 'TRIAGED' as const,
        createdAt, resolvedAt: null, closedAt: null,
      };
      expect(computeTicketSla(ticket, target, new Date('2026-11-20T09:00:00.000Z')))
        .toMatchObject({
          priority: 'P1', policyPriority: 'P4', policyRevision: 3,
          deadlineBasis: 'AT_TICKET_CREATION', responseTargetMinutes: 480,
          responseDueAt: '2026-11-20T16:00:00.000Z',
          resolutionDueAt: '2026-11-23T08:00:00.000Z',
        });
      expect(computeTicketSla({ ...ticket, status: 'ASSIGNED' }, target, new Date('2026-11-20T09:00:00.000Z')).responseDueAt)
        .toBe('2026-11-20T16:00:00.000Z');
    });

    it('excludes REJECTED tickets from SLA achievement, regardless of elapsed time', () => {
      const createdAt = new Date('2026-11-20T08:00:00.000Z');
      const ticket = {
        id: 'rejected', priority: 'P4' as const, status: 'REJECTED' as const,
        createdAt, resolvedAt: null, closedAt: null,
      };
      const target = {
        policyRevision: 1, responseTargetMinutes: 480, resolutionTargetMinutes: 4320,
        responseDueAt: new Date('2026-11-20T16:00:00.000Z'),
        resolutionDueAt: new Date('2026-11-23T08:00:00.000Z'),
        firstResponseAt: null,
      };
      for (const now of [new Date('2026-11-20T08:05:00.000Z'), new Date('2026-11-24T08:00:00.000Z')]) {
        expect(computeTicketSla(ticket, target, now)).toMatchObject({
          responseStatus: 'EXCLUDED', resolutionStatus: 'EXCLUDED', overallStatus: 'EXCLUDED',
        });
      }
    });

    it('aggregates real ticket counts, SLA status, and technician workload for Dashboard V1', async () => {
      const createdAt = new Date('2026-11-20T08:00:00.000Z');
      const now = new Date('2026-11-20T08:20:00.000Z');
      const service = serviceWith({
        ticket: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 't1',
              requesterId: requester.id,
              assigneeId: null,
              priority: 'P1',
              status: 'NEW',
              createdAt,
              resolvedAt: null,
              closedAt: null,
              ticketSla: {
                policyRevision: 1, responseTargetMinutes: 15, resolutionTargetMinutes: 240,
                responseDueAt: new Date('2026-11-20T08:15:00.000Z'),
                resolutionDueAt: new Date('2026-11-20T12:00:00.000Z'),
                firstResponseAt: null,
              },
            },
            {
              id: 't2',
              requesterId: requester.id,
              assigneeId: technician.id,
              priority: 'P3',
              status: 'IN_PROGRESS',
              createdAt,
              resolvedAt: null,
              closedAt: null,
              ticketSla: {
                policyRevision: 1, responseTargetMinutes: 240, resolutionTargetMinutes: 1440,
                responseDueAt: new Date('2026-11-20T12:00:00.000Z'),
                resolutionDueAt: new Date('2026-11-21T08:00:00.000Z'),
                firstResponseAt: new Date('2026-11-20T08:10:00.000Z'),
              },
            },
            {
              id: 'legacy', assigneeId: null, priority: 'P4', status: 'CLOSED',
              createdAt, resolvedAt: null, closedAt: now, ticketSla: null,
            },
            {
              id: 'rejected', assigneeId: null, priority: 'P4', status: 'REJECTED',
              createdAt, resolvedAt: null, closedAt: null,
              ticketSla: {
                policyRevision: 1, responseTargetMinutes: 480, resolutionTargetMinutes: 4320,
                responseDueAt: new Date('2026-11-20T16:00:00.000Z'),
                resolutionDueAt: new Date('2026-11-23T08:00:00.000Z'),
                firstResponseAt: null,
              },
            },
          ]),
        },
        user: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: technician.id,
              fullName: technician.fullName,
              email: technician.email,
              assignedTickets: [{ status: 'IN_PROGRESS' }],
            },
          ]),
        },
      });

      const dashboard = await service.getSupervisorDashboard(supervisor, now);
      expect(dashboard.totalTickets).toBe(4);
      expect(dashboard.unassignedCount).toBe(1);
      expect(dashboard.triageQueueCount).toBe(1);
      expect(dashboard.byStatus.NEW).toBe(1);
      expect(dashboard.byStatus.IN_PROGRESS).toBe(1);
      expect(dashboard.byPriority.P1).toBe(1);
      expect(dashboard.byPriority.P3).toBe(1);
      expect(dashboard.sla.breached).toBe(1);
      expect(dashboard.sla.onTrack).toBe(1);
      expect(dashboard.sla.unknown).toBe(1);
      expect(dashboard.sla.excluded).toBe(1);
      expect(dashboard.sla.met).toBe(0);
      expect(dashboard.sla.completedBreached).toBe(0);
      expect(dashboard.sla.activeUnknown).toBe(0);
      expect(dashboard.inProgressCount).toBe(1);
      expect(dashboard.resolvedCount).toBe(1);
      expect(dashboard.workloadByTechnician).toEqual([
        expect.objectContaining({
          id: technician.id,
          activeAssignedCount: 1,
          inProgressCount: 1,
        }),
      ]);
    });

    it('never miscounts RESOLVED or CLOSED tickets as active onTrack, atRisk, or breached SLA', async () => {
      const createdAt = new Date('2026-11-20T08:00:00.000Z');
      const now = new Date('2026-11-22T08:00:00.000Z');
      const target = {
        policyRevision: 1,
        responseTargetMinutes: 30,
        resolutionTargetMinutes: 240,
        responseDueAt: new Date('2026-11-20T08:30:00.000Z'),
        resolutionDueAt: new Date('2026-11-20T12:00:00.000Z'),
        firstResponseAt: null as Date | null,
      };

      // Resolved early without explicit firstResponseAt -> MET (not ON_TRACK / AT_RISK / BREACHED)
      const resolvedEarly = {
        id: 'resolved-early',
        priority: 'P2' as const,
        status: 'RESOLVED' as const,
        createdAt,
        resolvedAt: new Date('2026-11-20T08:20:00.000Z'),
        closedAt: null,
      };
      expect(computeTicketSla(resolvedEarly, target, now)).toMatchObject({
        responseStatus: 'MET',
        resolutionStatus: 'MET',
        overallStatus: 'MET',
      });

      // Closed legacy ticket with closedAt only (no resolvedAt) -> uses closedAt, never ticks live
      const closedWithClosedAt = {
        id: 'closed-legacy',
        priority: 'P2' as const,
        status: 'CLOSED' as const,
        createdAt,
        resolvedAt: null,
        closedAt: new Date('2026-11-20T08:25:00.000Z'),
      };
      expect(computeTicketSla(closedWithClosedAt, target, now).overallStatus).toBe('MET');

      // Closed corrupt ticket with no timestamps -> EXCLUDED, never active AT_RISK/BREACHED
      const closedNoTimestamp = {
        id: 'closed-corrupt',
        priority: 'P2' as const,
        status: 'CLOSED' as const,
        createdAt,
        resolvedAt: null,
        closedAt: null,
      };
      expect(computeTicketSla(closedNoTimestamp, target, now).overallStatus).toBe('EXCLUDED');

      // Dashboard aggregation must separate active open breaches from historical completed breaches
      const service = serviceWith({
        ticket: {
          findMany: vi.fn().mockResolvedValue([
            // Active open AT_RISK ticket
            {
              id: 'open-at-risk',
              assigneeId: technician.id,
              priority: 'P2',
              status: 'IN_PROGRESS',
              createdAt: new Date('2026-11-22T07:35:00.000Z'),
              resolvedAt: null,
              closedAt: null,
              ticketSla: {
                policyRevision: 1,
                responseTargetMinutes: 30,
                resolutionTargetMinutes: 240,
                responseDueAt: new Date('2026-11-22T08:05:00.000Z'),
                resolutionDueAt: new Date('2026-11-22T11:35:00.000Z'),
                firstResponseAt: null,
              },
            },
            // Resolved ON TIME (even without firstResponseAt) -> sla.met
            { ...resolvedEarly, assigneeId: technician.id, ticketSla: target },
            // Closed AFTER resolutionDueAt -> historical completedBreached, NOT active sla.breached
            {
              id: 'closed-late',
              assigneeId: technician.id,
              priority: 'P2',
              status: 'CLOSED',
              createdAt,
              resolvedAt: new Date('2026-11-20T15:00:00.000Z'),
              closedAt: new Date('2026-11-21T09:00:00.000Z'),
              ticketSla: {
                ...target,
                firstResponseAt: new Date('2026-11-20T08:10:00.000Z'),
              },
            },
            // Open ticket with invalid (0-minute) SLA snapshot -> unknown + activeUnknown
            {
              id: 'invalid-sla',
              assigneeId: null,
              priority: 'P3',
              status: 'NEW',
              createdAt: now,
              resolvedAt: null,
              closedAt: null,
              ticketSla: {
                policyRevision: 1,
                responseTargetMinutes: 0,
                resolutionTargetMinutes: 0,
                responseDueAt: now,
                resolutionDueAt: now,
                firstResponseAt: null,
              },
            },
          ]),
        },
        user: {
          findMany: vi.fn().mockResolvedValue([]),
        },
      });

      const dashboard = await service.getSupervisorDashboard(supervisor, now);
      expect(dashboard.totalTickets).toBe(4);
      expect(dashboard.triageQueueCount).toBe(1);
      expect(dashboard.inProgressCount).toBe(1);
      expect(dashboard.resolvedCount).toBe(2);
      expect(dashboard.sla).toEqual({
        onTrack: 0,
        atRisk: 1,
        breached: 0,
        met: 1,
        completedBreached: 1,
        excluded: 0,
        unknown: 1,
        activeUnknown: 1,
      });
      const slaSum =
        dashboard.sla.onTrack +
        dashboard.sla.atRisk +
        dashboard.sla.breached +
        dashboard.sla.met +
        dashboard.sla.completedBreached +
        dashboard.sla.excluded +
        dashboard.sla.unknown;
      expect(slaSum).toBe(dashboard.totalTickets);
    });
  });

  describe('Supervisor Scope Filtering, Count & Audit Logs', () => {
    const techId1 = '10000000-0000-4000-8000-000000000011';

    it('validates supervisor query parameters (assigneeId, statusGroup, slaStatus)', () => {
      const dto = TicketQueryDto.validate({
        scope: 'supervisor',
        statusGroup: 'IN_PROGRESS',
        assigneeId: techId1,
        priority: 'P1',
        slaStatus: 'COMPLETED_BREACHED',
      });
      expect(dto).toMatchObject({
        scope: 'supervisor',
        statusGroup: 'IN_PROGRESS',
        assigneeId: techId1,
        priority: 'P1',
        slaStatus: 'COMPLETED_BREACHED',
      });
      expect(
        TicketQueryDto.validate({ scope: 'supervisor', assigneeId: 'UNASSIGNED' })
          .assigneeId,
      ).toBe('UNASSIGNED');
      expect(() =>
        TicketQueryDto.validate({ scope: 'assigned', assigneeId: techId1 }),
      ).toThrow(BadRequestException);
      expect(() =>
        TicketQueryDto.validate({ scope: 'assigned', statusGroup: 'QUEUE' }),
      ).toThrow(BadRequestException);
      expect(() =>
        TicketQueryDto.validate({ scope: 'assigned', slaStatus: 'COMPLETED_BREACHED' }),
      ).toThrow(BadRequestException);
    });

    it.each([
      { supervisorView: 'OTHER', scope: 'supervisor' },
      { supervisorView: 'QUEUE', scope: 'assigned' },
      { supervisorView: 'QUEUE', scope: 'supervisor', status: 'CLOSED' },
      { supervisorView: 'QUEUE', scope: 'supervisor', statusGroup: 'RESOLVED' },
      { supervisorView: 'ASSIGNMENT_ASSIGNED', scope: 'supervisor', assigneeId: 'UNASSIGNED' },
      { supervisorView: 'ASSIGNMENT_UNASSIGNED', scope: 'supervisor', assigneeId: techId1 },
      { supervisorView: 'ASSIGNMENT_ASSIGNED', scope: 'supervisor', status: 'NEW', statusGroup: 'RESOLVED' },
    ])('rejects incompatible Supervisor queries: %o', (query) => {
      expect(() => TicketQueryDto.validate(query)).toThrow(BadRequestException);
    });

    it('allows compatible filters and preserves precedence without a Supervisor view', () => {
      expect(TicketQueryDto.validate({
        scope: 'supervisor', supervisorView: 'QUEUE', status: 'NEW', statusGroup: 'OPEN',
      })).toMatchObject({ supervisorView: 'QUEUE', status: 'NEW', statusGroup: 'OPEN' });
      expect(() => TicketQueryDto.validate({
        scope: 'supervisor', status: 'NEW', statusGroup: 'RESOLVED',
      })).not.toThrow();
    });

    it('filters supervisor tickets by assigneeId, status, priority, and attaches computed SLA', async () => {
      const now = new Date();
      const findMany = vi.fn().mockResolvedValue([
        {
          id: 't-sup-1',
          code: 'INC-2026-0100',
          title: 'Lỗi máy in',
          description: 'Không in được',
          priority: 'P1',
          status: 'ASSIGNED',
          createdAt: new Date(now.getTime() - 5 * 60_000),
          resolvedAt: null,
          closedAt: null,
          category: { id: 'cat-1', name: 'Hardware' },
          requester: { id: requester.id, fullName: requester.fullName },
          assignee: { id: techId1, fullName: 'Tech One' },
          ticketSla: {
            policyRevision: 1,
            responseTargetMinutes: 30,
            resolutionTargetMinutes: 240,
            responseDueAt: new Date(now.getTime() + 25 * 60_000),
            resolutionDueAt: new Date(now.getTime() + 235 * 60_000),
            firstResponseAt: null,
            slaPolicy: { priority: 'P1' },
          },
        },
      ]);
      const count = vi.fn().mockResolvedValue(1);
      const service = serviceWith({
        ticket: { findMany, count },
      });

      const query = TicketQueryDto.validate({
        scope: 'supervisor',
        status: 'ASSIGNED',
        priority: 'P1',
        assigneeId: techId1,
      });
      const rows = await service.findAll(supervisor, query);
      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: 'ASSIGNED', priority: 'P1', assigneeId: techId1 },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
      );
      expect(rows[0]).toMatchObject({
        id: 't-sup-1',
        sla: { overallStatus: 'ON_TRACK' },
      });
      expect(rows[0]).not.toHaveProperty('ticketSla');

      await expect(service.countSupervisor(supervisor, query)).resolves.toEqual({
        total: 1,
      });

      // Unassigned filter maps to assigneeId: null
      const unassignedQuery = TicketQueryDto.validate({
        scope: 'supervisor',
        assigneeId: 'UNASSIGNED',
        statusGroup: 'QUEUE',
      });
      await service.findAll(supervisor, unassignedQuery);
      expect(findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: { assigneeId: null, status: { in: ['NEW', 'TRIAGED'] } },
        }),
      );
    });

    it('uses SQL SLA filtering for supervisor slaStatus queries and counts', async () => {
      const now = new Date();
      const queryRaw = vi
        .fn()
        .mockResolvedValueOnce([{ id: 't-breach' }])
        .mockResolvedValueOnce([{ total: 1n }]);
      const findMany = vi.fn().mockResolvedValue([
        {
          id: 't-breach',
          code: 'INC-2026-0101',
          title: 'Sự cố mạng',
          description: 'Mất mạng toàn công ty',
          priority: 'P1',
          status: 'IN_PROGRESS',
          createdAt: new Date(now.getTime() - 30 * 60_000),
          resolvedAt: null,
          closedAt: null,
          category: { id: 'cat-1', name: 'Network' },
          requester: { id: requester.id, fullName: requester.fullName },
          assignee: { id: techId1, fullName: 'Tech One' },
          ticketSla: {
            policyRevision: 1,
            responseTargetMinutes: 15,
            resolutionTargetMinutes: 240,
            responseDueAt: new Date(now.getTime() - 15 * 60_000),
            resolutionDueAt: new Date(now.getTime() + 210 * 60_000),
            firstResponseAt: null,
            slaPolicy: { priority: 'P1' },
          },
        },
      ]);
      const service = serviceWith({
        $queryRaw: queryRaw,
        ticket: { findMany },
      });
      const query = TicketQueryDto.validate({
        scope: 'supervisor',
        slaStatus: 'BREACHED',
        page: '1',
        limit: '10',
      });

      const rows = await service.findAll(supervisor, query);
      expect(rows.map((r) => r.id)).toEqual(['t-breach']);
      expect(rows[0]).toMatchObject({ sla: { overallStatus: 'BREACHED' } });

      await expect(service.countSupervisor(supervisor, query)).resolves.toEqual({
        total: 1,
      });
    });

    it('returns AuditLog entries for a ticket to Supervisor', async () => {
      const auditLogs = [
        {
          id: 'audit-1',
          action: 'TICKET_ASSIGNED',
          entityType: 'TICKET',
          entityId: 'ticket-1',
          ticketId: 'ticket-1',
          reason: 'Giao xử lý gấp',
          beforeJson: '{"assigneeId":null}',
          afterJson: '{"assigneeId":"tech-1"}',
          createdAt: new Date(),
          actor: { id: supervisor.id, fullName: supervisor.fullName, email: supervisor.email },
          ticket: { id: 'ticket-1', code: 'INC-2026-0001', title: 'VPN' },
        },
      ];
      const service = serviceWith({
        ticket: { findFirst: vi.fn().mockResolvedValue({ id: 'ticket-1' }) },
        auditLog: { findMany: vi.fn().mockResolvedValue(auditLogs) },
      });

      await expect(
        service.getSupervisorTicketAuditLogs(supervisor, 'ticket-1'),
      ).resolves.toEqual(auditLogs);
    });
  });
});
