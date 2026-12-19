import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { assetDeviceLinkInclude, effectiveEndReason } from '../assets/asset-device-links.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { AssetHardwareSnapshot, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { snapshotInput } from './hardware.dto.js';

async function assetLink(db: Prisma.TransactionClient, assetId: string) {
  const asset = await db.asset.findFirst({
    where: { id: assetId, deletedAt: null, status: 'ASSIGNED' },
    select: {
      assetTag: true, name: true,
      assignments: { where: { returnedAt: null }, take: 2, select: { id: true, userId: true, assignedAt: true } },
    },
  });
  if (!asset || asset.assignments.length !== 1) return null;
  const assignment = asset.assignments[0];
  const link = await db.assetDeviceLink.findFirst({
    where: { assetId, assignmentId: assignment.id, endedAt: null },
    include: assetDeviceLinkInclude,
  });
  if (!link || await effectiveEndReason(db, link)) return null;
  return { asset, assignment, link };
}

function view(snapshot: AssetHardwareSnapshot, showHostname: boolean) {
  return {
    ...(showHostname ? { hostname: snapshot.hostname } : {}),
    osName: snapshot.osName, osVersion: snapshot.osVersion, cpuModel: snapshot.cpuModel,
    logicalCpus: snapshot.logicalCpus, ramBytes: snapshot.ramBytes?.toString() ?? null,
    capacityBytes: snapshot.capacityBytes?.toString() ?? null, freeBytes: snapshot.freeBytes?.toString() ?? null,
    manufacturer: snapshot.manufacturer, model: snapshot.model, receivedAt: snapshot.receivedAt,
  };
}

export async function ticketHardware(
  db: Prisma.TransactionClient, assetId: string, requesterId: string, createdAt: Date,
) {
  const current = await assetLink(db, assetId);
  if (!current || current.assignment.userId !== requesterId || current.assignment.assignedAt > createdAt) return null;
  const snapshot = await db.assetHardwareSnapshot.findUnique({ where: { linkId: current.link.id } });
  return snapshot ? view(snapshot, false) : null;
}

@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  private async targetFor(db: Prisma.TransactionClient, user: AuthenticatedUser, deviceId: string, lock: boolean) {
    if (!user.roles.includes('REQUESTER')) throw new ForbiddenException();
    const device = await db.userDevice.findFirst({ where: { id: deviceId, ownerId: user.id }, select: { id: true } });
    if (!device) throw new NotFoundException('Không tìm thấy thiết bị.');
    const candidate = await db.assetDeviceLink.findFirst({ where: { userDeviceId: deviceId, endedAt: null }, select: { assetId: true } });
    if (!candidate) throw new ConflictException('Thiết bị chưa có liên kết tài sản hợp lệ.');
    if (lock) {
      await db.$queryRaw`SELECT id FROM assets WHERE id = ${candidate.assetId}::uuid FOR UPDATE`;
      await db.$queryRaw`SELECT id FROM user_devices WHERE id = ${deviceId}::uuid FOR UPDATE`;
    }
    const current = await assetLink(db, candidate.assetId);
    if (!current || current.link.userDeviceId !== deviceId || current.assignment.userId !== user.id) {
      throw new ConflictException('Liên kết tài sản đã thay đổi hoặc không còn hiệu lực.');
    }
    return current;
  }

  async target(user: AuthenticatedUser, deviceId: string) {
    const { asset, link } = await this.targetFor(this.prisma, user, deviceId, false);
    const previous = await this.prisma.assetHardwareSnapshot.findUnique({
      where: { linkId: link.id }, select: { revision: true, receivedAt: true },
    });
    return { linkId: link.id, assetTag: asset.assetTag, assetName: asset.name,
      revision: previous?.revision ?? 0, lastSyncedAt: previous?.receivedAt ?? null };
  }

  async submit(user: AuthenticatedUser, deviceId: string, input: ReturnType<typeof snapshotInput>) {
    return this.prisma.$transaction(async (tx) => {
      const { link } = await this.targetFor(tx, user, deviceId, true);
      if (link.id !== input.linkId) throw new ConflictException('Liên kết tài sản đã thay đổi.');
      const previous = await tx.assetHardwareSnapshot.findUnique({ where: { linkId: link.id } });
      if (previous?.submissionId === input.submissionId) {
        const keys = Object.keys(input.hardware) as (keyof typeof input.hardware)[];
        if (previous.actorId !== user.id || previous.revision !== input.baseRevision + 1 ||
            keys.some((key) => previous[key] !== input.hardware[key])) {
          throw new ConflictException('Mã lần gửi đã được sử dụng.');
        }
        return { revision: previous.revision, receivedAt: previous.receivedAt };
      }
      if ((previous?.revision ?? 0) !== input.baseRevision) throw new ConflictException('Đã có cấu hình mới. Hãy đọc lại.');
      const update = {
        ...input.hardware, actorId: user.id, submissionId: input.submissionId,
        schemaVersion: input.schemaVersion, consentVersion: input.consentVersion,
        revision: input.baseRevision + 1, receivedAt: new Date(),
      };
      const saved = await tx.assetHardwareSnapshot.upsert({
        where: { linkId: link.id }, create: { ...update, linkId: link.id }, update,
        select: { revision: true, receivedAt: true },
      });
      await tx.auditLog.create({ data: {
        actorId: user.id, action: 'ASSET_HARDWARE_SYNCED', entityType: 'ASSET_DEVICE_LINK', entityId: link.id,
        afterJson: JSON.stringify({ revision: saved.revision, consentVersion: input.consentVersion }),
      } });
      return saved;
    });
  }

  async forAsset(user: AuthenticatedUser, assetId: string) {
    const staff = user.roles.some((role) => role === 'ADMIN' || role === 'SUPERVISOR');
    if (!staff && !user.roles.includes('REQUESTER')) throw new ForbiddenException();
    const asset = await this.prisma.asset.findFirst({
      where: { id: assetId, deletedAt: null,
        ...(!staff ? { assignments: { some: { userId: user.id, returnedAt: null } } } : {}),
      }, select: { id: true },
    });
    if (!asset) throw new NotFoundException();
    const current = await assetLink(this.prisma, assetId);
    const owner = user.roles.includes('REQUESTER') && current?.assignment.userId === user.id;
    if (!current || (!staff && !owner)) return null;
    const snapshot = await this.prisma.assetHardwareSnapshot.findUnique({ where: { linkId: current.link.id } });
    return snapshot ? view(snapshot, owner || user.roles.includes('ADMIN')) : null;
  }
}
