import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { warrantyAttention, warrantyWindow } from './asset-attention.js';
import {
  AssetQueryDto,
  AssetRecordsQueryDto,
  AssignAssetDto,
  CreateMaintenanceDto,
  CreateAssetDto,
  ReturnAssetDto,
  UpdateMaintenanceDto,
  UpdateAssetDto,
} from './dto/asset.dto.js';
import { AssetsService } from './assets.service.js';

const requester: AuthenticatedUser = {
  id: '10000000-0000-4000-8000-000000000001',
  email: 'requester@example.com',
  fullName: 'Requester',
  roles: ['REQUESTER'],
};

describe('AssetsService', () => {
  it('searches only requester-assigned or explicitly shared available assets', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const service = new AssetsService({
      asset: { findMany },
    } as unknown as PrismaService);

    await service.searchForTicket(
      requester,
      AssetQueryDto.validate({ search: 'lap' }),
    );

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          deletedAt: null,
          OR: [
            { assignments: { some: { userId: requester.id, returnedAt: null } } },
            { sharedReportable: true, status: 'AVAILABLE' },
          ],
          AND: [{ OR: expect.arrayContaining([
            { name: { contains: 'lap', mode: 'insensitive' } },
          ]) }],
        }),
        select: {
          id: true,
          assetTag: true,
          name: true,
          category: { select: { name: true } },
          location: true,
          status: true,
        },
        take: 20,
      }),
    );
  });

  it('keeps requester assigned inventory limited to assets assigned to them', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const service = new AssetsService({
      asset: { findMany },
    } as unknown as PrismaService);

    await service.myAssigned(requester);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          deletedAt: null,
          assignments: { some: { userId: requester.id, returnedAt: null } },
        }),
      }),
    );
  });

  it('denies requesters inventory access even when calling the service directly', async () => {
    const service = new AssetsService({} as PrismaService);
    await expect(
      service.findAll(requester, AssetQueryDto.validate({})),
    ).rejects.toThrow(ForbiddenException);
  });

  it('searches and paginates asset inventory using supported filters', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const count = vi.fn().mockResolvedValue(0);
    const service = new AssetsService({
      asset: { findMany, count },
    } as unknown as PrismaService);
    const query = AssetQueryDto.validate({
      search: 'lap-1',
      categoryId: '10000000-0000-4000-8000-000000000002',
      status: 'AVAILABLE',
      page: 2,
      limit: 10,
    });

    await service.findAll({ ...requester, roles: ['TECHNICIAN'] }, query);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          deletedAt: null,
          categoryId: query.categoryId,
          status: 'AVAILABLE',
          OR: expect.arrayContaining([
            { assetTag: { contains: 'lap-1', mode: 'insensitive' } },
            { name: { contains: 'lap-1', mode: 'insensitive' } },
            { serialNumber: { contains: 'lap-1', mode: 'insensitive' } },
            { model: { contains: 'lap-1', mode: 'insensitive' } },
          ]),
        }),
        skip: 10,
        take: 10,
      }),
    );
    expect(count).toHaveBeenCalledOnce();
  });

  it('creates assets and records creation history transactionally', async () => {
    const admin: AuthenticatedUser = { ...requester, roles: ['ADMIN'] };
    const createdAsset = {
      id: '10000000-0000-4000-8000-000000000002',
      assetTag: 'LAP-001',
      name: 'Laptop',
    };
    const tx = {
      asset: { create: vi.fn().mockResolvedValue(createdAsset) },
      assetHistory: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      assetCategory: { findFirst: vi.fn().mockResolvedValue({ id: 'category-id' }) },
      $transaction: vi.fn(async (callback) => callback(tx)),
    };
    const service = new AssetsService(prisma as unknown as PrismaService);

    await service.create(
      admin,
      CreateAssetDto.validate({
        assetTag: 'LAP-001',
        name: 'Laptop',
        categoryId: '10000000-0000-4000-8000-000000000001',
      }),
    );

    expect(tx.asset.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ assetTag: 'LAP-001', name: 'Laptop' }),
      }),
    );
    expect(tx.assetHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          assetId: createdAsset.id,
          actorId: admin.id,
          action: 'CREATED',
        }),
      }),
    );
  });

  it('updates assets and records the changed fields transactionally', async () => {
    const admin: AuthenticatedUser = { ...requester, roles: ['ADMIN'] };
    const assetId = '10000000-0000-4000-8000-000000000002';
    const tx = {
      asset: { update: vi.fn().mockResolvedValue({ id: assetId, name: 'Updated laptop' }) },
      assetHistory: { create: vi.fn().mockResolvedValue({}) },
    };
    const service = new AssetsService({
      asset: {
        findFirst: vi.fn().mockResolvedValue({ id: assetId, status: 'AVAILABLE' }),
      },
      $transaction: vi.fn(async (callback) => callback(tx)),
    } as unknown as PrismaService);

    await service.update(
      admin,
      assetId,
      UpdateAssetDto.validate({ name: 'Updated laptop' }),
    );

    expect(tx.asset.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: assetId },
        data: { name: 'Updated laptop' },
      }),
    );
    expect(tx.assetHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          assetId,
          actorId: admin.id,
          action: 'UPDATED',
          details: { changedFields: ['name'] },
        }),
      }),
    );
  });

  it('reports duplicate asset codes as a conflict', async () => {
    const admin: AuthenticatedUser = { ...requester, roles: ['ADMIN'] };
    const duplicateError = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed',
      { code: 'P2002', clientVersion: 'test' },
    );
    const service = new AssetsService({
      assetCategory: { findFirst: vi.fn().mockResolvedValue({ id: 'category-id' }) },
      $transaction: vi.fn(async (callback) =>
        callback({
          asset: { create: vi.fn().mockRejectedValue(duplicateError) },
          assetHistory: { create: vi.fn() },
        }),
      ),
    } as unknown as PrismaService);

    await expect(
      service.create(
        admin,
        CreateAssetDto.validate({
          assetTag: 'LAP-001',
          name: 'Laptop',
          categoryId: '10000000-0000-4000-8000-000000000001',
        }),
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('returns asset details with active assignment and record counts', async () => {
    const findFirst = vi.fn().mockResolvedValue({ id: 'asset-id', warrantyExpires: null });
    const count = vi.fn().mockResolvedValue(3);
    const service = new AssetsService({
      asset: { findFirst },
      ticket: { count },
    } as unknown as PrismaService);

    await expect(
      service.findOne({ ...requester, roles: ['TECHNICIAN'] }, '10000000-0000-4000-8000-000000000002'),
    ).resolves.toEqual({ id: 'asset-id', warrantyExpires: null, warrantyAttention: null, recentIncidentCount: 3 });
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: '10000000-0000-4000-8000-000000000002',
          deletedAt: null,
        },
        include: expect.objectContaining({
          assignments: expect.objectContaining({ where: { returnedAt: null } }),
          _count: { select: { assignments: true, maintenance: true, tickets: true } },
        }),
      }),
    );
    expect(count).toHaveBeenCalledExactlyOnceWith({
      where: {
        assetId: '10000000-0000-4000-8000-000000000002',
        type: 'INCIDENT',
        status: { not: 'REJECTED' },
        createdAt: { gte: expect.any(Date), lte: expect.any(Date) },
      },
    });
    await expect(
      service.findOne(requester, '10000000-0000-4000-8000-000000000002'),
    ).rejects.toThrow(ForbiddenException);
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(count).toHaveBeenCalledTimes(1);
  });

  it('keeps the warranty window on calendar dates, including both endpoints', () => {
    const now = new Date(2026, 9, 20, 23, 30);
    const { start, end } = warrantyWindow(now);
    expect(start.toISOString()).toBe('2026-10-20T00:00:00.000Z');
    expect(end.toISOString()).toBe('2026-11-19T00:00:00.000Z');
    expect(warrantyAttention(new Date('2026-10-19'), now)).toBe('expired');
    expect(warrantyAttention(start, now)).toBe('expiring');
    expect(warrantyAttention(end, now)).toBe('expiring');
    expect(warrantyAttention(new Date('2026-11-20'), now)).toBeNull();
    expect(warrantyAttention(null, now)).toBeNull();
  });

  it('validates required fields and supports clearing nullable asset metadata', () => {
    expect(() =>
      CreateAssetDto.validate({
        assetTag: 'LAP-001',
        name: 'Laptop',
        categoryId: 'not-a-uuid',
      }),
    ).toThrow(BadRequestException);

    const dto = UpdateAssetDto.validate({ warrantyExpires: null, notes: null });
    expect(dto.warrantyExpires).toBeNull();
    expect(dto.notes).toBeNull();
    expect(CreateAssetDto.validate({ name: 'Shared printer', categoryId: '10000000-0000-4000-8000-000000000001', sharedReportable: true }).sharedReportable).toBe(true);
    expect(() => UpdateAssetDto.validate({ sharedReportable: 'yes' })).toThrow(BadRequestException);
  });

  it('validates bounded filters for collection asset records', () => {
    expect(() => AssetRecordsQueryDto.validate({ limit: 101 })).toThrow(
      BadRequestException,
    );
    expect(() =>
      AssetRecordsQueryDto.validate({
        dateFrom: '2026-02-02',
        dateTo: '2026-02-01',
      }),
    ).toThrow(BadRequestException);
    expect(
      AssetRecordsQueryDto.validate({
        page: '2',
        limit: '25',
        status: 'ACTIVE',
      }),
    ).toMatchObject({ page: 2, limit: 25, status: 'ACTIVE' });
  });

  it('validates assignment condition and maintenance workflow details', () => {
    expect(
      AssignAssetDto.validate({
        userId: '10000000-0000-4000-8000-000000000001',
        conditionAtAssignment: 'GOOD',
      }),
    ).toMatchObject({ conditionAtAssignment: 'GOOD' });
    expect(
      ReturnAssetDto.validate({ conditionAtReturn: 'FAIR' }),
    ).toMatchObject({ conditionAtReturn: 'FAIR' });
    expect(
      CreateMaintenanceDto.validate({
        type: 'REPAIR',
        title: 'Replace battery',
        diagnosis: 'Battery no longer holds charge',
        resolution: 'Replaced battery',
        notes: 'Returned to user',
      }),
    ).toMatchObject({
      type: 'REPAIR',
      diagnosis: 'Battery no longer holds charge',
      resolution: 'Replaced battery',
      notes: 'Returned to user',
    });
    expect(
      UpdateMaintenanceDto.validate({
        status: 'COMPLETED',
        conditionAfterMaintenance: 'GOOD',
        diagnosis: 'Battery no longer holds charge',
        resolution: 'Replaced battery',
        notes: 'Verified charging',
      }),
    ).toMatchObject({
      status: 'COMPLETED',
      conditionAfterMaintenance: 'GOOD',
      diagnosis: 'Battery no longer holds charge',
      resolution: 'Replaced battery',
      notes: 'Verified charging',
    });
  });

  it('persists condition snapshots when assigning and returning an asset', async () => {
    const admin: AuthenticatedUser = { ...requester, roles: ['ADMIN'] };
    const assetId = '10000000-0000-4000-8000-000000000002';
    const assignmentId = '10000000-0000-4000-8000-000000000003';
    const assignTx = {
      $queryRaw: vi.fn().mockResolvedValue([{ status: 'AVAILABLE', condition: 'GOOD' }]),
      asset: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      assetAssignment: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: assignmentId }),
      },
      assetMaintenance: { findFirst: vi.fn().mockResolvedValue(null) },
      assetHistory: { create: vi.fn().mockResolvedValue({}) },
    };
    const assignPrisma = {
      user: { findFirst: vi.fn().mockResolvedValue({ id: requester.id }) },
      $transaction: vi.fn(async (callback) => callback(assignTx)),
    };
    const assignService = new AssetsService(
      assignPrisma as unknown as PrismaService,
    );

    await assignService.assign(
      admin,
      assetId,
      AssignAssetDto.validate({
        userId: requester.id,
        conditionAtAssignment: 'GOOD',
      }),
    );

    expect(assignTx.assetAssignment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ conditionAtAssignment: 'GOOD' }),
      }),
    );

    const returnTx = {
      assetDeviceLink: { findFirst: vi.fn().mockResolvedValue(null) },
      $queryRaw: vi.fn().mockResolvedValue([{ status: 'ASSIGNED' }]),
      asset: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      assetAssignment: {
        findMany: vi.fn().mockResolvedValue([{ id: assignmentId, userId: requester.id }]),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUnique: vi.fn().mockResolvedValue({ id: assignmentId }),
      },
      assetMaintenance: { findFirst: vi.fn().mockResolvedValue(null) },
      assetHistory: { create: vi.fn().mockResolvedValue({}) },
    };
    const returnPrisma = {
      $transaction: vi.fn(async (callback) => callback(returnTx)),
    };
    const returnService = new AssetsService(
      returnPrisma as unknown as PrismaService,
    );

    await returnService.returnAsset(
      admin,
      assetId,
      ReturnAssetDto.validate({ conditionAtReturn: 'FAIR' }),
    );

    expect(returnTx.assetAssignment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ conditionAtReturn: 'FAIR' }),
      }),
    );
    expect(returnTx.asset.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: assetId, status: 'ASSIGNED', deletedAt: null },
        data: { status: 'AVAILABLE', condition: 'FAIR' },
      }),
    );
  });

  it('rejects assignments to active users without the requester role', async () => {
    const admin: AuthenticatedUser = { ...requester, roles: ['ADMIN'] };
    const findFirst = vi.fn().mockResolvedValue(null);
    const transaction = vi.fn();
    const service = new AssetsService({
      user: { findFirst },
      $transaction: transaction,
    } as unknown as PrismaService);

    await expect(
      service.assign(
        admin,
        '10000000-0000-4000-8000-000000000002',
        AssignAssetDto.validate({ userId: requester.id }),
      ),
    ).rejects.toThrow(BadRequestException);
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        id: requester.id,
        active: true,
        userRoles: { some: { role: { code: 'REQUESTER' } } },
      },
      select: { id: true },
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('prevents a competing assignment after the asset status changes', async () => {
    const admin: AuthenticatedUser = { ...requester, roles: ['ADMIN'] };
    const assetId = '10000000-0000-4000-8000-000000000002';
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ status: 'ASSIGNED', condition: 'GOOD' }]),
      assetAssignment: { create: vi.fn() },
    };
    const service = new AssetsService({
      user: { findFirst: vi.fn().mockResolvedValue({ id: requester.id }) },
      $transaction: vi.fn(async (callback) => callback(tx)),
    } as unknown as PrismaService);

    await expect(
      service.assign(
        admin,
        assetId,
        AssignAssetDto.validate({ userId: requester.id }),
      ),
    ).rejects.toThrow(ConflictException);
    expect(tx.assetAssignment.create).not.toHaveBeenCalled();
  });

  it('allows technicians to create maintenance and rejects supervisor writes', async () => {
    const technician: AuthenticatedUser = {
      ...requester,
      roles: ['TECHNICIAN'],
    };
    const supervisor: AuthenticatedUser = {
      ...requester,
      roles: ['SUPERVISOR'],
    };
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ status: 'AVAILABLE' }]),
      assetMaintenance: {
        create: vi.fn().mockResolvedValue({ id: 'maintenance-id' }),
      },
      asset: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      assetHistory: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: vi.fn(async (callback) => callback(tx)),
    };
    const service = new AssetsService(prisma as unknown as PrismaService);
    const createInput = CreateMaintenanceDto.validate({
      type: 'REPAIR',
      title: 'Replace battery',
      diagnosis: 'Battery fault',
      resolution: 'Replaced battery',
      notes: 'Tested successfully',
    });

    await expect(
      service.createMaintenance(
        supervisor,
        '10000000-0000-4000-8000-000000000002',
        createInput,
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();

    await service.createMaintenance(
      technician,
      '10000000-0000-4000-8000-000000000002',
      createInput,
    );
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(tx.assetMaintenance.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: 'REPAIR',
          diagnosis: 'Battery fault',
          resolution: 'Replaced battery',
          notes: 'Tested successfully',
        }),
      }),
    );
    expect(tx.assetHistory.create).toHaveBeenCalledOnce();
    expect(tx.asset.updateMany).not.toHaveBeenCalled();
  });

  it('does not schedule maintenance when the locked asset has been retired', async () => {
    const technician: AuthenticatedUser = { ...requester, roles: ['TECHNICIAN'] };
    const assetId = '10000000-0000-4000-8000-000000000002';
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ status: 'RETIRED' }]),
      assetMaintenance: { create: vi.fn() },
    };
    const service = new AssetsService({
      $transaction: vi.fn(async (callback) => callback(tx)),
    } as unknown as PrismaService);
    await expect(service.createMaintenance(
      technician, assetId, CreateMaintenanceDto.validate({ title: 'Repair' }),
    )).rejects.toThrow(ConflictException);
    expect(tx.assetMaintenance.create).not.toHaveBeenCalled();
  });

  it('allows technicians to update maintenance while preserving transactional history', async () => {
    const technician: AuthenticatedUser = {
      ...requester,
      roles: ['TECHNICIAN'],
    };
    const supervisor: AuthenticatedUser = {
      ...requester,
      roles: ['SUPERVISOR'],
    };
    const existing = {
      id: '10000000-0000-4000-8000-000000000003',
      status: 'IN_PROGRESS',
      startedAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    };
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ status: 'UNDER_MAINTENANCE' }]),
      assetAssignment: { findFirst: vi.fn().mockResolvedValue(null) },
      assetMaintenance: {
        findFirst: vi.fn().mockResolvedValueOnce(existing).mockResolvedValueOnce(null),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUnique: vi.fn().mockResolvedValue({ ...existing, status: 'COMPLETED' }),
      },
      asset: { update: vi.fn().mockResolvedValue({}) },
      assetHistory: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: vi.fn(async (callback) => callback(tx)),
    };
    const service = new AssetsService(prisma as unknown as PrismaService);
    const assetId = '10000000-0000-4000-8000-000000000002';
    const maintenanceId = existing.id;
    const updateInput = UpdateMaintenanceDto.validate({
      status: 'COMPLETED',
      conditionAfterMaintenance: 'GOOD',
      diagnosis: 'Battery fault',
      resolution: 'Replaced battery',
      notes: 'Tested successfully',
    });

    await expect(
      service.updateMaintenance(
        supervisor,
        assetId,
        maintenanceId,
        updateInput,
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();

    await service.updateMaintenance(
      technician,
      assetId,
      maintenanceId,
      updateInput,
    );
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(tx.assetMaintenance.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'IN_PROGRESS', updatedAt: existing.updatedAt }),
        data: expect.objectContaining({
          status: 'COMPLETED',
          diagnosis: 'Battery fault',
          resolution: 'Replaced battery',
          notes: 'Tested successfully',
        }),
      }),
    );
    expect(tx.assetHistory.create).toHaveBeenCalledOnce();
    expect(tx.asset.update).toHaveBeenCalledWith({
      where: { id: assetId }, data: { status: 'AVAILABLE', condition: 'GOOD' },
    });
  });

  it('rejects regressive maintenance status transitions', async () => {
    const technician: AuthenticatedUser = {
      ...requester,
      roles: ['TECHNICIAN'],
    };
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ status: 'UNDER_MAINTENANCE' }]),
      assetMaintenance: {
        findFirst: vi.fn().mockResolvedValue({
          id: '10000000-0000-4000-8000-000000000003',
          status: 'IN_PROGRESS',
        }),
      },
    };
    const transaction = vi.fn(async (callback) => callback(tx));
    const service = new AssetsService({
      $transaction: transaction,
    } as unknown as PrismaService);

    await expect(
      service.updateMaintenance(
        technician,
        '10000000-0000-4000-8000-000000000002',
        '10000000-0000-4000-8000-000000000003',
        UpdateMaintenanceDto.validate({ status: 'SCHEDULED' }),
      ),
    ).rejects.toThrow(ConflictException);
    expect(transaction).toHaveBeenCalledOnce();
  });

  it('returns associated Ticket summaries only to internal asset roles', async () => {
    const findMany = vi.fn().mockResolvedValue([
      { id: 'ticket-id', code: 'INC-1', title: 'Broken laptop', status: 'NEW' },
    ]);
    const service = new AssetsService({
      asset: {
        findFirst: vi.fn().mockResolvedValue({ id: '10000000-0000-4000-8000-000000000002' }),
      },
      ticket: { findMany },
    } as unknown as PrismaService);
    const assetId = '10000000-0000-4000-8000-000000000002';

    await expect(service.relatedTickets({ ...requester, roles: ['SUPERVISOR'] }, assetId))
      .resolves.toHaveLength(1);
    expect(findMany).toHaveBeenCalledWith({
      where: { assetId },
      select: {
        id: true,
        code: true,
        title: true,
        status: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    await expect(service.relatedTickets(requester, assetId)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('filters and paginates collection history records', async () => {
    const $queryRaw = vi.fn().mockResolvedValue([{ id: null, total: 15n }]);
    const service = new AssetsService({
      $queryRaw,
    } as unknown as PrismaService);
    const query = AssetRecordsQueryDto.validate({
      assetId: '10000000-0000-4000-8000-000000000002',
      type: 'STATUS_CHANGED',
      dateFrom: '2026-01-01',
      page: 2,
      limit: 10,
    });

    await expect(service.historyRecords({ ...requester, roles: ['SUPERVISOR'] }, query))
      .resolves.toEqual({ items: [], total: 15, page: 2, limit: 10 });
    expect($queryRaw).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringMatching(/a\.id = \$1::uuid[\s\S]*action = \$2[\s\S]*created_at >= \$3[\s\S]*ORDER BY created_at DESC, id DESC LIMIT \$4 OFFSET \$5/),
        values: [query.assetId, 'STATUS_CHANGED', query.dateFrom, 10, 10],
      }),
    );
    await expect(service.historyRecords(requester, query)).rejects.toThrow(ForbiddenException);
    expect($queryRaw).toHaveBeenCalledOnce();
  });
});
