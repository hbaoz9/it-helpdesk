import { createHash } from 'node:crypto';
import type {
  AssetDeviceLinkEndReason,
  DeviceVerificationStatus,
  Prisma,
} from '../generated/prisma/client.js';

export const assetDeviceLinkInclude = {
  userDevice: {
    select: {
      id: true,
      label: true,
      ownerId: true,
      active: true,
      verificationStatus: true,
    },
  },
  assignment: { select: { userId: true, returnedAt: true } },
  confirmedBy: { select: { id: true, fullName: true } },
} satisfies Prisma.AssetDeviceLinkInclude;

type Link = Prisma.AssetDeviceLinkGetPayload<{
  include: typeof assetDeviceLinkInclude;
}>;
type DeviceState = {
  active: boolean;
  verificationStatus: DeviceVerificationStatus;
};

export function deviceEndReason(
  device: DeviceState,
): AssetDeviceLinkEndReason | null {
  if (!device.active) return 'DEVICE_DISABLED';
  if (device.verificationStatus !== 'VERIFIED') return 'VERIFICATION_LOST';
  return null;
}

// Security mutations already write these audits in the same transaction as
// the UserDevice update. Inventory consumes them but is never called by those
// mutations, so inventory failures cannot roll back revocation/deactivation.
export async function deviceInvalidationDigest(
  tx: Prisma.TransactionClient,
  deviceId: string,
) {
  const events = await tx.auditLog.findMany({
    where: {
      entityType: 'USER_DEVICE',
      entityId: deviceId,
      action: {
        in: [
          'DEVICE_UPDATED',
          'DEVICE_VERIFICATION_UPDATED',
          'ADMIN_DEVICE_UPDATED',
        ],
      },
    },
    orderBy: { id: 'asc' },
    select: { id: true, afterJson: true },
  });
  const hash = createHash('sha256');
  for (const event of events) {
    let state: unknown;
    try {
      state = event.afterJson ? (JSON.parse(event.afterJson) as unknown) : null;
    } catch {
      state = null;
    }
    if (
      !state ||
      typeof state !== 'object' ||
      (!('active' in state) && !('verificationStatus' in state)) ||
      ('active' in state && state.active !== true) ||
      ('verificationStatus' in state && state.verificationStatus !== 'VERIFIED')
    ) {
      hash.update(event.id);
    }
  }
  return hash.digest('hex');
}

export async function effectiveEndReason(
  tx: Prisma.TransactionClient,
  link: Link,
) {
  if (link.endedAt) return link.endReason;
  if (
    link.assignment.returnedAt ||
    link.userDevice.ownerId !== link.assignment.userId
  ) {
    return 'ASSET_RETURNED' as const;
  }
  const reason = deviceEndReason(link.userDevice);
  if (reason) return reason;
  const digest = await deviceInvalidationDigest(tx, link.userDeviceId);
  return digest === link.deviceInvalidationDigest
    ? null
    : ('DEVICE_ELIGIBILITY_CHANGED' as const);
}

export function toAssetDeviceLink(
  link: Link,
  effectiveReason: AssetDeviceLinkEndReason | null,
) {
  return {
    id: link.id,
    assignmentId: link.assignmentId,
    status:
      link.endedAt || effectiveReason
        ? ('ENDED' as const)
        : ('LINKED' as const),
    device: { id: link.userDevice.id, label: link.userDevice.label },
    confirmedAt: link.confirmedAt,
    confirmedBy: link.confirmedBy,
    endedAt: link.endedAt,
    endReason: effectiveReason,
  };
}

export async function endAssetDeviceLink(
  tx: Prisma.TransactionClient,
  link: Pick<
    Link,
    'id' | 'assetId' | 'assignmentId' | 'userDeviceId' | 'confirmedAt'
  >,
  reason: AssetDeviceLinkEndReason,
  actorId: string | null,
  at: Date,
) {
  const endedAt = at < link.confirmedAt ? link.confirmedAt : at;
  const changed = await tx.assetDeviceLink.updateMany({
    where: { id: link.id, endedAt: null },
    data: { endReason: reason, endedById: actorId, endedAt },
  });
  if (changed.count === 1) {
    await tx.auditLog.create({
      data: {
        actorId,
        action: 'ASSET_DEVICE_LINK_ENDED',
        entityType: 'ASSET_DEVICE_LINK',
        entityId: link.id,
        reason,
        afterJson: JSON.stringify({
          assetId: link.assetId,
          assignmentId: link.assignmentId,
          userDeviceId: link.userDeviceId,
          endedAt,
        }),
        createdAt: endedAt,
      },
    });
  }
}
