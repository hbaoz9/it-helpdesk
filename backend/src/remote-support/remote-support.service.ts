import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type {
  DeviceVerificationStatus,
  Prisma,
  RemoteSessionStatus,
  TicketStatus,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CancelRemoteSessionDto,
  CompleteRemoteSessionDto,
  CreateDeviceDto,
  FlagTicketRemoteSupportDto,
  NotificationsQueryDto,
  PushLiveFrameDto,
  RejectRemoteSessionDto,
  RemoteKeyName,
  RemoteInputKind,
  RemoteSessionsQueryDto,
  RequestRemoteSessionDto,
  SendRemoteInputDto,
  UpdateDeviceDto,
  UpdateLiveControlSettingsDto,
  VerifyDeviceDto,
  WebRtcIceCandidateInput,
  WebRtcSignalDto,
} from './dto/remote-support.dto.js';

const ACTIVE_SESSION_STATUSES: RemoteSessionStatus[] = [
  'REQUESTED',
  'APPROVED',
  'IN_PROGRESS',
];

const OPEN_TICKET_STATUSES: TicketStatus[] = [
  'NEW',
  'TRIAGED',
  'ASSIGNED',
  'IN_PROGRESS',
  'WAITING_REQUESTER',
];

export const SMARTDESK_CONSENT_BOUNDARY_NOTICE =
  'Chấp thuận phiên hỗ trợ, chia sẻ màn hình trong SmartDesk Remote Agent và cấp quyền điều khiển chuột/bàn phím là ba bước riêng.';

export interface RemoteSupportConfigSnapshot {
  approvalTtlMinutes: number;
  enabled: boolean;
  screenView: 'BROWSER';
  osControl: 'AGENT_REQUIRED';
  agentStatus: 'INTEGRATED';
}

export interface UserDeviceSnapshot {
  id: string;
  ownerId: string;
  label: string;
  osName: string | null;
  verificationStatus: DeviceVerificationStatus;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface RemoteSessionSnapshot {
  id: string;
  ticketId: string;
  ticketCode: string;
  ticketTitle: string;
  deviceId: string;
  deviceLabel: string;
  deviceOsName: string | null;
  requester: { id: string; fullName: string; email?: string };
  technician: { id: string; fullName: string; email?: string };
  status: RemoteSessionStatus;
  requestNote: string | null;
  rejectionReason: string | null;
  cancelReason: string | null;
  resultSummary: string | null;
  requestedAt: Date;
  approvedAt: Date | null;
  approvalExpiresAt: Date | null;
  rejectedAt: Date | null;
  startedAt: Date | null;
  endedAt: Date | null;
}

export interface RemoteInputEventRecord {
  id: string;
  kind: RemoteInputKind;
  xRatio?: number;
  yRatio?: number;
  button?: 'LEFT' | 'RIGHT' | 'MIDDLE';
  scrollX?: number;
  scrollY?: number;
  key?: RemoteKeyName;
  textLength?: number;
  actorName: string;
  executedOnOs: boolean;
  createdAt: number;
}

export interface RemoteInputCommand extends Omit<
  RemoteInputEventRecord,
  'executedOnOs'
> {
  text?: string;
}

export interface WebRtcSignalSnapshot {
  offerGeneration: number;
  sdpOffer: { type: 'offer'; sdp: string } | null;
  sdpAnswer: { type: 'answer'; sdp: string } | null;
  requesterIceCandidates: WebRtcIceCandidateInput[];
  technicianIceCandidates: WebRtcIceCandidateInput[];
  p2pConnected: boolean;
  renegotiateRequested: boolean;
}

export interface LiveSessionStateSnapshot {
  sessionId: string;
  streaming: boolean;
  remoteControlEnabled: boolean;
  frameDataUrl: string | null;
  frameWidth: number;
  frameHeight: number;
  frameUpdatedAt: number | null;
  laserPointer: {
    xRatio: number;
    yRatio: number;
    kind: RemoteInputKind;
    actorName: string;
    updatedAt: number;
  } | null;
  webrtc: WebRtcSignalSnapshot;
  recentInputs: RemoteInputEventRecord[];
  pendingInputs: RemoteInputCommand[];
}

@Injectable()
export class RemoteSupportService {
  private readonly liveSessions = new Map<string, LiveSessionStateSnapshot>();
  private readonly inputRateLimits = new Map<
    string,
    { windowStartedAt: number; count: number }
  >();

  private static readonly INPUTS_PER_SECOND_LIMIT = 50;
  private static readonly PENDING_INPUTS_LIMIT = 100;
  private static readonly POINTER_MAX_AGE_MS = 500;
  private readonly liveRevocations = new WeakMap<LiveSessionStateSnapshot, number>();

  constructor(private readonly prisma: PrismaService) {}

  async getClientConfig(): Promise<RemoteSupportConfigSnapshot> {
    const existing = await this.prisma.remoteSupportSettings.findUnique({
      where: { singletonKey: 'PRIMARY' },
    });

    const settings =
      existing ??
      (await this.prisma.remoteSupportSettings.create({
        data: {
          singletonKey: 'PRIMARY',
          approvalTtlMinutes: 15,
          enabled: true,
        },
      }));

    return {
      approvalTtlMinutes: settings.approvalTtlMinutes,
      enabled: settings.enabled,
      screenView: 'BROWSER',
      osControl: 'AGENT_REQUIRED',
      agentStatus: 'INTEGRATED',
    };
  }

  /* =========================================================================
     1. REQUESTER DEVICE SELF-DECLARATION & IT VERIFICATION WORKFLOW
  ========================================================================= */

  async listMyDevices(user: AuthenticatedUser): Promise<UserDeviceSnapshot[]> {
    this.requireRequester(user);
    return this.prisma.userDevice.findMany({
      where: { ownerId: user.id },
      orderBy: [{ active: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async createMyDevice(
    user: AuthenticatedUser,
    dto: CreateDeviceDto,
  ): Promise<UserDeviceSnapshot> {
    this.requireRequester(user);

    return this.prisma.$transaction(async (tx) => {
      // Self-declared devices MUST start in PENDING status until verified by IT Supervisor/Admin
      const device = await tx.userDevice.create({
        data: {
          ownerId: user.id,
          label: dto.label,
          osName: dto.osName ?? null,
          verificationStatus: 'PENDING',
          active: true,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: 'DEVICE_REGISTERED',
          entityType: 'USER_DEVICE',
          entityId: device.id,
          afterJson: JSON.stringify({
            ownerId: device.ownerId,
            label: device.label,
            osName: device.osName,
            verificationStatus: device.verificationStatus,
            active: device.active,
          }),
        },
      });

      return device;
    });
  }

  async updateMyDevice(
    user: AuthenticatedUser,
    deviceId: string,
    dto: UpdateDeviceDto,
  ): Promise<UserDeviceSnapshot> {
    this.requireRequester(user);

    const existing = await this.prisma.userDevice.findFirst({
      where: { id: deviceId, ownerId: user.id },
    });

    if (!existing) {
      throw new NotFoundException('Device not found');
    }

    if (
      dto.active === false &&
      (await this.hasActiveSessionForDevice(deviceId))
    ) {
      throw new ConflictException(
        'Cannot deactivate a device while a remote support session is active',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.userDevice.update({
        where: { id: deviceId },
        data: {
          ...(dto.label !== undefined ? { label: dto.label } : {}),
          ...(dto.osName !== undefined ? { osName: dto.osName } : {}),
          ...(dto.active !== undefined ? { active: dto.active } : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: 'DEVICE_UPDATED',
          entityType: 'USER_DEVICE',
          entityId: updated.id,
          beforeJson: JSON.stringify({
            label: existing.label,
            osName: existing.osName,
            verificationStatus: existing.verificationStatus,
            active: existing.active,
          }),
          afterJson: JSON.stringify({
            label: updated.label,
            osName: updated.osName,
            verificationStatus: updated.verificationStatus,
            active: updated.active,
          }),
        },
      });

      return updated;
    });
  }

  async verifyDevice(
    actor: AuthenticatedUser,
    deviceId: string,
    dto: VerifyDeviceDto,
    now = new Date(),
  ): Promise<UserDeviceSnapshot> {
    if (!actor.roles.includes('SUPERVISOR') && !actor.roles.includes('ADMIN')) {
      throw new ForbiddenException(
        'Device ownership verification requires SUPERVISOR or ADMIN role',
      );
    }

    const existing = await this.prisma.userDevice.findUnique({
      where: { id: deviceId },
    });

    if (!existing) {
      throw new NotFoundException('Device not found');
    }

    if (existing.ownerId === actor.id && !actor.roles.includes('ADMIN')) {
      throw new ForbiddenException(
        'You cannot self-verify your own personal device',
      );
    }

    if (dto.verificationStatus === 'VERIFIED' && !existing.active) {
      throw new ConflictException('Inactive device cannot be verified');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const device = await tx.userDevice.update({
        where: { id: deviceId },
        data: {
          verificationStatus: dto.verificationStatus,
        },
      });

      let cancelledSessionIds: string[] = [];
      if (dto.verificationStatus !== 'VERIFIED') {
        const sessions = await tx.remoteSupportSession.findMany({
          where: {
            deviceId: device.id,
            status: { in: ACTIVE_SESSION_STATUSES },
          },
          select: { id: true },
        });
        cancelledSessionIds = sessions.map((session) => session.id);
        await tx.remoteSupportSession.updateMany({
          where: {
            deviceId: device.id,
            status: { in: ACTIVE_SESSION_STATUSES },
          },
          data: {
            status: 'CANCELLED',
            endedAt: now,
            cancelReason: `Thiết bị chuyển sang trạng thái ${dto.verificationStatus}: ${dto.reason}`,
          },
        });
      }

      await tx.notification.create({
        data: {
          userId: device.ownerId,
          eventKey: `device_verify:${device.id}:${now.getTime()}`,
          title:
            dto.verificationStatus === 'VERIFIED'
              ? `Thiết bị "${device.label}" đã được xác minh`
              : `Cập nhật trạng thái xác minh thiết bị "${device.label}" (${dto.verificationStatus})`,
          message: `${actor.fullName} đã cập nhật trạng thái xác minh thiết bị "${device.label}" sang ${dto.verificationStatus}. Ghi chú: ${dto.reason}`,
          createdAt: now,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'DEVICE_VERIFICATION_UPDATED',
          entityType: 'USER_DEVICE',
          entityId: device.id,
          reason: dto.reason,
          beforeJson: JSON.stringify({
            verificationStatus: existing.verificationStatus,
          }),
          afterJson: JSON.stringify({
            verificationStatus: device.verificationStatus,
            ...(dto.verificationMethod
              ? { verificationMethod: dto.verificationMethod }
              : {}),
          }),
          createdAt: now,
        },
      });

      return { device, cancelledSessionIds };
    });

    for (const cancelledSessionId of result.cancelledSessionIds) {
      this.clearLiveSessionState(cancelledSessionId);
    }

    return result.device;
  }

  /* =========================================================================
     2. TICKET REMOTE SUPPORT FLAG & SESSION LIFECYCLE
  ========================================================================= */

  async flagTicketRemoteSupport(
    user: AuthenticatedUser,
    ticketId: string,
    dto: FlagTicketRemoteSupportDto,
  ) {
    this.requireRequester(user);

    const ticket = await this.prisma.ticket.findFirst({
      where: { id: ticketId, requesterId: user.id },
      select: {
        id: true,
        code: true,
        status: true,
        remoteSupportRequested: true,
        preferredDeviceId: true,
      },
    });

    if (!ticket) {
      throw new NotFoundException('Ticket not found');
    }

    if (!OPEN_TICKET_STATUSES.includes(ticket.status)) {
      throw new ConflictException(
        'Remote support preferences can only be updated on open tickets',
      );
    }

    let device: UserDeviceSnapshot | null = null;
    if (dto.preferredDeviceId) {
      device = await this.prisma.userDevice.findFirst({
        where: { id: dto.preferredDeviceId, ownerId: user.id },
      });
      if (!device) {
        throw new BadRequestException(
          'Preferred device does not belong to your account',
        );
      }
      if (!device.active) {
        throw new ConflictException(
          'Selected device must be active before requesting remote support',
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.ticket.update({
        where: { id: ticketId },
        data: {
          remoteSupportRequested: dto.remoteSupportRequested,
          preferredDeviceId: dto.remoteSupportRequested
            ? (dto.preferredDeviceId ?? null)
            : null,
        },
      });

      const content = dto.remoteSupportRequested
        ? device
          ? `Người gửi bật yêu cầu hỗ trợ từ xa · Thiết bị: ${device.label}`
          : 'Người gửi bật yêu cầu hỗ trợ từ xa'
        : 'Người gửi tắt yêu cầu hỗ trợ từ xa';

      await tx.ticketActivity.create({
        data: {
          ticketId,
          actorId: user.id,
          type: 'COMMENT',
          visibility: 'PUBLIC',
          content,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: user.id,
          ticketId,
          action: 'TICKET_REMOTE_SUPPORT_FLAGGED',
          entityType: 'TICKET',
          entityId: ticketId,
          beforeJson: JSON.stringify({
            remoteSupportRequested: ticket.remoteSupportRequested,
            preferredDeviceId: ticket.preferredDeviceId,
          }),
          afterJson: JSON.stringify({
            remoteSupportRequested: dto.remoteSupportRequested,
            preferredDeviceId: dto.remoteSupportRequested
              ? (dto.preferredDeviceId ?? null)
              : null,
          }),
        },
      });
    });

    return this.getTicketRemoteSupportContext(user, ticketId);
  }

  async getTicketRemoteSupportContext(
    user: AuthenticatedUser,
    ticketId: string,
    now = new Date(),
  ) {
    this.requireTicketRole(user);

    await this.expireStaleApprovedSessions(now, ticketId);

    const ticket = await this.prisma.ticket.findFirst({
      where: { id: ticketId },
      include: {
        preferredDevice: true,
        requester: { select: { id: true, fullName: true, email: true } },
        assignee: { select: { id: true, fullName: true, email: true } },
      },
    });

    if (!ticket) {
      throw new NotFoundException('Ticket not found');
    }

    const isOwnerRequester =
      user.roles.includes('REQUESTER') && ticket.requesterId === user.id;
    const isAssignedTechnician =
      user.roles.includes('TECHNICIAN') && ticket.assigneeId === user.id;
    const isSupervisor = user.roles.includes('SUPERVISOR');

    if (!isOwnerRequester && !isAssignedTechnician && !isSupervisor) {
      throw new ForbiddenException(
        'You do not have permission to view remote support sessions for this ticket',
      );
    }

    const [requesterDevices, sessions, remoteConfig] = await Promise.all([
      this.prisma.userDevice.findMany({
        where: {
          ownerId: ticket.requesterId,
          ...(isOwnerRequester ? {} : { active: true }),
        },
        orderBy: [{ active: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.remoteSupportSession.findMany({
        where: { ticketId },
        include: {
          ticket: {
            select: { id: true, code: true, title: true, assigneeId: true },
          },
          device: true,
          requester: { select: { id: true, fullName: true, email: true } },
          technician: { select: { id: true, fullName: true, email: true } },
        },
        orderBy: { requestedAt: 'desc' },
      }),
      this.getClientConfig(),
    ]);

    return {
      ticketId: ticket.id,
      ticketCode: ticket.code,
      ticketStatus: ticket.status,
      remoteSupportRequested: ticket.remoteSupportRequested,
      preferredDeviceId: ticket.preferredDeviceId,
      preferredDevice: ticket.preferredDevice,
      requesterDevices,
      sessions: sessions.map((s) => this.toSessionSnapshot(s, user)),
      remoteConfig,
      consentBoundaryNotice: SMARTDESK_CONSENT_BOUNDARY_NOTICE,
    };
  }

  async requestSession(
    user: AuthenticatedUser,
    ticketId: string,
    dto: RequestRemoteSessionDto,
    now = new Date(),
  ): Promise<RemoteSessionSnapshot> {
    this.requireTechnician(user);

    const config = await this.getClientConfig();
    if (!config.enabled) {
      throw new ConflictException('Remote Support is currently disabled');
    }

    await this.expireStaleApprovedSessions(now, ticketId);

    const ticket = await this.prisma.ticket.findFirst({
      where: { id: ticketId },
      select: {
        id: true,
        code: true,
        title: true,
        status: true,
        requesterId: true,
        assigneeId: true,
      },
    });

    if (!ticket) {
      throw new NotFoundException('Ticket not found');
    }

    if (ticket.assigneeId !== user.id) {
      throw new ForbiddenException(
        'Only the assigned Technician can request a remote support session for this ticket',
      );
    }

    if (ticket.status !== 'ASSIGNED' && ticket.status !== 'IN_PROGRESS') {
      throw new ConflictException(
        'Ticket must be ASSIGNED or IN_PROGRESS to request a remote support session',
      );
    }

    const device = await this.prisma.userDevice.findFirst({
      where: { id: dto.deviceId, ownerId: ticket.requesterId },
    });

    if (!device) {
      throw new BadRequestException(
        'Selected device does not belong to the ticket Requester',
      );
    }

    if (!device.active || device.verificationStatus !== 'VERIFIED') {
      throw new ConflictException(
        `Selected device is not eligible for remote support (active: ${device.active}, verificationStatus: ${device.verificationStatus}). An IT Supervisor or Administrator must verify device ownership first`,
      );
    }

    const activeConflict = await this.prisma.remoteSupportSession.findFirst({
      where: {
        status: { in: ACTIVE_SESSION_STATUSES },
        OR: [{ ticketId }, { deviceId: device.id }],
      },
      select: { id: true, status: true, ticketId: true, deviceId: true },
    });

    if (activeConflict) {
      throw new ConflictException(
        'An active remote support session already exists for this ticket or device',
      );
    }

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const session = await tx.remoteSupportSession.create({
          data: {
            ticketId: ticket.id,
            deviceId: device.id,
            requesterId: ticket.requesterId,
            technicianId: user.id,
            status: 'REQUESTED',
            requestNote: dto.requestNote ?? null,
            requestedAt: now,
          },
          include: {
            ticket: {
              select: { id: true, code: true, title: true, assigneeId: true },
            },
            device: true,
            requester: { select: { id: true, fullName: true, email: true } },
            technician: { select: { id: true, fullName: true, email: true } },
          },
        });

        const noteSuffix = dto.requestNote
          ? ` · Ghi chú: ${dto.requestNote}`
          : '';
        await tx.ticketActivity.create({
          data: {
            ticketId: ticket.id,
            actorId: user.id,
            type: 'COMMENT',
            visibility: 'PUBLIC',
            content: `[Remote Support] Kỹ thuật viên ${user.fullName} gửi yêu cầu hỗ trợ thiết bị "${device.label}". Đang chờ Người gửi chấp thuận${noteSuffix}`,
            createdAt: now,
          },
        });

        await tx.notification.create({
          data: {
            userId: ticket.requesterId,
            ticketId: ticket.id,
            eventKey: `remote_session:${session.id}:requested`,
            title: `Yêu cầu hỗ trợ từ xa (${ticket.code})`,
            message: `Kỹ thuật viên ${user.fullName} đề nghị hỗ trợ thiết bị "${device.label}". Vui lòng mở Ticket để Chấp thuận hoặc Từ chối.`,
            createdAt: now,
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: user.id,
            ticketId: ticket.id,
            action: 'REMOTE_SESSION_REQUESTED',
            entityType: 'REMOTE_SUPPORT_SESSION',
            entityId: session.id,
            reason: dto.requestNote,
            afterJson: JSON.stringify({
              status: session.status,
              ticketId: session.ticketId,
              deviceId: session.deviceId,
              requesterId: session.requesterId,
              technicianId: session.technicianId,
            }),
            createdAt: now,
          },
        });

        return session;
      });

      return this.toSessionSnapshot(created, user);
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException(
          'An active remote support session already exists for this ticket or device',
        );
      }
      throw error;
    }
  }

  async approveSession(
    user: AuthenticatedUser,
    sessionId: string,
    now = new Date(),
  ): Promise<RemoteSessionSnapshot> {
    this.requireRequester(user);

    const existing = await this.prisma.remoteSupportSession.findUnique({
      where: { id: sessionId },
      include: {
        ticket: { select: { id: true, code: true, title: true, status: true } },
        device: true,
      },
    });

    if (!existing) {
      throw new NotFoundException('Remote support session not found');
    }

    if (existing.requesterId !== user.id) {
      throw new ForbiddenException(
        'Only the ticket Requester who owns the device can approve a remote support session',
      );
    }

    if (existing.status !== 'REQUESTED') {
      throw new ConflictException(
        `Cannot approve a session in status ${existing.status}`,
      );
    }
    if (!['ASSIGNED', 'IN_PROGRESS'].includes(existing.ticket.status)) {
      throw new ConflictException(
        'Ticket is no longer open for remote support',
      );
    }

    if (
      !existing.device.active ||
      existing.device.verificationStatus !== 'VERIFIED'
    ) {
      throw new ConflictException(
        'Device is no longer active or verified for remote support',
      );
    }

    const config = await this.getClientConfig();
    const approvalExpiresAt = new Date(
      now.getTime() + config.approvalTtlMinutes * 60_000,
    );

    const updated = await this.prisma
      .$transaction(async (tx) => {
        // Atomic conditional transition: ensures only one concurrent approve/reject/cancel wins
        const session = await tx.remoteSupportSession.update({
          where: { id: sessionId, requesterId: user.id, status: 'REQUESTED' },
          data: {
            status: 'APPROVED',
            approvedAt: now,
            approvalExpiresAt,
          },
          include: {
            ticket: {
              select: { id: true, code: true, title: true, assigneeId: true },
            },
            device: true,
            requester: { select: { id: true, fullName: true, email: true } },
            technician: { select: { id: true, fullName: true, email: true } },
          },
        });

        await tx.ticketActivity.create({
          data: {
            ticketId: session.ticketId,
            actorId: user.id,
            type: 'COMMENT',
            visibility: 'PUBLIC',
            content: `[Remote Support] Người gửi ${user.fullName} đã CHẤP THUẬN phiên hỗ trợ từ xa trên thiết bị "${existing.device.label}" (hiệu lực ${config.approvalTtlMinutes} phút đến ${approvalExpiresAt.toLocaleTimeString('vi-VN')}). Quyền điều khiển thực tế vẫn do máy đích kiểm soát.`,
            createdAt: now,
          },
        });

        await tx.notification.create({
          data: {
            userId: session.technicianId,
            ticketId: session.ticketId,
            eventKey: `remote_session:${session.id}:approved`,
            title: `Đã chấp thuận hỗ trợ từ xa (${session.ticket.code})`,
            message: `${user.fullName} đã chấp thuận phiên hỗ trợ từ xa tới thiết bị "${existing.device.label}". Mở chi tiết Ticket để kết nối trong thời hạn ${config.approvalTtlMinutes} phút.`,
            createdAt: now,
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: user.id,
            ticketId: session.ticketId,
            action: 'REMOTE_SESSION_APPROVED',
            entityType: 'REMOTE_SUPPORT_SESSION',
            entityId: session.id,
            beforeJson: JSON.stringify({ status: 'REQUESTED' }),
            afterJson: JSON.stringify({
              status: 'APPROVED',
              approvedAt: now.toISOString(),
              approvalExpiresAt: approvalExpiresAt.toISOString(),
            }),
            createdAt: now,
          },
        });

        return session;
      })
      .catch((error: unknown) => this.rethrowTransitionConflict(error));

    return this.toSessionSnapshot(updated, user);
  }

  async rejectSession(
    user: AuthenticatedUser,
    sessionId: string,
    dto: RejectRemoteSessionDto,
    now = new Date(),
  ): Promise<RemoteSessionSnapshot> {
    this.requireRequester(user);

    const existing = await this.prisma.remoteSupportSession.findUnique({
      where: { id: sessionId },
      include: {
        ticket: { select: { id: true, code: true, title: true } },
        device: true,
      },
    });

    if (!existing) {
      throw new NotFoundException('Remote support session not found');
    }

    if (existing.requesterId !== user.id) {
      throw new ForbiddenException(
        'Only the ticket Requester can reject this remote support session',
      );
    }

    if (existing.status !== 'REQUESTED') {
      throw new ConflictException(
        `Cannot reject a session in status ${existing.status}`,
      );
    }

    const updated = await this.prisma
      .$transaction(async (tx) => {
        const session = await tx.remoteSupportSession.update({
          where: { id: sessionId, requesterId: user.id, status: 'REQUESTED' },
          data: {
            status: 'REJECTED',
            rejectedAt: now,
            endedAt: now,
            rejectionReason: dto.reason ?? null,
          },
          include: {
            ticket: {
              select: { id: true, code: true, title: true, assigneeId: true },
            },
            device: true,
            requester: { select: { id: true, fullName: true, email: true } },
            technician: { select: { id: true, fullName: true, email: true } },
          },
        });

        const reasonSuffix = dto.reason ? ` · Lý do: ${dto.reason}` : '';
        await tx.ticketActivity.create({
          data: {
            ticketId: session.ticketId,
            actorId: user.id,
            type: 'COMMENT',
            visibility: 'PUBLIC',
            content: `[Remote Support] Người gửi ${user.fullName} đã TỪ CHỐI yêu cầu hỗ trợ từ xa${reasonSuffix}`,
            createdAt: now,
          },
        });

        await tx.notification.create({
          data: {
            userId: session.technicianId,
            ticketId: session.ticketId,
            eventKey: `remote_session:${session.id}:rejected`,
            title: `Từ chối hỗ trợ từ xa (${session.ticket.code})`,
            message: `${user.fullName} đã từ chối yêu cầu hỗ trợ từ xa${reasonSuffix}.`,
            createdAt: now,
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: user.id,
            ticketId: session.ticketId,
            action: 'REMOTE_SESSION_REJECTED',
            entityType: 'REMOTE_SUPPORT_SESSION',
            entityId: session.id,
            reason: dto.reason,
            beforeJson: JSON.stringify({ status: 'REQUESTED' }),
            afterJson: JSON.stringify({
              status: 'REJECTED',
              rejectedAt: now.toISOString(),
              rejectionReason: dto.reason ?? null,
            }),
            createdAt: now,
          },
        });

        return session;
      })
      .catch((error: unknown) => this.rethrowTransitionConflict(error));

    return this.toSessionSnapshot(updated, user);
  }

  async startSession(
    user: AuthenticatedUser,
    sessionId: string,
    now = new Date(),
  ): Promise<RemoteSessionSnapshot> {
    this.requireTechnician(user);

    const existing = await this.prisma.remoteSupportSession.findUnique({
      where: { id: sessionId },
      include: {
        ticket: {
          select: {
            id: true,
            code: true,
            title: true,
            status: true,
            assigneeId: true,
          },
        },
        device: true,
      },
    });

    if (!existing) {
      throw new NotFoundException('Remote support session not found');
    }

    if (
      existing.technicianId !== user.id ||
      existing.ticket.assigneeId !== user.id
    ) {
      throw new ForbiddenException(
        'Only the assigned Technician who requested the session can start it',
      );
    }

    if (existing.status !== 'APPROVED') {
      throw new ConflictException(
        'Session must be explicitly APPROVED by the Requester before starting connection',
      );
    }
    if (!['ASSIGNED', 'IN_PROGRESS'].includes(existing.ticket.status)) {
      throw new ConflictException(
        'Ticket is no longer open for remote support',
      );
    }

    if (existing.approvalExpiresAt && existing.approvalExpiresAt <= now) {
      await this.prisma
        .$transaction(async (tx) => {
          await tx.remoteSupportSession.update({
            where: { id: sessionId, status: 'APPROVED' },
            data: {
              status: 'CANCELLED',
              cancelReason:
                'Thời hạn chấp thuận đã hết hạn (Approval TTL expired)',
              endedAt: now,
            },
          });

          await tx.auditLog.create({
            data: {
              actorId: user.id,
              ticketId: existing.ticketId,
              action: 'REMOTE_SESSION_EXPIRED',
              entityType: 'REMOTE_SUPPORT_SESSION',
              entityId: existing.id,
              reason: 'Approval TTL expired before session start',
              beforeJson: JSON.stringify({ status: 'APPROVED' }),
              afterJson: JSON.stringify({ status: 'CANCELLED' }),
              createdAt: now,
            },
          });
        })
        .catch((error: unknown) => this.rethrowTransitionConflict(error));

      throw new ConflictException(
        'Approval window has expired. Please request a new remote support session',
      );
    }

    if (
      !existing.device.active ||
      existing.device.verificationStatus !== 'VERIFIED'
    ) {
      throw new ConflictException(
        'Target device is no longer active or verified',
      );
    }

    const updated = await this.prisma
      .$transaction(async (tx) => {
        const session = await tx.remoteSupportSession.update({
          where: {
            id: sessionId,
            technicianId: user.id,
            status: 'APPROVED',
            OR: [
              { approvalExpiresAt: null },
              { approvalExpiresAt: { gt: now } },
            ],
          },
          data: {
            status: 'IN_PROGRESS',
            startedAt: now,
          },
          include: {
            ticket: {
              select: { id: true, code: true, title: true, assigneeId: true },
            },
            device: true,
            requester: { select: { id: true, fullName: true, email: true } },
            technician: { select: { id: true, fullName: true, email: true } },
          },
        });

        await tx.ticketActivity.create({
          data: {
            ticketId: session.ticketId,
            actorId: user.id,
            type: 'COMMENT',
            visibility: 'PUBLIC',
            content: `[Remote Support] Kỹ thuật viên ${user.fullName} xác nhận ĐANG HỖ TRỢ TỪ XA (IN_PROGRESS) trên thiết bị "${existing.device.label}".`,
            createdAt: now,
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: user.id,
            ticketId: session.ticketId,
            action: 'REMOTE_SESSION_STARTED',
            entityType: 'REMOTE_SUPPORT_SESSION',
            entityId: session.id,
            beforeJson: JSON.stringify({ status: 'APPROVED' }),
            afterJson: JSON.stringify({
              status: 'IN_PROGRESS',
              startedAt: now.toISOString(),
            }),
            createdAt: now,
          },
        });

        return session;
      })
      .catch((error: unknown) => this.rethrowTransitionConflict(error));

    return this.toSessionSnapshot(updated, user);
  }

  async completeSession(
    user: AuthenticatedUser,
    sessionId: string,
    dto: CompleteRemoteSessionDto,
    now = new Date(),
  ): Promise<RemoteSessionSnapshot> {
    const existing = await this.prisma.remoteSupportSession.findUnique({
      where: { id: sessionId },
      include: {
        ticket: {
          select: { id: true, code: true, title: true, assigneeId: true },
        },
        device: true,
      },
    });

    if (!existing) {
      throw new NotFoundException('Remote support session not found');
    }

    const isOwnerTechnician =
      user.roles.includes('TECHNICIAN') &&
      existing.technicianId === user.id &&
      existing.ticket.assigneeId === user.id;
    const isOwnerRequester =
      user.roles.includes('REQUESTER') && existing.requesterId === user.id;

    if (!isOwnerTechnician && !isOwnerRequester) {
      throw new ForbiddenException(
        'Only the session Technician or Requester can complete an active remote support session',
      );
    }

    if (existing.status !== 'IN_PROGRESS') {
      throw new ConflictException(
        'Only IN_PROGRESS remote support sessions can be completed',
      );
    }

    const updated = await this.prisma
      .$transaction(async (tx) => {
        const session = await tx.remoteSupportSession.update({
          where: { id: sessionId, status: 'IN_PROGRESS' },
          data: {
            status: 'COMPLETED',
            endedAt: now,
            resultSummary: dto.resultSummary,
          },
          include: {
            ticket: {
              select: { id: true, code: true, title: true, assigneeId: true },
            },
            device: true,
            requester: { select: { id: true, fullName: true, email: true } },
            technician: { select: { id: true, fullName: true, email: true } },
          },
        });

        await tx.ticketActivity.create({
          data: {
            ticketId: session.ticketId,
            actorId: user.id,
            type: 'COMMENT',
            visibility: 'PUBLIC',
            content: `[Remote Support] Hoàn tất phiên hỗ trợ từ xa trên thiết bị "${existing.device.label}" · Kết quả: ${dto.resultSummary}`,
            createdAt: now,
          },
        });

        const notifyTargetUserId = isOwnerTechnician
          ? session.requesterId
          : session.technicianId;

        await tx.notification.create({
          data: {
            userId: notifyTargetUserId,
            ticketId: session.ticketId,
            eventKey: `remote_session:${session.id}:completed`,
            title: `Hoàn tất phiên hỗ trợ từ xa (${session.ticket.code})`,
            message: `Phiên hỗ trợ từ xa trên thiết bị "${existing.device.label}" đã kết thúc. Kết quả: ${dto.resultSummary}`,
            createdAt: now,
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: user.id,
            ticketId: session.ticketId,
            action: 'REMOTE_SESSION_COMPLETED',
            entityType: 'REMOTE_SUPPORT_SESSION',
            entityId: session.id,
            reason: dto.resultSummary,
            beforeJson: JSON.stringify({ status: 'IN_PROGRESS' }),
            afterJson: JSON.stringify({
              status: 'COMPLETED',
              endedAt: now.toISOString(),
              resultSummary: dto.resultSummary,
            }),
            createdAt: now,
          },
        });

        return session;
      })
      .catch((error: unknown) => this.rethrowTransitionConflict(error));

    this.clearLiveSessionState(sessionId);
    return this.toSessionSnapshot(updated, user);
  }

  async cancelSession(
    user: AuthenticatedUser,
    sessionId: string,
    dto: CancelRemoteSessionDto,
    now = new Date(),
  ): Promise<RemoteSessionSnapshot> {
    const existing = await this.prisma.remoteSupportSession.findUnique({
      where: { id: sessionId },
      include: {
        ticket: {
          select: { id: true, code: true, title: true, assigneeId: true },
        },
        device: true,
      },
    });

    if (!existing) {
      throw new NotFoundException('Remote support session not found');
    }

    const isOwnerRequester =
      user.roles.includes('REQUESTER') && existing.requesterId === user.id;
    const isOwnerTechnician =
      user.roles.includes('TECHNICIAN') &&
      existing.technicianId === user.id &&
      existing.ticket.assigneeId === user.id;
    const isSupervisor = user.roles.includes('SUPERVISOR');

    if (!isOwnerRequester && !isOwnerTechnician && !isSupervisor) {
      throw new ForbiddenException(
        'You do not have permission to cancel this remote support session',
      );
    }

    if (
      isSupervisor &&
      !isOwnerRequester &&
      !isOwnerTechnician &&
      (!dto.reason || dto.reason.trim().length < 3)
    ) {
      throw new BadRequestException(
        'Supervisor cancellation of a remote session requires a reason of at least 3 characters',
      );
    }

    if (!ACTIVE_SESSION_STATUSES.includes(existing.status)) {
      throw new ConflictException({
        statusCode: 409,
        code: 'REMOTE_SESSION_ENDED',
        message: 'Phiên hỗ trợ đã kết thúc.',
      });
    }

    const cancelReason =
      dto.reason ??
      (isOwnerRequester
        ? 'Người gửi chủ động hủy / kết thúc phiên hỗ trợ'
        : 'Kỹ thuật viên hủy yêu cầu hỗ trợ từ xa');

    const updated = await this.prisma
      .$transaction(async (tx) => {
        const session = await tx.remoteSupportSession.update({
          where: { id: sessionId, status: { in: ACTIVE_SESSION_STATUSES } },
          data: {
            status: 'CANCELLED',
            endedAt: now,
            cancelReason,
          },
          include: {
            ticket: {
              select: { id: true, code: true, title: true, assigneeId: true },
            },
            device: true,
            requester: { select: { id: true, fullName: true, email: true } },
            technician: { select: { id: true, fullName: true, email: true } },
          },
        });

        await tx.ticketActivity.create({
          data: {
            ticketId: session.ticketId,
            actorId: user.id,
            type: 'COMMENT',
            visibility: 'PUBLIC',
            content: `[Remote Support] Phiên hỗ trợ từ xa đã bị HỦY bởi ${user.fullName} (Từ trạng thái ${existing.status}) · Lý do: ${cancelReason}`,
            createdAt: now,
          },
        });

        const recipients = new Set<string>([
          session.requesterId,
          session.technicianId,
        ]);
        recipients.delete(user.id);

        for (const recipientId of recipients) {
          await tx.notification.create({
            data: {
              userId: recipientId,
              ticketId: session.ticketId,
              eventKey: `remote_session:${session.id}:cancelled:${recipientId}`,
              title: `Phiên hỗ trợ từ xa đã hủy (${session.ticket.code})`,
              message: `${user.fullName} đã hủy phiên hỗ trợ từ xa trên thiết bị "${existing.device.label}". Lý do: ${cancelReason}`,
              createdAt: now,
            },
          });
        }

        await tx.auditLog.create({
          data: {
            actorId: user.id,
            ticketId: session.ticketId,
            action: 'REMOTE_SESSION_CANCELLED',
            entityType: 'REMOTE_SUPPORT_SESSION',
            entityId: session.id,
            reason: cancelReason,
            beforeJson: JSON.stringify({ status: existing.status }),
            afterJson: JSON.stringify({
              status: 'CANCELLED',
              endedAt: now.toISOString(),
              cancelReason,
            }),
            createdAt: now,
          },
        });

        return session;
      })
      .catch((error: unknown) => this.rethrowTransitionConflict(error));

    this.clearLiveSessionState(sessionId);
    return this.toSessionSnapshot(updated, user);
  }

  async getLiveSessionState(
    user: AuthenticatedUser,
    sessionId: string,
    consumeInputs = false,
    includeFrame = true,
  ): Promise<LiveSessionStateSnapshot> {
    const session = await this.assertLiveSessionAccess(user, sessionId);
    const state = this.getOrCreateLiveState(session.id);

    if (
      state.laserPointer &&
      Date.now() - state.laserPointer.updatedAt > 8_000
    ) {
      state.laserPointer = null;
    }

    const isOwnerRequester =
      user.roles.includes('REQUESTER') && session.requesterId === user.id;
    const canReceiveInputs =
      isOwnerRequester &&
      session.status === 'IN_PROGRESS' &&
      state.streaming &&
      state.remoteControlEnabled;

    let pendingInputs: RemoteInputCommand[] = [];
    if (isOwnerRequester && consumeInputs) {
      if (canReceiveInputs) {
        const cutoff = Date.now() - RemoteSupportService.POINTER_MAX_AGE_MS;
        pendingInputs = state.pendingInputs.filter(
          (input) => input.kind !== 'MOVE' || input.createdAt >= cutoff,
        );
        state.pendingInputs = [];
      } else {
        state.pendingInputs = [];
      }
    } else if (canReceiveInputs) {
      pendingInputs = state.pendingInputs;
    }

    return {
      ...state,
      frameDataUrl: includeFrame ? state.frameDataUrl : null,
      pendingInputs,
    };
  }

  async updateLiveControlSettings(
    user: AuthenticatedUser,
    sessionId: string,
    dto: UpdateLiveControlSettingsDto,
  ): Promise<LiveSessionStateSnapshot> {
    this.requireRequester(user);
    const session = await this.assertLiveSessionAccess(user, sessionId);

    if (session.requesterId !== user.id) {
      throw new ForbiddenException(
        'Only the ticket Requester can grant or revoke live access',
      );
    }

    const state = this.getOrCreateLiveState(session.id);
    if (
      dto.remoteControlEnabled === true &&
      (session.status !== 'IN_PROGRESS' || !state.streaming)
    ) {
      throw new ConflictException(
        'Start the session and share the screen before granting remote control',
      );
    }

    const wasStreaming = state.streaming;
    const hadRemoteControl = state.remoteControlEnabled;
    const revision = this.liveRevocations.get(state) ?? 0;
    const stoppingStream = dto.streaming === false && wasStreaming;
    const revokingControl =
      (dto.remoteControlEnabled === false && hadRemoteControl) ||
      (stoppingStream && hadRemoteControl);

    if (dto.streaming === false || dto.remoteControlEnabled === false) {
      this.liveRevocations.set(state, revision + 1);
    }
    if (stoppingStream) {
      state.streaming = false;
      state.frameDataUrl = null;
      state.frameUpdatedAt = null;
      state.laserPointer = null;
      state.webrtc = this.emptyWebRtcState(state.webrtc.offerGeneration + 1);
    }
    if (revokingControl) {
      state.remoteControlEnabled = false;
      state.pendingInputs = [];
      this.inputRateLimits.delete(session.id);
    }

    if (stoppingStream) {
      await this.writeLiveAudit(
        session,
        user,
        'REMOTE_SCREEN_SHARING_STOPPED',
        { streaming: true, remoteControlEnabled: hadRemoteControl },
        { streaming: false, remoteControlEnabled: false },
        'Requester stopped screen sharing',
      );
    }
    if (revokingControl) {
      await this.writeLiveAudit(
        session,
        user,
        'REMOTE_CONTROL_REVOKED',
        { streaming: wasStreaming, remoteControlEnabled: true },
        { streaming: state.streaming, remoteControlEnabled: false },
        'Requester revoked remote control',
      );
    }

    if (dto.streaming === true && !wasStreaming) {
      await this.writeLiveAudit(
        session,
        user,
        'REMOTE_SCREEN_SHARING_STARTED',
        { streaming: false, remoteControlEnabled: false },
        { streaming: true, remoteControlEnabled: false },
        'Requester started screen sharing',
      );
      if (this.liveSessions.get(session.id) === state &&
          (this.liveRevocations.get(state) ?? 0) === revision) {
        state.streaming = true;
      }
    }

    if (dto.remoteControlEnabled === true && !hadRemoteControl) {
      await this.writeLiveAudit(
        session,
        user,
        'REMOTE_CONTROL_GRANTED',
        { streaming: true, remoteControlEnabled: false },
        { streaming: true, remoteControlEnabled: true },
        'Requester granted remote control',
      );
      if (this.liveSessions.get(session.id) === state && state.streaming &&
          (this.liveRevocations.get(state) ?? 0) === revision) {
        state.remoteControlEnabled = true;
      }
    }

    if (this.liveSessions.get(session.id) !== state) {
      throw new ConflictException({
        statusCode: 409,
        code: 'REMOTE_SESSION_ENDED',
        message: 'Phiên hỗ trợ không còn khả dụng.',
      });
    }
    return state;
  }

  async pushLiveFrame(
    user: AuthenticatedUser,
    sessionId: string,
    dto: PushLiveFrameDto,
  ): Promise<{ ok: true; frameUpdatedAt: number }> {
    this.requireRequester(user);
    const session = await this.assertLiveSessionAccess(user, sessionId);

    if (session.requesterId !== user.id) {
      throw new ForbiddenException(
        'Only the ticket Requester can stream their screen to this session',
      );
    }

    const state = this.getOrCreateLiveState(session.id);
    const nowMs = Date.now();
    if (!state.streaming) {
      throw new ConflictException(
        'Requester must grant browser screen sharing first',
      );
    }
    state.frameDataUrl = dto.frameDataUrl;
    state.frameWidth = dto.width;
    state.frameHeight = dto.height;
    state.frameUpdatedAt = nowMs;

    return { ok: true, frameUpdatedAt: nowMs };
  }

  async sendRemoteInput(
    user: AuthenticatedUser,
    sessionId: string,
    dto: SendRemoteInputDto,
  ): Promise<{ event: RemoteInputEventRecord }> {
    this.requireTechnician(user);
    const session = await this.assertLiveSessionAccess(user, sessionId);

    if (session.technicianId !== user.id) {
      throw new ForbiddenException(
        'Only the assigned Technician of this session can send remote interaction events',
      );
    }

    const state = this.getOrCreateLiveState(session.id);
    const nowMs = Date.now();
    if (session.status !== 'IN_PROGRESS') {
      throw new ConflictException(
        'Remote input requires an IN_PROGRESS session',
      );
    }
    if (!state.streaming) {
      throw new ConflictException('Requester is not sharing their screen');
    }

    if (dto.kind === 'LASER') {
      if (dto.xRatio === undefined || dto.yRatio === undefined) {
        throw new BadRequestException(
          'LASER input requires xRatio and yRatio',
        );
      }
      state.laserPointer = {
        xRatio: dto.xRatio,
        yRatio: dto.yRatio,
        kind: dto.kind,
        actorName: user.fullName,
        updatedAt: nowMs,
      };
    }

    if (dto.kind !== 'LASER' && !state.remoteControlEnabled) {
      throw new ConflictException(
        'Requester has not enabled remote control for this session',
      );
    }

    const rateLimit = this.inputRateLimits.get(session.id);
    if (!rateLimit || nowMs - rateLimit.windowStartedAt >= 1000) {
      this.inputRateLimits.set(session.id, {
        windowStartedAt: nowMs,
        count: 1,
      });
    } else if (
      rateLimit.count >= RemoteSupportService.INPUTS_PER_SECOND_LIMIT
    ) {
      throw new HttpException(
        'Remote input rate limit exceeded',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    } else {
      rateLimit.count += 1;
    }

    const replaceMove = dto.kind === 'MOVE' && state.pendingInputs.at(-1)?.kind === 'MOVE';
    if (
      dto.kind !== 'LASER' &&
      !replaceMove &&
      state.pendingInputs.length >= RemoteSupportService.PENDING_INPUTS_LIMIT
    ) {
      throw new HttpException(
        'Remote input queue is full; try again shortly',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const eventRecord: RemoteInputEventRecord = {
      id: randomUUID(),
      kind: dto.kind,
      xRatio: dto.xRatio,
      yRatio: dto.yRatio,
      ...(dto.button ? { button: dto.button } : {}),
      ...(dto.scrollX !== undefined ? { scrollX: dto.scrollX } : {}),
      ...(dto.scrollY !== undefined ? { scrollY: dto.scrollY } : {}),
      ...(dto.key ? { key: dto.key } : {}),
      ...(dto.text !== undefined ? { textLength: dto.text.length } : {}),
      actorName: user.fullName,
      executedOnOs: false,
      createdAt: nowMs,
    };

    state.recentInputs = [...state.recentInputs, eventRecord].slice(-100);
    if (dto.kind !== 'LASER') {
      const { executedOnOs: _executedOnOs, ...command } = eventRecord;
      if (replaceMove) state.pendingInputs.pop();
      state.pendingInputs.push({
        ...command,
        ...(dto.text !== undefined ? { text: dto.text } : {}),
      });
    }

    return { event: eventRecord };
  }

  async exchangeWebRtcSignal(
    user: AuthenticatedUser,
    sessionId: string,
    dto: WebRtcSignalDto,
  ): Promise<WebRtcSignalSnapshot> {
    const session = await this.assertLiveSessionAccess(user, sessionId);
    const state = this.getOrCreateLiveState(session.id);

    const isOwnerRequester =
      user.roles.includes('REQUESTER') && session.requesterId === user.id;
    const isOwnerTechnician =
      user.roles.includes('TECHNICIAN') && session.technicianId === user.id;

    if (!isOwnerRequester && !isOwnerTechnician) {
      throw new ForbiddenException(
        'Only the session Requester or assigned Technician can exchange WebRTC signaling',
      );
    }

    if (session.status !== 'IN_PROGRESS' || !state.streaming) {
      throw new ConflictException(
        'WebRTC signaling requires an active session with screen sharing enabled',
      );
    }

    if (dto.sdpOffer && !isOwnerRequester) {
      throw new ForbiddenException(
        'Only the screen-sharing Requester can publish a WebRTC SDP Offer',
      );
    }
    if (dto.sdpAnswer && !isOwnerTechnician) {
      throw new ForbiddenException(
        'Only the assigned Technician can publish a WebRTC SDP Answer',
      );
    }
    if (dto.offerGeneration !== undefined && dto.offerGeneration !== state.webrtc.offerGeneration) {
      // An authorized callback from a discarded peer must not touch the new offer.
      return state.webrtc;
    }
    if (dto.sdpOffer) {
      state.webrtc = {
        offerGeneration: state.webrtc.offerGeneration + 1,
        sdpOffer: dto.sdpOffer,
        sdpAnswer: null,
        requesterIceCandidates: [],
        technicianIceCandidates: [],
        p2pConnected: false,
        renegotiateRequested: false,
      };
    }

    if (dto.sdpAnswer) {
      state.webrtc.sdpAnswer = dto.sdpAnswer;
    }

    if (dto.iceCandidate) {
      if (isOwnerRequester) {
        state.webrtc.requesterIceCandidates = [
          ...state.webrtc.requesterIceCandidates,
          dto.iceCandidate,
        ].slice(-40);
      } else if (isOwnerTechnician) {
        state.webrtc.technicianIceCandidates = [
          ...state.webrtc.technicianIceCandidates,
          dto.iceCandidate,
        ].slice(-40);
      }
    }

    if (dto.p2pConnected !== undefined) {
      state.webrtc.p2pConnected = dto.p2pConnected;
    }

    if (dto.requestRenegotiate && isOwnerTechnician) {
      state.webrtc.renegotiateRequested = true;
    }

    return state.webrtc;
  }

  private getOrCreateLiveState(sessionId: string): LiveSessionStateSnapshot {
    const existing = this.liveSessions.get(sessionId);
    if (existing) {
      return existing;
    }

    const initial: LiveSessionStateSnapshot = {
      sessionId,
      streaming: false,
      remoteControlEnabled: false,
      frameDataUrl: null,
      frameWidth: 1280,
      frameHeight: 720,
      frameUpdatedAt: null,
      laserPointer: null,
      webrtc: {
        offerGeneration: 0,
        sdpOffer: null,
        sdpAnswer: null,
        requesterIceCandidates: [],
        technicianIceCandidates: [],
        p2pConnected: false,
        renegotiateRequested: false,
      },
      recentInputs: [],
      pendingInputs: [],
    };
    this.liveSessions.set(sessionId, initial);
    return initial;
  }

  private emptyWebRtcState(offerGeneration: number): WebRtcSignalSnapshot {
    return {
      offerGeneration,
      sdpOffer: null,
      sdpAnswer: null,
      requesterIceCandidates: [],
      technicianIceCandidates: [],
      p2pConnected: false,
      renegotiateRequested: false,
    };
  }

  private clearLiveSessionState(sessionId: string): void {
    this.liveSessions.delete(sessionId);
    this.inputRateLimits.delete(sessionId);
  }

  private async writeLiveAudit(
    session: { id: string; ticketId: string },
    actor: AuthenticatedUser,
    action:
      | 'REMOTE_SCREEN_SHARING_STARTED'
      | 'REMOTE_SCREEN_SHARING_STOPPED'
      | 'REMOTE_CONTROL_GRANTED'
      | 'REMOTE_CONTROL_REVOKED',
    before: { streaming: boolean; remoteControlEnabled: boolean },
    after: { streaming: boolean; remoteControlEnabled: boolean },
    reason: string,
  ): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        actorId: actor.id,
        ticketId: session.ticketId,
        action,
        entityType: 'REMOTE_SUPPORT_SESSION',
        entityId: session.id,
        reason,
        beforeJson: JSON.stringify(before),
        afterJson: JSON.stringify(after),
      },
    });
  }

  private async assertLiveSessionAccess(
    user: AuthenticatedUser,
    sessionId: string,
  ) {
    await this.expireStaleApprovedSessions(new Date());
    const session = await this.prisma.remoteSupportSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        ticketId: true,
        requesterId: true,
        technicianId: true,
        status: true,
        approvalExpiresAt: true,
        ticket: { select: { assigneeId: true, status: true } },
        device: {
          select: {
            id: true,
            active: true,
            verificationStatus: true,
          },
        },
      },
    });

    if (!session) {
      throw new NotFoundException('Remote support session not found');
    }

    // Supervisor may inspect session metadata, never raw frames or signaling.
    // Only the requester and the ticket-assigned technician can read live data.
    const canAccess =
      (user.roles.includes('REQUESTER') && session.requesterId === user.id) ||
      (user.roles.includes('TECHNICIAN') &&
        session.technicianId === user.id &&
        session.ticket.assigneeId === user.id);

    if (!canAccess) {
      throw new ForbiddenException(
        'You do not have access to this live remote support session',
      );
    }

    if (session.status !== 'APPROVED' && session.status !== 'IN_PROGRESS') {
      this.clearLiveSessionState(session.id);
      throw new ConflictException({
        statusCode: 409,
        code: 'REMOTE_SESSION_ENDED',
        message: 'Phiên hỗ trợ đã kết thúc.',
      });
    }

    if (
      session.ticket?.status &&
      !['ASSIGNED', 'IN_PROGRESS', 'WAITING_REQUESTER'].includes(
        session.ticket.status,
      )
    ) {
      this.clearLiveSessionState(session.id);
      throw new ConflictException(
        'Ticket is no longer open for live remote support',
      );
    }

    if (!session.device.active || session.device.verificationStatus !== 'VERIFIED') {
      this.clearLiveSessionState(session.id);
      throw new ConflictException(
        'The registered device is inactive or is no longer verified',
      );
    }

    return session;
  }

  async listSessions(
    user: AuthenticatedUser,
    query: RemoteSessionsQueryDto,
    now = new Date(),
  ) {
    this.requireTicketRole(user);

    await this.expireStaleApprovedSessions(now, query.ticketId);

    const where: Prisma.RemoteSupportSessionWhereInput = {};
    if (query.ticketId) {
      where.ticketId = query.ticketId;
    }
    if (query.status) {
      where.status = query.status;
    }

    if (!user.roles.includes('SUPERVISOR')) {
      const scopes: Prisma.RemoteSupportSessionWhereInput[] = [];
      if (user.roles.includes('REQUESTER')) {
        scopes.push({ requesterId: user.id });
      }
      if (user.roles.includes('TECHNICIAN')) {
        scopes.push({ technicianId: user.id });
      }
      if (scopes.length === 1) {
        Object.assign(where, scopes[0]);
      } else {
        where.OR = scopes;
      }
    }

    const [sessions, total] = await Promise.all([
      this.prisma.remoteSupportSession.findMany({
        where,
        include: {
          ticket: {
            select: { id: true, code: true, title: true, assigneeId: true },
          },
          device: true,
          requester: { select: { id: true, fullName: true, email: true } },
          technician: { select: { id: true, fullName: true, email: true } },
        },
        orderBy: { requestedAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.remoteSupportSession.count({ where }),
    ]);

    return {
      sessions: sessions.map((s) => this.toSessionSnapshot(s, user)),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  /* =========================================================================
     3. NOTIFICATIONS FOR CURRENT USER
  ========================================================================= */

  async listMyNotifications(
    user: AuthenticatedUser,
    query: NotificationsQueryDto,
  ) {
    const where: Prisma.NotificationWhereInput = {
      userId: user.id,
      ...(query.unreadOnly ? { readAt: null } : {}),
    };

    const [notifications, unreadCount, total] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        include: {
          ticket: { select: { id: true, code: true, title: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.notification.count({
        where: { userId: user.id, readAt: null },
      }),
      this.prisma.notification.count({ where }),
    ]);

    return {
      notifications,
      unreadCount,
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async markNotificationRead(
    user: AuthenticatedUser,
    notificationId: string,
    now = new Date(),
  ) {
    const existing = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId: user.id },
    });

    if (!existing) {
      throw new NotFoundException('Notification not found');
    }

    if (existing.readAt) {
      return existing;
    }

    return this.prisma.notification.update({
      where: { id: notificationId },
      data: { readAt: now },
    });
  }

  async markAllNotificationsRead(user: AuthenticatedUser, now = new Date()) {
    const result = await this.prisma.notification.updateMany({
      where: { userId: user.id, readAt: null },
      data: { readAt: now },
    });
    return { updatedCount: result.count };
  }

  /* =========================================================================
     INTERNAL HELPERS
  ========================================================================= */

  private async expireStaleApprovedSessions(
    now: Date,
    ticketId?: string,
  ): Promise<void> {
    const expired = await this.prisma.remoteSupportSession.findMany({
      where: {
        status: 'APPROVED',
        approvalExpiresAt: { lte: now },
        ...(ticketId ? { ticketId } : {}),
      },
      select: { id: true, ticketId: true },
    });

    for (const item of expired) {
      await this.prisma.remoteSupportSession.updateMany({
        where: { id: item.id, status: 'APPROVED' },
        data: {
          status: 'CANCELLED',
          cancelReason: 'Thời hạn chấp thuận đã hết hạn (Approval TTL expired)',
          endedAt: now,
        },
      });
      this.clearLiveSessionState(item.id);
    }
  }

  private async hasActiveSessionForDevice(deviceId: string): Promise<boolean> {
    const count = await this.prisma.remoteSupportSession.count({
      where: {
        deviceId,
        status: { in: ACTIVE_SESSION_STATUSES },
      },
    });
    return count > 0;
  }

  private rethrowTransitionConflict(error: unknown): never {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === 'P2025'
    ) {
      throw new ConflictException('Session changed. Reload and try again');
    }
    throw error;
  }

  private toSessionSnapshot(
    session: {
      id: string;
      ticketId: string;
      deviceId: string;
      requesterId: string;
      technicianId: string;
      status: RemoteSessionStatus;
      requestNote: string | null;
      rejectionReason: string | null;
      cancelReason: string | null;
      resultSummary: string | null;
      requestedAt: Date;
      approvedAt: Date | null;
      approvalExpiresAt: Date | null;
      rejectedAt: Date | null;
      startedAt: Date | null;
      endedAt: Date | null;
      ticket: {
        id: string;
        code: string;
        title: string;
        assigneeId?: string | null;
      };
      device: {
        id: string;
        label: string;
        osName: string | null;
      };
      requester: { id: string; fullName: string; email?: string };
      technician: { id: string; fullName: string; email?: string };
    },
    _viewer: AuthenticatedUser,
  ): RemoteSessionSnapshot {
    return {
      id: session.id,
      ticketId: session.ticketId,
      ticketCode: session.ticket.code,
      ticketTitle: session.ticket.title,
      deviceId: session.deviceId,
      deviceLabel: session.device.label,
      deviceOsName: session.device.osName,
      requester: session.requester,
      technician: session.technician,
      status: session.status,
      requestNote: session.requestNote,
      rejectionReason: session.rejectionReason,
      cancelReason: session.cancelReason,
      resultSummary: session.resultSummary,
      requestedAt: session.requestedAt,
      approvedAt: session.approvedAt,
      approvalExpiresAt: session.approvalExpiresAt,
      rejectedAt: session.rejectedAt,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
    };
  }

  private requireRequester(user: AuthenticatedUser): void {
    if (!user.roles.includes('REQUESTER')) {
      throw new ForbiddenException('This action requires REQUESTER role');
    }
  }

  private requireTechnician(user: AuthenticatedUser): void {
    if (!user.roles.includes('TECHNICIAN')) {
      throw new ForbiddenException('This action requires TECHNICIAN role');
    }
  }

  private requireTicketRole(user: AuthenticatedUser): void {
    if (
      !user.roles.some((role) =>
        ['REQUESTER', 'TECHNICIAN', 'SUPERVISOR'].includes(role),
      )
    ) {
      throw new ForbiddenException(
        'Access requires REQUESTER, TECHNICIAN, or SUPERVISOR role',
      );
    }
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return Boolean(
      error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: string }).code === 'P2002',
    );
  }
}
