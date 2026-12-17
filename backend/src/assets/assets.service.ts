import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma, type AssetCondition, type AssetStatus } from '../generated/prisma/client.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { requesterTicketAssetScope } from './ticket-asset-scope.js';
import { recentIncidentWindow, warrantyAttention, warrantyWindow } from './asset-attention.js';
import {
  assetDeviceLinkInclude,
  deviceEndReason,
  deviceInvalidationDigest,
  effectiveEndReason,
  endAssetDeviceLink,
  toAssetDeviceLink,
} from './asset-device-links.js';
import type {
  AssetCategoryDto,
  AssetQueryDto,
  AssetRecordsQueryDto,
  AssetStatusDto,
  AssignAssetDto,
  ConfirmAssetDeviceLinkDto,
  CreateAssetDto,
  CreateMaintenanceDto,
  ReturnAssetDto,
  UpdateAssetCategoryDto,
  UpdateAssetDto,
  UpdateMaintenanceDto,
} from './dto/asset.dto.js';

const ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ASSIGNABLE_CONDITIONS: readonly AssetCondition[] = ['NEW', 'GOOD', 'FAIR'];
const ACTIVE_MAINTENANCE = { where: { status: 'IN_PROGRESS' as const }, select: { id: true }, take: 1 };

@Injectable()
export class AssetsService {
  constructor(private readonly prisma: PrismaService) {}

  async dashboard(user: AuthenticatedUser) {
    this.requireAnyRole(user, ['TECHNICIAN', 'SUPERVISOR', 'ADMIN']);
    const now = new Date();
    const { start: warrantyStart, end: warrantyWindowEnd } = warrantyWindow(now);
    const [
      total,
      grouped,
      activeAssignments,
      maintenanceCount,
      categoryCount,
      categories,
      poorCondition,
      damagedCondition,
      lostAssets,
      overdueMaintenance,
      expiredWarranties,
      expiringWarranties,
      warrantyItems,
    ] = await Promise.all([
      this.prisma.asset.count({ where: { deletedAt: null } }),
      this.prisma.asset.groupBy({
        by: ['status'],
        where: { deletedAt: null },
        _count: { _all: true },
      }),
      this.prisma.assetAssignment.count({ where: { returnedAt: null } }),
      this.prisma.assetMaintenance.count({
        where: { status: { in: ['SCHEDULED', 'IN_PROGRESS'] } },
      }),
      this.prisma.assetCategory.count({ where: { active: true } }),
      this.prisma.assetCategory.findMany({
        where: { active: true },
        select: {
          id: true,
          name: true,
          _count: { select: { assets: { where: { deletedAt: null } } } },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.asset.count({
        where: { deletedAt: null, condition: 'POOR' },
      }),
      this.prisma.asset.count({
        where: { deletedAt: null, condition: 'DAMAGED' },
      }),
      this.prisma.asset.count({ where: { deletedAt: null, status: 'LOST' } }),
      this.prisma.assetMaintenance.count({
        where: {
          status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
          scheduledAt: { lt: now },
        },
      }),
      this.prisma.asset.count({
        where: { deletedAt: null, warrantyExpires: { lt: warrantyStart } },
      }),
      this.prisma.asset.count({
        where: {
          deletedAt: null,
          warrantyExpires: { gte: warrantyStart, lte: warrantyWindowEnd },
        },
      }),
      this.prisma.asset.findMany({
        where: {
          deletedAt: null,
          warrantyExpires: { gte: warrantyStart, lte: warrantyWindowEnd },
        },
        select: {
          id: true,
          assetTag: true,
          name: true,
          warrantyExpires: true,
          category: { select: { id: true, name: true } },
        },
        orderBy: { warrantyExpires: 'asc' },
        take: 10,
      }),
    ]);
    return {
      total,
      byStatus: Object.fromEntries(
        grouped.map((row) => [row.status, row._count._all]),
      ),
      activeAssignments,
      activeMaintenance: maintenanceCount,
      activeCategories: categoryCount,
      categoryCounts: categories.map((category) => ({
        id: category.id,
        name: category.name,
        count: category._count.assets,
      })),
      attention: {
        poorCondition: poorCondition,
        damagedCondition: damagedCondition,
        lostAssets,
        overdueMaintenance,
      },
      warranty: {
        expired: expiredWarranties,
        expiringWithin30Days: expiringWarranties,
        items: warrantyItems,
      },
    };
  }

  async categories(user: AuthenticatedUser) {
    const includeInactive = user.roles.includes('ADMIN');
    return this.prisma.assetCategory.findMany({
      where: includeInactive ? undefined : { active: true },
      orderBy: { name: 'asc' },
      include: includeInactive
        ? { _count: { select: { assets: true } } }
        : undefined,
    });
  }

  async createCategory(user: AuthenticatedUser, dto: AssetCategoryDto) {
    this.requireAdmin(user);
    try {
      return await this.prisma.assetCategory.create({
        data: {
          name: dto.name,
          description: dto.description,
          active: dto.active ?? true,
        },
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException(
          'An asset category with this name already exists',
        );
      }
      throw error;
    }
  }

  async updateCategory(
    user: AuthenticatedUser,
    id: string,
    dto: UpdateAssetCategoryDto,
  ) {
    this.requireAdmin(user);
    this.assertId(id);
    await this.requireCategory(id);
    try {
      return await this.prisma.assetCategory.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.description !== undefined
            ? { description: dto.description }
            : {}),
          ...(dto.active !== undefined ? { active: dto.active } : {}),
        },
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException(
          'An asset category with this name already exists',
        );
      }
      throw error;
    }
  }

  async deleteCategory(user: AuthenticatedUser, id: string) {
    this.requireAdmin(user);
    this.assertId(id);
    await this.requireCategory(id);
    if (await this.prisma.asset.count({ where: { categoryId: id } })) {
      throw new ConflictException(
        'Cannot delete a category that contains assets',
      );
    }
    return this.prisma.assetCategory.delete({ where: { id } });
  }

  async findAll(user: AuthenticatedUser, query: AssetQueryDto) {
    this.requireAnyRole(user, ['TECHNICIAN', 'SUPERVISOR', 'ADMIN']);
    const where: Prisma.AssetWhereInput = {
      deletedAt: null,
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { assetTag: { contains: query.search, mode: 'insensitive' } },
              { name: { contains: query.search, mode: 'insensitive' } },
              { serialNumber: { contains: query.search, mode: 'insensitive' } },
              { manufacturer: { contains: query.search, mode: 'insensitive' } },
              { model: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.asset.findMany({
        where,
        include: this.assetListInclude(),
        orderBy: [{ updatedAt: 'desc' }, { assetTag: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.asset.count({ where }),
    ]);
    return { items, total, page: query.page, limit: query.limit };
  }

  async findOne(user: AuthenticatedUser, id: string) {
    this.requireAnyRole(user, ['TECHNICIAN', 'SUPERVISOR', 'ADMIN']);
    this.assertId(id);
    const asset = await this.prisma.asset.findFirst({
      where: { id, deletedAt: null },
      include: {
        category: true,
        maintenance: ACTIVE_MAINTENANCE,
        assignments: {
          where: { returnedAt: null },
          take: 1,
          orderBy: { assignedAt: 'desc' },
          include: {
            user: { select: { id: true, fullName: true, email: true } },
          },
        },
        _count: {
          select: { assignments: true, maintenance: true, tickets: true },
        },
      },
    });
    if (!asset) throw new NotFoundException('Asset not found');
    const now = new Date();
    const recentIncidentCount = await this.prisma.ticket.count({
      where: {
        assetId: id,
        type: 'INCIDENT',
        status: { not: 'REJECTED' },
        createdAt: recentIncidentWindow(now),
      },
    });
    return {
      ...asset,
      recentIncidentCount,
      warrantyAttention: warrantyAttention(asset.warrantyExpires, now),
    };
  }

  async create(user: AuthenticatedUser, dto: CreateAssetDto) {
    this.requireAdmin(user);
    await this.requireActiveCategory(dto.categoryId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const asset = await tx.asset.create({
          data: {
            assetTag:
              dto.assetTag ?? `AST-${randomUUID().slice(0, 8).toUpperCase()}`,
            name: dto.name,
            sharedReportable: dto.sharedReportable ?? false,
            categoryId: dto.categoryId,
            manufacturer: dto.manufacturer,
            model: dto.model,
            serialNumber: dto.serialNumber,
            condition: dto.condition,
            purchaseDate: dto.purchaseDate,
            purchaseCost: dto.purchaseCost,
            warrantyExpires: dto.warrantyExpires,
            location: dto.location,
            notes: dto.notes,
          },
          include: { category: true },
        });
        await tx.assetHistory.create({
          data: {
            assetId: asset.id,
            actorId: user.id,
            action: 'CREATED',
            details: { assetTag: asset.assetTag, name: asset.name },
          },
        });
        return asset;
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException(
          'Asset tag or serial number is already in use',
        );
      }
      throw error;
    }
  }

  async update(user: AuthenticatedUser, id: string, dto: UpdateAssetDto) {
    this.requireAdmin(user);
    this.assertId(id);
    await this.requireAsset(id);
    if (dto.categoryId) await this.requireActiveCategory(dto.categoryId);
    const data: Prisma.AssetUncheckedUpdateInput = {
      ...(dto.assetTag !== undefined ? { assetTag: dto.assetTag } : {}),
      ...(dto.name !== undefined ? { name: dto.name } : {}),
      ...(dto.sharedReportable !== undefined ? { sharedReportable: dto.sharedReportable } : {}),
      ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
      ...(dto.manufacturer !== undefined
        ? { manufacturer: dto.manufacturer }
        : {}),
      ...(dto.model !== undefined ? { model: dto.model } : {}),
      ...(dto.serialNumber !== undefined
        ? { serialNumber: dto.serialNumber }
        : {}),
      ...(dto.condition !== undefined ? { condition: dto.condition } : {}),
      ...(dto.purchaseDate !== undefined
        ? { purchaseDate: dto.purchaseDate }
        : {}),
      ...(dto.purchaseCost !== undefined
        ? { purchaseCost: dto.purchaseCost }
        : {}),
      ...(dto.warrantyExpires !== undefined
        ? { warrantyExpires: dto.warrantyExpires }
        : {}),
      ...(dto.location !== undefined ? { location: dto.location } : {}),
      ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
    };
    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        const asset = await tx.asset.update({
          where: { id },
          data,
          include: { category: true },
        });
        await tx.assetHistory.create({
          data: {
            assetId: id,
            actorId: user.id,
            action: 'UPDATED',
            details: { changedFields: Object.keys(data) },
          },
        });
        return asset;
      });
      return updated;
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException(
          'Asset tag or serial number is already in use',
        );
      }
      throw error;
    }
  }

  async remove(user: AuthenticatedUser, id: string) {
    this.requireAdmin(user);
    this.assertId(id);
    return this.prisma.$transaction(async (tx) => {
      const asset = await this.lockAsset(tx, id);
      const assignments = await tx.assetAssignment.count({ where: { assetId: id } });
      const maintenance = await tx.assetMaintenance.count({ where: { assetId: id } });
      const tickets = await tx.ticket.count({ where: { assetId: id } });
      const meaningfulHistory = await tx.assetHistory.count({
        where: { assetId: id, action: { not: 'CREATED' } },
      });
      if (assignments || maintenance || tickets || meaningfulHistory) {
        throw new ConflictException('Asset has related records and cannot be removed');
      }
      const now = new Date();
      const removed = await tx.asset.update({
        where: { id },
        data: { deletedAt: now, status: 'RETIRED' },
      });
      await tx.assetHistory.create({
        data: {
          assetId: id,
          actorId: user.id,
          action: 'DELETED',
          details: { priorStatus: asset.status },
          createdAt: now,
        },
      });
      return removed;
    });
  }

  async setStatus(user: AuthenticatedUser, id: string, dto: AssetStatusDto) {
    this.requireAdmin(user);
    this.assertId(id);
    if (dto.status === 'ASSIGNED') {
      throw new BadRequestException(
        'Use the assignment endpoint to assign an asset',
      );
    }
    if (dto.status === 'UNDER_MAINTENANCE') {
      throw new BadRequestException('Start a maintenance record to change the asset to under maintenance');
    }
    return this.prisma.$transaction(async (tx) => {
      const asset = await this.lockAsset(tx, id);
      const activeAssignment = await tx.assetAssignment.findFirst({
        where: { assetId: id, returnedAt: null },
        select: { id: true },
      });
      if (activeAssignment) {
        throw new ConflictException('Return the assigned asset before changing its status');
      }
      const maintenance = await tx.assetMaintenance.findFirst({
        where: {
          assetId: id,
          status: dto.status === 'AVAILABLE' ? 'IN_PROGRESS' : { in: ['SCHEDULED', 'IN_PROGRESS'] },
        },
        select: { id: true },
      });
      if (maintenance) {
        throw new ConflictException('Complete or cancel maintenance before changing the asset status');
      }
      if (asset.status === dto.status) return tx.asset.findUnique({ where: { id } });
      const updated = await tx.asset.update({ where: { id }, data: { status: dto.status } });
      await tx.assetHistory.create({
        data: {
          assetId: id,
          actorId: user.id,
          action: 'STATUS_CHANGED',
          details: { from: asset.status, to: dto.status },
        },
      });
      return updated;
    });
  }

  async myAssigned(user: AuthenticatedUser) {
    this.requireRequester(user);
    return this.prisma.asset.findMany({
      where: {
        deletedAt: null,
        assignments: { some: { userId: user.id, returnedAt: null } },
      },
      include: {
        category: true,
        assignments: {
          where: { userId: user.id, returnedAt: null },
          orderBy: { assignedAt: 'desc' },
          take: 1,
          select: { id: true, assignedAt: true, notes: true },
        },
      },
      orderBy: { name: 'asc' },
    });
  }

  async searchForTicket(user: AuthenticatedUser, query: AssetQueryDto) {
    this.requireRequester(user);
    return this.prisma.asset.findMany({
      where: {
        ...requesterTicketAssetScope(user.id),
        ...(query.assetId ? { id: query.assetId } : {}),
        ...(query.search
          ? {
              AND: [{ OR: [
                { assetTag: { contains: query.search, mode: 'insensitive' } },
                { name: { contains: query.search, mode: 'insensitive' } },
                {
                  serialNumber: { contains: query.search, mode: 'insensitive' },
                },
              ] }],
            }
          : {}),
      },
      select: {
        id: true,
        assetTag: true,
        name: true,
        category: { select: { name: true } },
        location: true,
        status: true,
      },
      orderBy: { name: 'asc' },
      take: query.assetId ? 1 : 20,
    });
  }

  async assignments(user: AuthenticatedUser, id: string) {
    this.requireAnyRole(user, ['SUPERVISOR', 'ADMIN']);
    this.assertId(id);
    await this.requireAsset(id);
    return this.prisma.assetAssignment.findMany({
      where: { assetId: id },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        assignedBy: { select: { id: true, fullName: true } },
        returnedBy: { select: { id: true, fullName: true } },
      },
      orderBy: { assignedAt: 'desc' },
    });
  }

  async assignmentRecords(
    user: AuthenticatedUser,
    query: AssetRecordsQueryDto,
  ) {
    this.requireAnyRole(user, ['TECHNICIAN', 'SUPERVISOR', 'ADMIN']);
    const where: Prisma.AssetAssignmentWhereInput = {
      ...(query.assetId ? { assetId: query.assetId } : {}),
      ...(query.status === 'ACTIVE' ? { returnedAt: null } : {}),
      ...(query.status === 'RETURNED' ? { returnedAt: { not: null } } : {}),
      ...(query.dateFrom || query.dateTo
        ? {
            assignedAt: {
              ...(query.dateFrom ? { gte: query.dateFrom } : {}),
              ...(query.dateTo ? { lte: query.dateTo } : {}),
            },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              {
                asset: {
                  assetTag: { contains: query.search, mode: 'insensitive' },
                },
              },
              {
                asset: {
                  name: { contains: query.search, mode: 'insensitive' },
                },
              },
              {
                user: {
                  fullName: { contains: query.search, mode: 'insensitive' },
                },
              },
              {
                user: {
                  email: { contains: query.search, mode: 'insensitive' },
                },
              },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.assetAssignment.findMany({
        where,
        include: {
          asset: {
            select: {
              id: true,
              assetTag: true,
              name: true,
              category: { select: { name: true } },
            },
          },
          user: { select: { id: true, fullName: true, email: true } },
          assignedBy: { select: { id: true, fullName: true } },
          returnedBy: { select: { id: true, fullName: true } },
        },
        orderBy: { assignedAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.assetAssignment.count({ where }),
    ]);
    return { items, total, page: query.page, limit: query.limit };
  }

  async getDeviceLink(user: AuthenticatedUser, id: string) {
    this.requireAdmin(user);
    this.assertId(id);
    const asset = await this.requireAsset(id);
    const [assignment, latest] = await Promise.all([
      this.singleOpenAssignment(this.prisma, id, asset.status),
      this.latestDeviceLink(this.prisma, id),
    ]);
    const devices = assignment ? await this.prisma.userDevice.findMany({
      where: { ownerId: assignment.userId, active: true, verificationStatus: 'VERIFIED' },
      select: {
        id: true,
        label: true,
        osName: true,
        assetLinks: { where: { endedAt: null, assetId: { not: id } }, take: 1, include: assetDeviceLinkInclude },
      },
      orderBy: [{ label: 'asc' }, { id: 'asc' }],
    }) : [];
    const candidates = [];
    for (const { assetLinks: [otherLink], ...device } of devices) {
      if (!otherLink || await effectiveEndReason(this.prisma, otherLink)) candidates.push(device);
    }
    const reason = latest ? await effectiveEndReason(this.prisma, latest) : null;
    return {
      assignmentId: assignment?.id ?? null,
      candidates,
      link: latest ? toAssetDeviceLink(latest, reason) : null,
    };
  }

  async confirmDeviceLink(user: AuthenticatedUser, id: string, dto: ConfirmAssetDeviceLinkDto) {
    this.requireAdmin(user);
    this.assertId(id);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const asset = await this.lockAsset(tx, id);
        const assignment = await this.singleOpenAssignment(tx, id, asset.status);
        if (!assignment || dto.assignmentId !== assignment.id) {
          throw new ConflictException('Asset assignment changed or is not eligible for linking');
        }
        const latest = await this.latestDeviceLink(tx, id);
        const lockIds = new Set([dto.userDeviceId, ...(latest && !latest.endedAt ? [latest.userDeviceId] : [])]);
        // Asset first, then devices ordered by ID. Return only takes the Asset
        // lock; existing security updates only take a device row lock.
        await tx.$queryRaw`
          SELECT id FROM user_devices
          WHERE id IN (${Prisma.join(Array.from(lockIds, (deviceId) => Prisma.sql`${deviceId}::uuid`))})
          ORDER BY id FOR UPDATE
        `;
        const device = await tx.userDevice.findFirst({ where: { id: dto.userDeviceId, ownerId: assignment.userId } });
        if (!device) throw new NotFoundException('Device not found for the current recipient');
        if (deviceEndReason(device)) throw new ConflictException('Device must be active and verified');

        const openLinks = await tx.assetDeviceLink.findMany({
          where: { endedAt: null, OR: [{ assetId: id }, { userDeviceId: device.id }] },
          include: assetDeviceLinkInclude,
        });
        const now = new Date(Math.max(Date.now(), latest ? latest.confirmedAt.getTime() + 1 : 0));
        for (const link of openLinks) {
          const reason = await effectiveEndReason(tx, link);
          if (reason) {
            await endAssetDeviceLink(tx, link, reason, null, now);
          } else if (link.assignmentId === assignment.id && link.userDeviceId === device.id) {
            return toAssetDeviceLink(link, null);
          } else {
            throw new ConflictException('Asset or device already has an active link');
          }
        }
        if (dto.expectedLinkId !== (latest?.id ?? null)) {
          throw new ConflictException('Asset device link changed. Reload and confirm again');
        }
        const link = await tx.assetDeviceLink.create({
          data: {
            assetId: id,
            assignmentId: assignment.id,
            userDeviceId: device.id,
            confirmedById: user.id,
            confirmedAt: now,
            deviceInvalidationDigest: await deviceInvalidationDigest(tx, device.id),
          },
          include: assetDeviceLinkInclude,
        });
        await tx.auditLog.create({
          data: {
            actorId: user.id,
            action: 'ASSET_DEVICE_LINK_CONFIRMED',
            entityType: 'ASSET_DEVICE_LINK',
            entityId: link.id,
            afterJson: JSON.stringify({ assetId: id, assignmentId: assignment.id, userDeviceId: device.id }),
            createdAt: now,
          },
        });
        return toAssetDeviceLink(link, null);
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) throw new ConflictException('Asset or device already has an active link');
      throw error;
    }
  }

  async endDeviceLink(user: AuthenticatedUser, id: string, linkId: string) {
    this.requireAdmin(user);
    this.assertId(id);
    this.assertId(linkId);
    await this.prisma.$transaction(async (tx) => {
      await this.lockAsset(tx, id);
      const link = await tx.assetDeviceLink.findFirst({ where: { id: linkId, assetId: id }, include: assetDeviceLinkInclude });
      if (!link) throw new NotFoundException('Asset device link not found');
      if (link.endedAt) return;
      const reason = await effectiveEndReason(tx, link);
      await endAssetDeviceLink(tx, link, reason ?? 'MANUAL', user.id, new Date());
    });
  }

  private async latestDeviceLink(tx: Prisma.TransactionClient, assetId: string) {
    return tx.assetDeviceLink.findFirst({
      where: { assetId },
      orderBy: [{ confirmedAt: 'desc' }, { id: 'desc' }],
      include: assetDeviceLinkInclude,
    });
  }

  private async singleOpenAssignment(tx: Prisma.TransactionClient, assetId: string, status: AssetStatus) {
    if (status !== 'ASSIGNED') return null;
    const assignments = await tx.assetAssignment.findMany({
      where: { assetId, returnedAt: null },
      select: { id: true, userId: true },
      take: 2,
    });
    return assignments.length === 1 ? assignments[0] : null;
  }

  async assign(user: AuthenticatedUser, id: string, dto: AssignAssetDto) {
    this.requireAdmin(user);
    this.assertId(id);
    this.assertId(dto.userId);
    const recipient = await this.prisma.user.findFirst({
      where: {
        id: dto.userId,
        active: true,
        userRoles: { some: { role: { code: 'REQUESTER' } } },
      },
      select: { id: true },
    });
    if (!recipient)
      throw new BadRequestException('Assignment user must be an active requester');
    return this.prisma.$transaction(async (tx) => {
      const asset = await this.lockAsset(tx, id);
      if (asset.status !== 'AVAILABLE') {
        throw new ConflictException('Only available assets can be assigned');
      }
      if (
        !ASSIGNABLE_CONDITIONS.includes(asset.condition) ||
        (dto.conditionAtAssignment && !ASSIGNABLE_CONDITIONS.includes(dto.conditionAtAssignment))
      ) {
        throw new ConflictException('Asset condition requires inspection before assignment');
      }
      const assignmentInProgress = await tx.assetAssignment.findFirst({
        where: { assetId: id, returnedAt: null },
        select: { id: true },
      });
      if (assignmentInProgress) throw new ConflictException('Asset already has an active assignment');
      const maintenanceInProgress = await tx.assetMaintenance.findFirst({
        where: { assetId: id, status: 'IN_PROGRESS' },
        select: { id: true },
      });
      if (maintenanceInProgress) throw new ConflictException('Asset is undergoing maintenance');
      const changed = await tx.asset.updateMany({
        where: { id, status: 'AVAILABLE', deletedAt: null },
        data: { status: 'ASSIGNED' },
      });
      if (changed.count !== 1) {
        throw new ConflictException(
          'Asset status changed. Reload and try again',
        );
      }
      const assignment = await tx.assetAssignment.create({
        data: {
          assetId: id,
          userId: dto.userId,
          assignedById: user.id,
          notes: dto.notes,
          conditionAtAssignment: dto.conditionAtAssignment ?? asset.condition,
        },
        include: {
          user: { select: { id: true, fullName: true, email: true } },
        },
      });
      await tx.assetHistory.create({
        data: {
          assetId: id,
          actorId: user.id,
          action: 'ASSIGNED',
          details: { assignmentId: assignment.id, userId: dto.userId },
        },
      });
      return assignment;
    });
  }

  async returnAsset(user: AuthenticatedUser, id: string, dto: ReturnAssetDto) {
    this.requireAdmin(user);
    this.assertId(id);
    return this.prisma.$transaction(async (tx) => {
      const asset = await this.lockAsset(tx, id);
      const assignments = await tx.assetAssignment.findMany({
        where: { assetId: id, returnedAt: null },
        take: 2,
      });
      const [assignment] = assignments;
      if (!assignment) throw new ConflictException('Asset has no active assignment');
      if (assignments.length !== 1 || asset.status !== 'ASSIGNED') {
        throw new ConflictException('Asset assignment records require manual review before return');
      }
      if (dto.assignmentId && dto.assignmentId !== assignment.id) {
        throw new ConflictException('Asset assignment changed. Reload and try again');
      }
      const maintenance = await tx.assetMaintenance.findFirst({
        where: { assetId: id, status: 'IN_PROGRESS' },
        select: { id: true },
      });
      if (maintenance) throw new ConflictException('Active assignment and maintenance require manual review');
      const now = new Date();
      const changed = await tx.assetAssignment.updateMany({
        where: { id: assignment.id, returnedAt: null },
        data: {
          returnedAt: now,
          returnedById: user.id,
          returnNotes: dto.notes,
          conditionAtReturn: dto.conditionAtReturn,
        },
      });
      const assetChanged = await tx.asset.updateMany({
        where: { id, status: 'ASSIGNED', deletedAt: null },
        data: {
          status: 'AVAILABLE',
          condition: dto.conditionAtReturn,
        },
      });
      if (changed.count !== 1 || assetChanged.count !== 1) {
        throw new ConflictException('Assignment changed. Reload and try again');
      }
      const link = await tx.assetDeviceLink.findFirst({
        where: { assignmentId: assignment.id, assetId: id, endedAt: null },
      });
      if (link) await endAssetDeviceLink(tx, link, 'ASSET_RETURNED', user.id, now);
      await tx.assetHistory.create({
        data: {
          assetId: id,
          actorId: user.id,
          action: 'RETURNED',
          details: {
            assignmentId: assignment.id,
            userId: assignment.userId,
            conditionAtReturn: dto.conditionAtReturn,
            notes: dto.notes ?? null,
          },
          createdAt: now,
        },
      });
      return tx.assetAssignment.findUnique({ where: { id: assignment.id } });
    });
  }

  async maintenance(user: AuthenticatedUser, id: string) {
    this.requireAnyRole(user, ['TECHNICIAN', 'SUPERVISOR', 'ADMIN']);
    this.assertId(id);
    await this.requireAsset(id);
    return this.prisma.assetMaintenance.findMany({
      where: { assetId: id },
      include: { createdBy: { select: { id: true, fullName: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async maintenanceRecords(
    user: AuthenticatedUser,
    query: AssetRecordsQueryDto,
  ) {
    this.requireAnyRole(user, ['TECHNICIAN', 'SUPERVISOR', 'ADMIN']);
    const where: Prisma.AssetMaintenanceWhereInput = {
      ...(query.assetId ? { assetId: query.assetId } : {}),
      ...(query.status &&
      query.status !== 'ACTIVE' &&
      query.status !== 'RETURNED'
        ? { status: query.status }
        : {}),
      ...(query.dateFrom || query.dateTo
        ? {
            createdAt: {
              ...(query.dateFrom ? { gte: query.dateFrom } : {}),
              ...(query.dateTo ? { lte: query.dateTo } : {}),
            },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { provider: { contains: query.search, mode: 'insensitive' } },
              {
                asset: {
                  assetTag: { contains: query.search, mode: 'insensitive' },
                },
              },
              {
                asset: {
                  name: { contains: query.search, mode: 'insensitive' },
                },
              },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.assetMaintenance.findMany({
        where,
        include: {
          asset: {
            select: {
              id: true,
              assetTag: true,
              name: true,
              category: { select: { name: true } },
            },
          },
          createdBy: { select: { id: true, fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.assetMaintenance.count({ where }),
    ]);
    return { items, total, page: query.page, limit: query.limit };
  }

  async createMaintenance(
    user: AuthenticatedUser,
    id: string,
    dto: CreateMaintenanceDto,
  ) {
    this.requireAnyRole(user, ['TECHNICIAN', 'ADMIN']);
    this.assertId(id);
    return this.prisma.$transaction(async (tx) => {
      const asset = await this.lockAsset(tx, id);
      if (['RETIRED', 'DISPOSED', 'LOST'].includes(asset.status)) {
        throw new ConflictException('Retired, disposed or lost assets cannot be scheduled for maintenance');
      }
      const maintenance = await tx.assetMaintenance.create({
        data: {
          assetId: id,
          createdById: user.id,
          title: dto.title,
          type: dto.type,
          description: dto.description,
          diagnosis: dto.diagnosis,
          resolution: dto.resolution,
          notes: dto.notes,
          provider: dto.provider,
          cost: dto.cost,
          scheduledAt: dto.scheduledAt,
        },
      });
      await tx.assetHistory.create({
        data: {
          assetId: id,
          actorId: user.id,
          action: 'MAINTENANCE_CREATED',
          details: { maintenanceId: maintenance.id, title: maintenance.title },
        },
      });
      return maintenance;
    });
  }

  async updateMaintenance(
    user: AuthenticatedUser,
    id: string,
    maintenanceId: string,
    dto: UpdateMaintenanceDto,
  ) {
    this.requireAnyRole(user, ['TECHNICIAN', 'ADMIN']);
    this.assertId(id);
    this.assertId(maintenanceId);
    return this.prisma.$transaction(async (tx) => {
      const asset = await this.lockAsset(tx, id);
      const existing = await tx.assetMaintenance.findFirst({
        where: { id: maintenanceId, assetId: id },
      });
      if (!existing) throw new NotFoundException('Maintenance record not found');
      const statusChanged = dto.status !== existing.status;
      if (['COMPLETED', 'CANCELLED'].includes(existing.status) && statusChanged) {
        throw new ConflictException('Completed or cancelled maintenance cannot be reopened');
      }
      if (existing.status === 'IN_PROGRESS' && dto.status === 'SCHEDULED') {
        throw new ConflictException('In-progress maintenance cannot return to scheduled');
      }
      const starting = statusChanged && dto.status === 'IN_PROGRESS';
      const finishing = existing.status === 'IN_PROGRESS' && statusChanged;
      const completing = statusChanged && dto.status === 'COMPLETED';
      if (completing && !finishing) {
        throw new ConflictException('Start maintenance before completing it');
      }
      if (starting || finishing) {
        const assignment = await tx.assetAssignment.findFirst({
          where: { assetId: id, returnedAt: null },
          select: { id: true },
        });
        if (assignment || asset.status === 'ASSIGNED') {
          throw new ConflictException('Return the assigned asset before changing active maintenance');
        }
      }
      if (starting) {
        const other = await tx.assetMaintenance.findFirst({
          where: { assetId: id, status: 'IN_PROGRESS' },
          select: { id: true },
        });
        if (other) throw new ConflictException('Another maintenance record is already in progress');
        if (asset.status !== 'AVAILABLE') {
          throw new ConflictException('Asset must be available to start maintenance. Review its current status');
        }
        await tx.asset.update({ where: { id }, data: { status: 'UNDER_MAINTENANCE' } });
      }
      if (finishing && asset.status !== 'UNDER_MAINTENANCE') {
        throw new ConflictException('Asset and maintenance statuses require manual review');
      }
      const conditionAfter = dto.conditionAfterMaintenance;
      if (completing && !conditionAfter) {
        throw new BadRequestException('Condition after maintenance is required');
      }
      const now = new Date();
      const changed = await tx.assetMaintenance.updateMany({
        where: {
          id: maintenanceId,
          assetId: id,
          status: existing.status,
          updatedAt: existing.updatedAt,
        },
        data: {
          status: dto.status,
          ...(dto.description !== undefined
            ? { description: dto.description }
            : {}),
          ...(dto.diagnosis !== undefined ? { diagnosis: dto.diagnosis } : {}),
          ...(dto.resolution !== undefined
            ? { resolution: dto.resolution }
            : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          ...(dto.provider !== undefined ? { provider: dto.provider } : {}),
          ...(dto.cost !== undefined ? { cost: dto.cost } : {}),
          ...(dto.scheduledAt !== undefined
            ? { scheduledAt: dto.scheduledAt }
            : {}),
          ...(starting ? { startedAt: now } : {}),
          ...(completing ? { completedAt: now } : {}),
        },
      });
      if (changed.count !== 1) {
        throw new ConflictException('Maintenance changed. Reload and try again');
      }
      if (finishing) {
        const remaining = await tx.assetMaintenance.findFirst({
          where: { assetId: id, status: 'IN_PROGRESS' },
          select: { id: true },
        });
        await tx.asset.update({
          where: { id },
          data: {
            status: remaining ? 'UNDER_MAINTENANCE' : 'AVAILABLE',
            ...(completing ? { condition: conditionAfter } : {}),
          },
        });
      }
      await tx.assetHistory.create({
        data: {
          assetId: id,
          actorId: user.id,
          action: 'MAINTENANCE_UPDATED',
          details: {
            maintenanceId,
            from: existing.status,
            to: dto.status,
            updatedFields: Object.keys(dto),
            ...(completing ? { conditionAfterMaintenance: conditionAfter } : {}),
          },
          createdAt: now,
        },
      });
      return tx.assetMaintenance.findUnique({ where: { id: maintenanceId } });
    });
  }

  async history(user: AuthenticatedUser, id: string) {
    this.requireAnyRole(user, ['TECHNICIAN', 'SUPERVISOR', 'ADMIN']);
    this.assertId(id);
    await this.requireAsset(id);
    return this.prisma.assetHistory.findMany({
      where: { assetId: id },
      include: { actor: { select: { id: true, fullName: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  async relatedTickets(user: AuthenticatedUser, id: string) {
    this.requireAnyRole(user, ['TECHNICIAN', 'SUPERVISOR', 'ADMIN']);
    this.assertId(id);
    await this.requireAsset(id);
    return this.prisma.ticket.findMany({
      where: { assetId: id },
      select: {
        id: true,
        code: true,
        title: true,
        status: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  async historyRecords(user: AuthenticatedUser, query: AssetRecordsQueryDto) {
    this.requireAnyRole(user, ['TECHNICIAN', 'SUPERVISOR', 'ADMIN']);
    const where: Prisma.AssetHistoryWhereInput = {
      ...(query.assetId ? { assetId: query.assetId } : {}),
      ...(query.type ? { action: query.type } : {}),
      ...(query.dateFrom || query.dateTo
        ? {
            createdAt: {
              ...(query.dateFrom ? { gte: query.dateFrom } : {}),
              ...(query.dateTo ? { lte: query.dateTo } : {}),
            },
          }
        : {}),
      ...(query.search
        ? {
            asset: {
              OR: [
                { assetTag: { contains: query.search, mode: 'insensitive' } },
                { name: { contains: query.search, mode: 'insensitive' } },
              ],
            },
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.assetHistory.findMany({
        where,
        include: {
          asset: { select: { id: true, assetTag: true, name: true } },
          actor: { select: { id: true, fullName: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.assetHistory.count({ where }),
    ]);
    return { items, total, page: query.page, limit: query.limit };
  }

  private assetListInclude() {
    return {
      category: true,
      maintenance: ACTIVE_MAINTENANCE,
      assignments: {
        where: { returnedAt: null },
        take: 1,
        orderBy: { assignedAt: 'desc' as const },
        include: {
          user: { select: { id: true, fullName: true, email: true } },
        },
      },
    };
  }

  private async lockAsset(tx: Prisma.TransactionClient, id: string) {
    // Serialize lifecycle mutations on the same asset, before inspecting its
    // assignment and maintenance records. The lock lasts until commit/rollback.
    const [asset] = await tx.$queryRaw<{ status: AssetStatus; condition: AssetCondition }[]>`
      SELECT status, condition FROM assets
      WHERE id = ${id}::uuid AND deleted_at IS NULL
      FOR UPDATE
    `;
    if (!asset) throw new NotFoundException('Asset not found');
    return asset;
  }

  private async requireAsset(id: string) {
    const asset = await this.prisma.asset.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, status: true, assetTag: true },
    });
    if (!asset) throw new NotFoundException('Asset not found');
    return asset;
  }

  private async requireCategory(id: string) {
    const category = await this.prisma.assetCategory.findUnique({
      where: { id },
    });
    if (!category) throw new NotFoundException('Asset category not found');
    return category;
  }

  private async requireActiveCategory(id: string) {
    const category = await this.prisma.assetCategory.findFirst({
      where: { id, active: true },
      select: { id: true },
    });
    if (!category)
      throw new BadRequestException('Asset category is unavailable');
  }

  private requireAdmin(user: AuthenticatedUser) {
    if (!user.roles.includes('ADMIN')) {
      throw new ForbiddenException('Action requires ADMIN role');
    }
  }

  private requireRequester(user: AuthenticatedUser) {
    if (!user.roles.includes('REQUESTER')) {
      throw new ForbiddenException('Action requires REQUESTER role');
    }
  }

  private requireAnyRole(
    user: AuthenticatedUser,
    roles: AuthenticatedUser['roles'],
  ) {
    if (!user.roles.some((role) => roles.includes(role))) {
      throw new ForbiddenException(
        'You do not have permission for this action',
      );
    }
  }

  private assertId(id: string) {
    if (!ID_PATTERN.test(id))
      throw new BadRequestException('id must be a UUID');
  }

  private isUniqueViolation(error: unknown): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    );
  }
}
