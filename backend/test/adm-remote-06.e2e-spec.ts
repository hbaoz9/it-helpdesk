import {
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
import { AdminController } from '../src/admin/admin.controller.js';
import { AdminService } from '../src/admin/admin.service.js';
import {
  CreateAdminCategoryDto,
  CreateAdminUserDto,
  UpdateAdminDeviceDto,
  UpdateAdminUserDto,
} from '../src/admin/dto/admin.dto.js';
import { AuthService } from '../src/auth/auth.service.js';
import type { AuthenticatedUser } from '../src/auth/auth.types.js';
import { RolesGuard } from '../src/auth/roles.guard.js';
import { SessionService } from '../src/auth/session.service.js';
import { CategoriesService } from '../src/categories/categories.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import {
  CompleteRemoteSessionDto,
  CreateDeviceDto,
  RejectRemoteSessionDto,
  RequestRemoteSessionDto,
  SendRemoteInputDto,
  UpdateLiveControlSettingsDto,
} from '../src/remote-support/dto/remote-support.dto.js';
import { RemoteSupportService } from '../src/remote-support/remote-support.service.js';
import { AssignTicketDto } from '../src/tickets/dto/supervisor-ticket.dto.js';
import { TicketsService } from '../src/tickets/tickets.service.js';

describe('ADM-REMOTE-06 PostgreSQL Acceptance (Admin & Desktop Agent Flow)', () => {
  const tag = randomUUID().slice(0, 8);
  let prisma: PrismaService;
  let sessionService: SessionService;
  let adminService: AdminService;
  let remoteService: RemoteSupportService;
  let ticketsService: TicketsService;

  const userIds: string[] = [];
  let categoryId: string | null = null;
  let ticketId: string | null = null;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    sessionService = new SessionService(prisma);
    const authService = new AuthService(prisma, sessionService);
    adminService = new AdminService(prisma, authService, sessionService);
    remoteService = new RemoteSupportService(prisma);
    ticketsService = new TicketsService(prisma, new CategoriesService(prisma));
    await adminService.listSlaPolicies();
  });

  afterAll(async () => {
    try {
      if (ticketId) {
        await prisma.auditLog.deleteMany({ where: { ticketId } });
        await prisma.notification.deleteMany({ where: { ticketId } });
        await prisma.remoteSupportSession.deleteMany({ where: { ticketId } });
        await prisma.ticketActivity.deleteMany({ where: { ticketId } });
        await prisma.ticketSla.deleteMany({ where: { ticketId } });
        await prisma.ticket.deleteMany({ where: { id: ticketId } });
      }
      if (userIds.length > 0) {
        await prisma.auditLog.deleteMany({
          where: {
            OR: [{ actorId: { in: userIds } }, { entityId: { in: userIds } }],
          },
        });
        await prisma.notification.deleteMany({
          where: { userId: { in: userIds } },
        });
        await prisma.userDevice.deleteMany({
          where: { ownerId: { in: userIds } },
        });
        await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.userRole.deleteMany({
          where: { userId: { in: userIds } },
        });
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      }
      if (categoryId) {
        await prisma.auditLog.deleteMany({ where: { entityId: categoryId } });
        await prisma.category.deleteMany({ where: { id: categoryId } });
      }
    } finally {
      await prisma.$disconnect();
    }
  });

  it('verifies ADM-06.1 RBAC/account lifecycle and REMOTE-06.1 device + Desktop Agent session flow', async () => {
    const adminRec = await adminService.createUser(
      {
        id: null as unknown as string,
        email: 'seed@helpdesk.local',
        fullName: 'Bootstrap',
        roles: ['ADMIN'],
      },
      CreateAdminUserDto.validate({
        email: `adm-${tag}@helpdesk.test`,
        fullName: 'QA Admin',
        password: 'QaStrongPassword123!',
        roles: ['ADMIN'],
      }),
    );
    const admin: AuthenticatedUser = {
      id: adminRec.id,
      email: adminRec.email,
      fullName: adminRec.fullName,
      roles: ['ADMIN'],
    };

    const reqRec = await adminService.createUser(
      admin,
      CreateAdminUserDto.validate({
        email: `req-${tag}@helpdesk.test`,
        fullName: 'QA Requester',
        password: 'QaStrongPassword123!',
        roles: ['REQUESTER'],
      }),
    );
    const techARec = await adminService.createUser(
      admin,
      CreateAdminUserDto.validate({
        email: `techa-${tag}@helpdesk.test`,
        fullName: 'QA Tech A',
        password: 'QaStrongPassword123!',
        roles: ['TECHNICIAN'],
      }),
    );
    const techBRec = await adminService.createUser(
      admin,
      CreateAdminUserDto.validate({
        email: `techb-${tag}@helpdesk.test`,
        fullName: 'QA Tech B',
        password: 'QaStrongPassword123!',
        roles: ['TECHNICIAN'],
      }),
    );
    const supRec = await adminService.createUser(
      admin,
      CreateAdminUserDto.validate({
        email: `sup-${tag}@helpdesk.test`,
        fullName: 'QA Supervisor',
        password: 'QaStrongPassword123!',
        roles: ['SUPERVISOR'],
      }),
    );
    userIds.push(adminRec.id, reqRec.id, techARec.id, techBRec.id, supRec.id);

    // ADM-06.1: RBAC & BR-11 enforcement + session revocation on deactivation
    const guard = new RolesGuard(new Reflector());
    const noop = () => undefined;
    expect(() =>
      guard.canActivate({
        getHandler: () => noop,
        getClass: () => AdminController,
        switchToHttp: () => ({
          getRequest: () => ({ user: { id: reqRec.id, roles: ['REQUESTER'] } }),
        }),
      } as never),
    ).toThrow(ForbiddenException);
    await expect(ticketsService.findAll(admin, {} as never)).rejects.toThrow(
      ForbiddenException,
    );

    const session = await sessionService.createSession(techBRec.id, false);
    await adminService.updateUser(
      admin,
      techBRec.id,
      UpdateAdminUserDto.validate({ active: false }),
    );
    await expect(
      sessionService.validateSessionToken(session.rawToken),
    ).rejects.toThrow(UnauthorizedException);
    await adminService.updateUser(
      admin,
      techBRec.id,
      UpdateAdminUserDto.validate({ active: true }),
    );

    const category = await adminService.createCategory(
      admin,
      CreateAdminCategoryDto.validate({
        name: `QA Remote ${tag}`,
        active: true,
      }),
    );
    categoryId = category.id;

    const requester: AuthenticatedUser = {
      id: reqRec.id,
      email: reqRec.email,
      fullName: reqRec.fullName,
      roles: ['REQUESTER'],
    };
    const techA: AuthenticatedUser = {
      id: techARec.id,
      email: techARec.email,
      fullName: techARec.fullName,
      roles: ['TECHNICIAN'],
    };
    const techB: AuthenticatedUser = {
      id: techBRec.id,
      email: techBRec.email,
      fullName: techBRec.fullName,
      roles: ['TECHNICIAN'],
    };
    const supervisor: AuthenticatedUser = {
      id: supRec.id,
      email: supRec.email,
      fullName: supRec.fullName,
      roles: ['SUPERVISOR'],
    };

    const ticket = await prisma.ticket.create({
      data: {
        code: `INC-QA-${tag.toUpperCase()}`,
        type: 'INCIDENT',
        title: 'Lỗi cấu hình VPN cần điều khiển từ xa',
        description: 'Kiểm tra luồng SmartDesk Remote Agent',
        categoryId: category.id,
        impact: 'MEDIUM',
        urgency: 'HIGH',
        priority: 'P2',
        status: 'IN_PROGRESS',
        requesterId: requester.id,
        assigneeId: techA.id,
      },
    });
    ticketId = ticket.id;

    // REMOTE-06.1: Device PENDING -> blocked -> Admin verifies -> VERIFIED
    const device = await remoteService.createMyDevice(
      requester,
      CreateDeviceDto.validate({
        label: `Laptop ${tag}`,
        osName: 'Windows 11',
      }),
    );
    expect(device.verificationStatus).toBe('PENDING');
    await expect(
      remoteService.requestSession(
        techA,
        ticket.id,
        RequestRemoteSessionDto.validate({ deviceId: device.id }),
      ),
    ).rejects.toThrow(ConflictException);

    const verified = await adminService.updateDevice(
      admin,
      device.id,
      UpdateAdminDeviceDto.validate({
        verificationStatus: 'VERIFIED',
        verificationMethod: 'IN_PERSON',
        reason: 'Đã đối chiếu trực tiếp thiết bị và nhân sự tại phòng IT',
      }),
    );
    expect(verified.verificationStatus).toBe('VERIFIED');

    // Unassigned Tech B blocked
    await expect(
      remoteService.requestSession(
        techB,
        ticket.id,
        RequestRemoteSessionDto.validate({ deviceId: device.id }),
      ),
    ).rejects.toThrow(ForbiddenException);

    // Reject flow, then Approve -> Start -> Desktop Agent 3-step consent -> Complete
    const rejectedReq = await remoteService.requestSession(
      techA,
      ticket.id,
      RequestRemoteSessionDto.validate({ deviceId: device.id }),
    );
    await expect(
      remoteService.startSession(techA, rejectedReq.id),
    ).rejects.toThrow(ConflictException);
    const rejected = await remoteService.rejectSession(
      requester,
      rejectedReq.id,
      RejectRemoteSessionDto.validate({ reason: 'Đang bận họp' }),
    );
    expect(rejected.status).toBe('REJECTED');

    const activeReq = await remoteService.requestSession(
      techA,
      ticket.id,
      RequestRemoteSessionDto.validate({ deviceId: device.id }),
    );
    await remoteService.approveSession(requester, activeReq.id);
    await remoteService.startSession(techA, activeReq.id);

    // Screen share & Remote control must be granted separately by Agent
    await remoteService.updateLiveControlSettings(
      requester,
      activeReq.id,
      UpdateLiveControlSettingsDto.validate({ streaming: true }),
    );
    await expect(
      remoteService.sendRemoteInput(
        techA,
        activeReq.id,
        SendRemoteInputDto.validate({
          kind: 'CLICK',
          xRatio: 0.5,
          yRatio: 0.5,
          button: 'LEFT',
        }),
      ),
    ).rejects.toThrow(ConflictException);

    await remoteService.updateLiveControlSettings(
      requester,
      activeReq.id,
      UpdateLiveControlSettingsDto.validate({ remoteControlEnabled: true }),
    );
    await remoteService.sendRemoteInput(
      techA,
      activeReq.id,
      SendRemoteInputDto.validate({
        kind: 'CLICK',
        xRatio: 0.5,
        yRatio: 0.5,
        button: 'LEFT',
      }),
    );
    const consumed = await remoteService.getLiveSessionState(
      requester,
      activeReq.id,
      true,
    );
    expect(consumed.pendingInputs).toHaveLength(1);

    const completed = await remoteService.completeSession(
      techA,
      activeReq.id,
      CompleteRemoteSessionDto.validate({
        resultSummary: 'Đã cấu hình xong VPN trên máy người yêu cầu.',
      }),
    );
    expect(completed.status).toBe('COMPLETED');

    // Reassignment auto-cancels active session; Admin revocation cancels Tech B's session + writes Audit Log
    const reassignSess = await remoteService.requestSession(
      techA,
      ticket.id,
      RequestRemoteSessionDto.validate({ deviceId: device.id }),
    );
    const ticketSnap = await prisma.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
    });
    await ticketsService.assignTicket(
      supervisor,
      ticket.id,
      AssignTicketDto.validate({
        assigneeId: techB.id,
        version: ticketSnap.version,
        reason: 'Chuyển ca xử lý',
      }),
    );
    expect(
      (
        await prisma.remoteSupportSession.findUniqueOrThrow({
          where: { id: reassignSess.id },
        })
      ).status,
    ).toBe('CANCELLED');

    const revokeSess = await remoteService.requestSession(
      techB,
      ticket.id,
      RequestRemoteSessionDto.validate({ deviceId: device.id }),
    );
    await remoteService.approveSession(requester, revokeSess.id);
    await remoteService.startSession(techB, revokeSess.id);

    await adminService.updateDevice(
      admin,
      device.id,
      UpdateAdminDeviceDto.validate({
        verificationStatus: 'REVOKED',
        reason: 'Thu hồi xác minh thiết bị theo quy trình kiểm toán',
      }),
    );
    expect(
      (
        await prisma.remoteSupportSession.findUniqueOrThrow({
          where: { id: revokeSess.id },
        })
      ).status,
    ).toBe('CANCELLED');

    const auditLogs = await adminService.listAuditLogs({
      entityType: 'USER_DEVICE',
      action: 'ADMIN_DEVICE',
      limit: 10,
    });
    expect(auditLogs.some((item) => item.entityId === device.id)).toBe(true);
  });
});
