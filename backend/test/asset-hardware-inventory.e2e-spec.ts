import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AssetsModule } from '../src/assets/assets.module.js';
import { SESSION_COOKIE } from '../src/auth/auth.guard.js';
import { SessionService } from '../src/auth/session.service.js';
import { InventoryModule } from '../src/inventory/inventory.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Asset hardware inventory writes in PostgreSQL', () => {
  const adminId = randomUUID();
  const ownerId = randomUUID();
  const categoryId = randomUUID();
  const assetIds: string[] = [];
  const userIds = [adminId, ownerId];
  let app: INestApplication | undefined;
  let prisma: PrismaService | undefined;
  let adminCookie: string;
  let ownerCookie: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AssetsModule, InventoryModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    for (const [id, code] of [
      [adminId, 'ADMIN'],
      [ownerId, 'REQUESTER'],
    ] as const) {
      await prisma.user.create({
        data: {
          id,
          email: `inventory-${id}@example.test`,
          fullName: `QA ${code}`,
          passwordHash: 'fixture-only',
          userRoles: { create: { role: { connect: { code } } } },
        },
      });
    }
    await prisma.assetCategory.create({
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
        await tx.userDevice.deleteMany({ where: { ownerId } });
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
