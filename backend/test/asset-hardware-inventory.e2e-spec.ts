import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AdminModule } from '../src/admin/admin.module.js';
import { AssetsModule } from '../src/assets/assets.module.js';
import { SESSION_COOKIE } from '../src/auth/auth.guard.js';
import { SessionService } from '../src/auth/session.service.js';
import { InventoryModule } from '../src/inventory/inventory.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Asset hardware inventory writes in PostgreSQL', () => {
  const adminId = randomUUID();
  const ownerId = randomUUID();
  const nextOwnerId = randomUUID();
  const technicianId = randomUUID();
  const supervisorId = randomUUID();
  const categoryId = randomUUID();
  const assetIds: string[] = [];
  const userIds = [adminId, ownerId, nextOwnerId, technicianId, supervisorId];
  let app: INestApplication | undefined;
  let prisma: PrismaService | undefined;
  let adminCookie: string;
  let ownerCookie: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AdminModule, AssetsModule, InventoryModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    const db = app.get<PrismaService>(PrismaService);
    prisma = db;

    for (const [id, code] of [
      [adminId, 'ADMIN'],
      [ownerId, 'REQUESTER'],
      [nextOwnerId, 'REQUESTER'],
      [technicianId, 'TECHNICIAN'],
      [supervisorId, 'SUPERVISOR'],
    ] as const) {
      await db.user.create({
        data: {
          id,
          email: `inventory-${id}@example.test`,
          fullName: `QA ${code}`,
          passwordHash: 'fixture-only',
          userRoles: { create: { role: { connect: { code } } } },
        },
      });
    }
    await db.assetCategory.create({
      data: { id: categoryId, name: `Inventory QA ${categoryId}` },
    });
    const sessions = app.get(SessionService);
    const admin = await sessions.createSession(adminId);
    const owner = await sessions.createSession(ownerId);
    adminCookie = `${SESSION_COOKIE}=${admin.rawToken}`;
    ownerCookie = `${SESSION_COOKIE}=${owner.rawToken}`;
  });

  afterAll(async () => {
    try {
      if (!prisma) return;
      await prisma.$transaction(async (tx) => {
        const where = { assetId: { in: assetIds } };
        await tx.assetHardwareSnapshot.deleteMany({ where: { link: where } });
        await tx.assetDeviceLink.deleteMany({ where });
        await tx.assetHistory.deleteMany({ where });
        await tx.assetAssignment.deleteMany({ where });
        await tx.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
        await tx.userDevice.deleteMany({ where: { ownerId: { in: userIds } } });
        await tx.asset.deleteMany({ where: { id: { in: assetIds } } });
        await tx.assetCategory.deleteMany({ where: { id: categoryId } });
        await tx.session.deleteMany({ where: { userId: { in: userIds } } });
        await tx.userRole.deleteMany({ where: { userId: { in: userIds } } });
        await tx.user.deleteMany({ where: { id: { in: userIds } } });
      });
    } finally {
      await app?.close();
    }
  });

  const http = () => request(app!.getHttpServer());
  const devicePath = (deviceId: string) =>
    `/api/v1/inventory/devices/${deviceId}`;
  const assetPath = (assetId: string) => `/api/v1/assets/${assetId}`;

  async function fixture() {
    const db = prisma!;
    const assetId = randomUUID();
    assetIds.push(assetId);
    await db.asset.create({
      data: {
        id: assetId,
        categoryId,
        assetTag: `QA-${assetId}`,
        name: 'QA inventory asset',
      },
    });
    const device = await db.userDevice.create({
      data: {
        ownerId,
        label: 'QA inventory device',
        active: true,
        verificationStatus: 'VERIFIED',
      },
    });
    await http()
      .post(`${assetPath(assetId)}/assign`)
      .set('Cookie', adminCookie)
      .send({ userId: ownerId })
      .expect(201);
    const assignment = await db.assetAssignment.findFirstOrThrow({
      where: { assetId, userId: ownerId, returnedAt: null },
    });
    await http()
      .post(`${assetPath(assetId)}/device-link`)
      .set('Cookie', adminCookie)
      .send({
        assignmentId: assignment.id,
        userDeviceId: device.id,
        expectedLinkId: null,
      })
      .expect(201);
    const link = await db.assetDeviceLink.findFirstOrThrow({
      where: { assignmentId: assignment.id, endedAt: null },
    });
    await http()
      .get(`${devicePath(device.id)}/target`)
      .set('Cookie', ownerCookie)
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({ linkId: link.id, revision: 0 }),
      );

    return {
      assetId,
      assignmentId: assignment.id,
      deviceId: device.id,
      linkId: link.id,
    };
  }

  function submission(linkId: string, baseRevision: number, cpuModel: string) {
    return {
      linkId,
      submissionId: randomUUID(),
      baseRevision,
      schemaVersion: 1,
      consentVersion: 1,
      hardware: { cpuModel, capacityBytes: '1000000', freeBytes: '0' },
    };
  }

  const submit = (deviceId: string, payload: ReturnType<typeof submission>) =>
    http()
      .post(`${devicePath(deviceId)}/snapshot`)
      .set('Cookie', ownerCookie)
      .send(payload);
  const syncCount = (linkId: string) =>
    prisma!.auditLog.count({
      where: { entityId: linkId, action: 'ASSET_HARDWARE_SYNCED' },
    });

  it('denies warehouse reads and preserves the holder-only scope of a combined Requester and Technician', async () => {
    const db = prisma!;
    const { assetId, linkId, deviceId } = await fixture();
    const session = await app!.get(SessionService).createSession(technicianId);
    const cookie = `${SESSION_COOKIE}=${session.rawToken}`;
    for (const suffix of ['', '/categories', '/dashboard', '/assignments', '/history', '/maintenance', `/${assetId}`,
      ...['assignments', 'maintenance', 'history', 'tickets'].map((key) => `/${assetId}/${key}`)]) {
      await http().get(`/api/v1/assets${suffix}`).set('Cookie', cookie).expect(403);
    }
    const snapshot = `/api/v1/inventory/assets/${assetId}/snapshot`;
    await http().get(snapshot).set('Cookie', cookie).expect(403);
    await http().post(`${devicePath(deviceId)}/snapshot`).set('Cookie', cookie)
      .send(submission(linkId, 0, 'QA')).expect(403);
    expect(await syncCount(linkId)).toBe(0);
    await submit(deviceId, submission(linkId, 0, 'QA')).expect(201);

    const role = await db.role.findUniqueOrThrow({ where: { code: 'TECHNICIAN' } });
    const extraRole = await db.userRole.create({ data: { roleId: role.id, userId: ownerId } });
    try {
      await http().get(snapshot).set('Cookie', ownerCookie).expect(200)
        .expect(({ body }) => expect(body.snapshot.cpuModel).toBe('QA'));
      await http().get(`/api/v1/assets/${assetId}/assignments`).set('Cookie', ownerCookie).expect(403);
      const { assignmentId } = await db.assetDeviceLink.findUniqueOrThrow({ where: { id: linkId } });
      await http().post(`${assetPath(assetId)}/return`).set('Cookie', adminCookie)
        .send({ assignmentId, conditionAtReturn: 'GOOD' }).expect(201);
      await http().get(snapshot).set('Cookie', ownerCookie).expect(404);
    } finally {
      await db.userRole.deleteMany({ where: { roleId: extraRole.roleId, userId: extraRole.userId } });
    }
  });

  it('Wave 4.4: reads the merged asset timeline without sharing audit payloads or other assets', async () => {
    const db = prisma!;
    const { assetId, assignmentId, deviceId, linkId } = await fixture();
    const other = await fixture();
    const historyPath = `${assetPath(assetId)}/history`;
    const globalHistory = '/api/v1/assets/history';
    const cookieFor = async (id: string) => {
      const session = await app!.get(SessionService).createSession(id);
      return `${SESSION_COOKIE}=${session.rawToken}`;
    };
    const technicianCookie = await cookieFor(technicianId);
    const supervisorCookie = await cookieFor(supervisorId);
    const nextOwnerCookie = await cookieFor(nextOwnerId);
    const first = submission(linkId, 0, 'QA private hardware');
    await submit(deviceId, first).expect(201);
    await submit(deviceId, first).expect(201);
    await submit(other.deviceId, submission(other.linkId, 0, 'QA other asset')).expect(201);
    await http().delete(`${assetPath(assetId)}/device-link/${linkId}`).set('Cookie', adminCookie).expect(200);
    await http().delete(`${assetPath(assetId)}/device-link/${linkId}`).set('Cookie', adminCookie).expect(200);
    await http().post(`${assetPath(assetId)}/return`).set('Cookie', adminCookie).send({ assignmentId, conditionAtReturn: 'GOOD' }).expect(201);
    await http().post(`${assetPath(assetId)}/assign`).set('Cookie', adminCookie).send({ userId: nextOwnerId }).expect(201);
    const nextAssignment = await db.assetAssignment.findFirstOrThrow({ where: { assetId, userId: nextOwnerId, returnedAt: null } });
    const nextDevice = await db.userDevice.create({ data: { ownerId: nextOwnerId, label: 'QA private device', active: true, verificationStatus: 'VERIFIED' } });
    await http().post(`${assetPath(assetId)}/device-link`).set('Cookie', adminCookie).send({
      assignmentId: nextAssignment.id, userDeviceId: nextDevice.id, expectedLinkId: linkId,
    }).expect(201);
    const nextLink = await db.assetDeviceLink.findFirstOrThrow({ where: { assignmentId: nextAssignment.id } });
    await http().post(`${devicePath(nextDevice.id)}/snapshot`).set('Cookie', nextOwnerCookie)
      .send(submission(nextLink.id, 0, 'QA private second handover')).expect(201);

    const legacy = await db.assetHistory.create({ data: { assetId, action: 'UPDATED', details: 'Ghi chú lịch sử cũ' } });
    const unrelated = await db.auditLog.create({ data: {
      actorId: adminId, entityType: 'ASSET_DEVICE_LINK', entityId: other.linkId,
      action: 'ASSET_HARDWARE_SYNCED', afterJson: JSON.stringify({ assetId }),
    } });
    const wrongType = await db.auditLog.create({ data: {
      actorId: adminId, entityType: 'USER_DEVICE', entityId: linkId, action: 'ASSET_HARDWARE_SYNCED',
    } });

    for (const cookie of [ownerCookie, nextOwnerCookie, technicianCookie]) {
      await http().get(historyPath).set('Cookie', cookie).expect(403);
      await http().get(globalHistory).set('Cookie', cookie).query({ assetId }).expect(403);
    }
    await http().get('/api/v1/admin/audit-logs').set('Cookie', technicianCookie).expect(403);
    await http().get(`/api/v1/inventory/assets/${assetId}/snapshot`).set('Cookie', ownerCookie).expect(404);
    const { body: { auditLogs } } = await http().get('/api/v1/admin/audit-logs').set('Cookie', adminCookie)
      .query({ entityType: 'ASSET_DEVICE_LINK', limit: 100 }).expect(200);
    const expected = auditLogs.filter((log: { entityId: string }) => [linkId, nextLink.id].includes(log.entityId));
    expect(expected).toHaveLength(5);
    expect(expected.map((log: { action: string }) => log.action).sort()).toEqual([
      'ASSET_DEVICE_LINK_CONFIRMED', 'ASSET_DEVICE_LINK_CONFIRMED', 'ASSET_DEVICE_LINK_ENDED',
      'ASSET_HARDWARE_SYNCED', 'ASSET_HARDWARE_SYNCED',
    ]);

    const { body: history } = await http().get(historyPath).set('Cookie', adminCookie).expect(200);
    await http().get(historyPath).set('Cookie', supervisorCookie).expect(200).expect(history);
    await http().get(`/api/v1/inventory/assets/${assetId}/snapshot`).set('Cookie', technicianCookie).expect(403);
    expect(history).toContainEqual(expect.objectContaining({ id: legacy.id, details: 'Ghi chú lịch sử cũ', actor: null }));
    expect(history.every((row: { id: string }) => row.id !== unrelated.id && row.id !== wrongType.id)).toBe(true);
    for (const log of expected) {
      expect(history).toContainEqual({
        id: log.id, assetId, actorId: log.actor.id, action: log.action, createdAt: log.createdAt,
        details: null, actor: { id: log.actor.id, fullName: log.actor.fullName },
      });
    }
    const ids = history.map((item: { id: string }) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(history).toEqual([...history].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)));

    const pagedIds: string[] = [];
    for (let page = 1; page <= Math.ceil(history.length / 2); page++) {
      const { body } = await http().get(globalHistory).set('Cookie', supervisorCookie)
        .query({ assetId, page, limit: 2 }).expect(200);
      expect(body.total).toBe(history.length);
      expect(body.items.every((row: { assetId: string }) => row.assetId === assetId)).toBe(true);
      pagedIds.push(...body.items.map((row: { id: string }) => row.id));
    }
    expect(pagedIds).toEqual(ids);
    await http().get(globalHistory).set('Cookie', supervisorCookie).query({ assetId, page: 99, limit: 2 })
      .expect(200).expect({ items: [], total: history.length, page: 99, limit: 2 });
    await http().get(globalHistory).set('Cookie', supervisorCookie)
      .query({ assetId, search: `QA-${assetId}`, dateFrom: '2020-01-01', type: 'UPDATED' }).expect(200)
      .expect(({ body }) => expect(body.items.map((item: { id: string }) => item.id)).toEqual([legacy.id]));

    const emptyId = randomUUID();
    assetIds.push(emptyId);
    await db.asset.create({ data: { id: emptyId, categoryId, assetTag: `QA-${emptyId}`, name: 'QA without history' } });
    await http().get(`${assetPath(emptyId)}/history`).set('Cookie', supervisorCookie).expect(200).expect([]);
    await http().get(globalHistory).set('Cookie', supervisorCookie).query({ assetId: emptyId }).expect(200)
      .expect({ items: [], total: 0, page: 1, limit: 50 });
  });

  it('AC10: rejects an approved preview after the asset is returned through the API', async () => {
    const { assetId, assignmentId, deviceId, linkId } = await fixture();
    const draft = submission(linkId, 0, 'QA before recall');
    await http()
      .post(`${assetPath(assetId)}/return`)
      .set('Cookie', adminCookie)
      .send({ assignmentId, conditionAtReturn: 'GOOD' })
      .expect(201);
    await submit(deviceId, draft).expect(409);
    expect(
      await prisma!.assetDeviceLink.findUnique({ where: { id: linkId } }),
    ).toMatchObject({ endedAt: expect.any(Date), endReason: 'ASSET_RETURNED' });
    expect(
      await prisma!.assetHardwareSnapshot.findUnique({ where: { linkId } }),
    ).toBeNull();
    expect(await syncCount(linkId)).toBe(0);
  });

  it('AC12: keeps the newer revision and rejects stale writes and reused IDs with changed data', async () => {
    const { deviceId, linkId } = await fixture();
    const initial = submission(linkId, 0, 'QA first');
    const receipt = await submit(deviceId, initial).expect(201);
    expect(receipt.body).toMatchObject({
      revision: 1,
      receivedAt: expect.any(String),
    });
    await submit(deviceId, initial).expect(201, receipt.body);
    await submit(deviceId, {
      ...initial,
      hardware: { ...initial.hardware, cpuModel: 'QA tampered' },
    }).expect(409);
    expect(await syncCount(linkId)).toBe(1);

    const newer = submission(linkId, 1, 'QA newer');
    await submit(deviceId, newer)
      .expect(201)
      .expect(({ body }) => expect(body).toMatchObject({ revision: 2 }));
    await submit(deviceId, submission(linkId, 1, 'QA stale preview')).expect(
      409,
    );
    await submit(deviceId, initial).expect(409);
    expect(
      await prisma!.assetHardwareSnapshot.findUnique({ where: { linkId } }),
    ).toMatchObject({
      revision: 2,
      submissionId: newer.submissionId,
      cpuModel: 'QA newer',
    });
    expect(await syncCount(linkId)).toBe(2);
  });

  it('AC12: allows only one winner when different submissions race from the same revision', async () => {
    const { deviceId, linkId } = await fixture();
    const drafts = [
      submission(linkId, 0, 'QA A'),
      submission(linkId, 0, 'QA B'),
    ];
    const results = await Promise.all(
      drafts.map((draft) => submit(deviceId, draft)),
    );
    expect(results.map(({ status }) => status).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    const winner = drafts[results.findIndex(({ status }) => status === 201)];
    expect(
      await prisma!.assetHardwareSnapshot.findUnique({ where: { linkId } }),
    ).toMatchObject({
      revision: 1,
      submissionId: winner.submissionId,
      cpuModel: winner.hardware.cpuModel,
    });
    expect(await syncCount(linkId)).toBe(1);
  });

  it('AC12: returns a single receipt and audit event when identical retries race', async () => {
    const { deviceId, linkId } = await fixture();
    const draft = submission(linkId, 0, 'QA duplicate');
    const [first, retry] = await Promise.all([
      submit(deviceId, draft).expect(201),
      submit(deviceId, draft).expect(201),
    ]);
    expect(retry.body).toEqual(first.body);
    expect(
      await prisma!.assetHardwareSnapshot.count({ where: { linkId } }),
    ).toBe(1);
    expect(await syncCount(linkId)).toBe(1);
  });
});
