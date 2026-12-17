import { randomUUID } from 'node:crypto';
import {
  UnauthorizedException,
  type ExecutionContext,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AdminService } from '../src/admin/admin.service.js';
import { UpdateAdminDeviceDto } from '../src/admin/dto/admin.dto.js';
import { AssetsController } from '../src/assets/assets.controller.js';
import { AssetsService } from '../src/assets/assets.service.js';
import { AuthGuard } from '../src/auth/auth.guard.js';
import { AuthService } from '../src/auth/auth.service.js';
import type {
  AuthenticatedRequest,
  AuthenticatedUser,
} from '../src/auth/auth.types.js';
import { RolesGuard } from '../src/auth/roles.guard.js';
import { SessionService } from '../src/auth/session.service.js';
import type { DeviceVerificationStatus } from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import {
  UpdateDeviceDto,
  VerifyDeviceDto,
} from '../src/remote-support/dto/remote-support.dto.js';
import { RemoteSupportService } from '../src/remote-support/remote-support.service.js';

describe('Asset device links in PostgreSQL', () => {
  const prisma = new PrismaService();
  const tag = randomUUID();
  const categoryId = randomUUID();
  const assetIds: string[] = [];
  let app: INestApplication | undefined;
  const roles = {
    admin: 'ADMIN',
    owner: 'REQUESTER',
    other: 'REQUESTER',
    supervisor: 'SUPERVISOR',
    technician: 'TECHNICIAN',
  } as const;
  const actors = Object.fromEntries(
    Object.entries(roles).map(([key, role]) => [
      key,
      {
        id: randomUUID(),
        fullName: key,
        email: `${key}-${tag}@example.test`,
        roles: [role],
      },
    ]),
  ) as Record<keyof typeof roles, AuthenticatedUser>;

  beforeAll(async () => {
    await prisma.user.createMany({
      data: Object.values(actors).map(({ id, fullName, email }) => ({
        id,
        fullName,
        email,
        passwordHash: 'fixture',
      })),
    });
    const role = await prisma.role.findUniqueOrThrow({
      where: { code: 'REQUESTER' },
    });
    await prisma.userRole.createMany({
      data: [actors.owner, actors.other].map(({ id }) => ({
        userId: id,
        roleId: role.id,
      })),
    });
    await prisma.assetCategory.create({
      data: { id: categoryId, name: `Link QA ${tag}` },
    });
    const module = await Test.createTestingModule({
      controllers: [AssetsController],
      providers: [
        AssetsService,
        RolesGuard,
        { provide: PrismaService, useValue: prisma },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({
        canActivate(context: ExecutionContext) {
          const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
          const actor =
            actors[String(req.headers['x-test-user']) as keyof typeof roles];
          if (!actor) throw new UnauthorizedException();
          req.user = actor;
          return true;
        },
      })
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    const userIds = Object.values(actors).map(({ id }) => id);
    const where = { assetId: { in: assetIds } };
    try {
      const links = await prisma.assetDeviceLink.findMany({
        where,
        select: { id: true },
      });
      await prisma.auditLog.deleteMany({
        where: {
          OR: [
            { actorId: { in: userIds } },
            {
              entityType: 'ASSET_DEVICE_LINK',
              entityId: { in: links.map(({ id }) => id) },
            },
          ],
        },
      });
      await prisma.assetDeviceLink.deleteMany({ where });
      await prisma.notification.deleteMany({
        where: { userId: { in: userIds } },
      });
      await prisma.userDevice.deleteMany({
        where: { ownerId: { in: userIds } },
      });
      await prisma.assetHistory.deleteMany({ where });
      await prisma.assetAssignment.deleteMany({ where });
      await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
      await prisma.assetCategory.deleteMany({ where: { id: categoryId } });
      await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      try {
        await app?.close();
      } finally {
        await prisma.$disconnect();
      }
    }
  });

  const http = () => request(app!.getHttpServer());
  const assetPath = (assetId: string) => `/api/v1/assets/${assetId}`;
  const path = (assetId: string) => `${assetPath(assetId)}/device-link`;
  async function makeAsset() {
    const id = randomUUID();
    assetIds.push(id);
    return (
      await prisma.asset.create({
        data: { id, categoryId, assetTag: `QA-${id}`, name: 'QA link asset' },
      })
    ).id;
  }
  async function assign(assetId: string, recipient = actors.owner) {
    const response = await http()
      .post(`${assetPath(assetId)}/assign`)
      .set('x-test-user', 'admin')
      .send({ userId: recipient.id })
      .expect(201);
    return String(response.body.id);
  }
  async function device(
    verificationStatus: DeviceVerificationStatus = 'VERIFIED',
    active = true,
    owner = actors.owner,
  ) {
    return (
      await prisma.userDevice.create({
        data: {
          label: 'QA device',
          ownerId: owner.id,
          verificationStatus,
          active,
        },
      })
    ).id;
  }
  const view = (assetId: string, actor = 'admin') =>
    http().get(path(assetId)).set('x-test-user', actor);
  const link = (
    assetId: string,
    assignmentId: string,
    userDeviceId: string,
    expectedLinkId: string | null = null,
    actor = 'admin',
  ) =>
    http()
      .post(path(assetId))
      .set('x-test-user', actor)
      .send({ assignmentId, userDeviceId, expectedLinkId });
  const end = (assetId: string, linkId: string) =>
    http()
      .delete(`${path(assetId)}/${linkId}`)
      .set('x-test-user', 'admin');
  const returnAsset = (assetId: string, assignmentId: string) =>
    http()
      .post(`${assetPath(assetId)}/return`)
      .set('x-test-user', 'admin')
      .send({ assignmentId, conditionAtReturn: 'GOOD' });

  it('restricts selection and writes to Admin and a verified, active device of the current recipient', async () => {
    const assetId = await makeAsset();
    const assignmentId = await assign(assetId);
    await view(assetId).expect(200, {
      assignmentId,
      candidates: [],
      link: null,
    });
    const eligible = await device();
    const foreign = await device('VERIFIED', true, actors.other);
    await link(assetId, assignmentId, foreign).expect(404);
    for (const [status, active] of [
      ['PENDING', true],
      ['REVOKED', true],
      ['VERIFIED', false],
    ] as const) {
      await link(assetId, assignmentId, await device(status, active)).expect(
        409,
      );
    }
    for (const actor of ['owner', 'technician', 'supervisor']) {
      await view(assetId, actor).expect(403);
      await link(assetId, assignmentId, eligible, null, actor).expect(403);
    }
    expect(
      (await view(assetId).expect(200)).body.candidates.map(
        ({ id }: { id: string }) => id,
      ),
    ).toEqual([eligible]);
    const saved = (await link(assetId, assignmentId, eligible).expect(201))
      .body;
    expect(saved).toMatchObject({
      assignmentId,
      status: 'LINKED',
      device: { id: eligible },
      confirmedBy: { id: actors.admin.id },
    });
    expect(
      (await link(assetId, assignmentId, eligible).expect(201)).body.id,
    ).toBe(saved.id);
    expect(
      await prisma.auditLog.count({
        where: { entityId: saved.id, action: 'ASSET_DEVICE_LINK_CONFIRMED' },
      }),
    ).toBe(1);
    await http()
      .delete(`${path(assetId)}/${saved.id}`)
      .set('x-test-user', 'owner')
      .expect(403);
  });

  it('closes only the relevant handover and prevents retries from reviving or ending the wrong link', async () => {
    const assetId = await makeAsset();
    const assignmentId = await assign(assetId);
    const first = (
      await link(assetId, assignmentId, await device()).expect(201)
    ).body;
    await returnAsset(assetId, assignmentId).expect(201);
    expect((await view(assetId).expect(200)).body.link).toMatchObject({
      status: 'ENDED',
      endReason: 'ASSET_RETURNED',
    });
    const nextAssignment = await assign(assetId, actors.other);
    const nextDevice = await device('VERIFIED', true, actors.other);
    await link(assetId, assignmentId, nextDevice, first.id).expect(409);
    expect((await view(assetId).expect(200)).body.link.id).toBe(first.id);
    const next = (
      await link(assetId, nextAssignment, nextDevice, first.id).expect(201)
    ).body;
    await end(assetId, first.id).expect(200);
    expect((await view(assetId).expect(200)).body.link).toMatchObject({
      id: next.id,
      status: 'LINKED',
    });
    await end(assetId, next.id).expect(200);
    await end(assetId, next.id).expect(200);
    await link(assetId, nextAssignment, nextDevice, first.id).expect(409);
    expect(
      await prisma.auditLog.count({
        where: { entityId: next.id, action: 'ASSET_DEVICE_LINK_ENDED' },
      }),
    ).toBe(1);
  });

  it('enforces both partial unique indexes and the assignment/asset FK, including concurrent writes', async () => {
    const a = await makeAsset();
    const b = await makeAsset();
    const aa = await assign(a);
    const ab = await assign(b);
    const d = await device();
    const result = await Promise.all([link(a, aa, d), link(b, ab, d)]);
    expect(result.map(({ status }) => status).sort((x, y) => x - y)).toEqual([
      201, 409,
    ]);
    const wonA = result[0].status === 201;
    const [winner, winningAssignment, loser, losingAssignment] = wonA
      ? [a, aa, b, ab]
      : [b, ab, a, aa];
    const other = await device();
    const data = {
      confirmedById: actors.admin.id,
      deviceInvalidationDigest: '0'.repeat(64),
    };
    await expect(
      prisma.assetDeviceLink.create({
        data: {
          ...data,
          assetId: winner,
          assignmentId: winningAssignment,
          userDeviceId: other,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    await expect(
      prisma.assetDeviceLink.create({
        data: {
          ...data,
          assetId: loser,
          assignmentId: losingAssignment,
          userDeviceId: d,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    await expect(
      prisma.assetDeviceLink.create({
        data: {
          ...data,
          assetId: loser,
          assignmentId: winningAssignment,
          userDeviceId: other,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
    await expect(
      prisma.assetAssignment.delete({ where: { id: winningAssignment } }),
    ).rejects.toMatchObject({ code: 'P2003' });
    await expect(
      prisma.userDevice.delete({ where: { id: d } }),
    ).rejects.toMatchObject({ code: 'P2003' });
    expect(
      (await view(loser).expect(200)).body.candidates.map(
        ({ id }: { id: string }) => id,
      ),
    ).not.toContain(d);

    const c = await makeAsset();
    const ac = await assign(c);
    const d1 = await device();
    const d2 = await device();
    const competing = await Promise.all([link(c, ac, d1), link(c, ac, d2)]);
    expect(competing.map(({ status }) => status).sort((x, y) => x - y)).toEqual(
      [201, 409],
    );

    const r = await makeAsset();
    const ar = await assign(r);
    const dr = await device();
    const [confirmation, returned] = await Promise.all([
      link(r, ar, dr),
      returnAsset(r, ar),
    ]);
    expect(returned.status).toBe(201);
    expect([201, 409]).toContain(confirmation.status);
    expect(
      await prisma.assetDeviceLink.count({
        where: { assetId: r, endedAt: null },
      }),
    ).toBe(0);
  });

  it('fails closed after real device invalidation, including revoke then verify before any inventory read', async () => {
    const remote = new RemoteSupportService(prisma);
    const sessions = new SessionService(prisma);
    const adminService = new AdminService(
      prisma,
      new AuthService(prisma, sessions),
      sessions,
    );
    const assetId = await makeAsset();
    const assignmentId = await assign(assetId);
    const d = await device();
    let saved = (await link(assetId, assignmentId, d).expect(201)).body;
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM asset_device_links WHERE id = ${String(saved.id)}::uuid FOR UPDATE`;
      // A security mutation must not need the blocked inventory row.
      await remote.updateMyDevice(
        actors.owner,
        d,
        UpdateDeviceDto.validate({ active: false }),
      );
    });
    expect((await view(assetId).expect(200)).body.link).toMatchObject({
      status: 'ENDED',
      endReason: 'DEVICE_DISABLED',
    });
    await remote.updateMyDevice(
      actors.owner,
      d,
      UpdateDeviceDto.validate({ active: true }),
    );
    expect((await view(assetId).expect(200)).body.link).toMatchObject({
      status: 'ENDED',
      endReason: 'DEVICE_ELIGIBILITY_CHANGED',
    });
    saved = (await link(assetId, assignmentId, d, saved.id).expect(201)).body;
    await remote.verifyDevice(
      actors.supervisor,
      d,
      VerifyDeviceDto.validate({
        verificationStatus: 'REVOKED',
        reason: 'QA revoke',
      }),
    );
    await remote.verifyDevice(
      actors.supervisor,
      d,
      VerifyDeviceDto.validate({
        verificationStatus: 'VERIFIED',
        reason: 'QA verified device in person',
        verificationMethod: 'IN_PERSON',
      }),
    );
    expect((await view(assetId).expect(200)).body.link).toMatchObject({
      id: saved.id,
      status: 'ENDED',
    });
    saved = (await link(assetId, assignmentId, d, saved.id).expect(201)).body;
    await adminService.updateDevice(
      actors.admin,
      d,
      UpdateAdminDeviceDto.validate({ active: false, reason: 'QA disable' }),
    );
    await adminService.updateDevice(
      actors.admin,
      d,
      UpdateAdminDeviceDto.validate({ active: true, reason: 'QA enable' }),
    );
    expect((await view(assetId).expect(200)).body.link).toMatchObject({
      id: saved.id,
      status: 'ENDED',
    });
    const unchanged = await prisma.userDevice.findUniqueOrThrow({
      where: { id: d },
    });
    expect(unchanged).toMatchObject({
      ownerId: actors.owner.id,
      active: true,
      verificationStatus: 'VERIFIED',
    });
  });
});
