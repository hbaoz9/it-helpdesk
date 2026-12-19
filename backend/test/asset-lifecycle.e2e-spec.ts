import { randomUUID } from 'node:crypto';
import {
  UnauthorizedException,
  type ExecutionContext,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AssetsController } from '../src/assets/assets.controller.js';
import { AssetsService } from '../src/assets/assets.service.js';
import { AuthGuard } from '../src/auth/auth.guard.js';
import type {
  AuthenticatedRequest,
  AuthenticatedUser,
} from '../src/auth/auth.types.js';
import { RolesGuard } from '../src/auth/roles.guard.js';
import type { AssetCondition } from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Asset lifecycle in PostgreSQL', () => {
  const prisma = new PrismaService();
  const tag = randomUUID();
  const categoryId = randomUUID();
  const ticketCategoryId = randomUUID();
  const assetIds: string[] = [];
  let app: INestApplication | undefined;

  const actors = new Map<string, AuthenticatedUser>();
  for (const role of [
    'ADMIN',
    'REQUESTER',
    'TECHNICIAN',
    'SUPERVISOR',
  ] as const) {
    actors.set(role, {
      id: randomUUID(),
      email: `${role.toLowerCase()}-${tag}@example.test`,
      fullName: role,
      roles: [role],
    });
  }
  const userId = actors.get('REQUESTER')!.id;

  beforeAll(async () => {
    const requesterRole = await prisma.role.findUniqueOrThrow({
      where: { code: 'REQUESTER' },
    });
    await prisma.user.createMany({
      data: Array.from(actors.values(), ({ id, email, fullName }) => ({
        id,
        email,
        fullName,
        passwordHash: 'fixture-only',
        active: true,
      })),
    });
    await prisma.userRole.create({
      data: { userId, roleId: requesterRole.id },
    });
    await prisma.assetCategory.create({
      data: { id: categoryId, name: `Asset lifecycle QA ${tag}` },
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
          const actor = actors.get(String(req.headers['x-test-role']));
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
    const where = { assetId: { in: assetIds } };
    const actorIds = Array.from(actors.values(), ({ id }) => id);
    try {
      await prisma.ticket.deleteMany({ where: { ...where, categoryId: ticketCategoryId } });
      await prisma.category.deleteMany({ where: { id: ticketCategoryId } });
      await prisma.assetHistory.deleteMany({ where });
      await prisma.assetMaintenance.deleteMany({ where });
      await prisma.assetAssignment.deleteMany({ where });
      await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
      await prisma.assetCategory.deleteMany({ where: { id: categoryId } });
      await prisma.userRole.deleteMany({ where: { userId: { in: actorIds } } });
      await prisma.user.deleteMany({ where: { id: { in: actorIds } } });
    } finally {
      try {
        await app?.close();
      } finally {
        await prisma.$disconnect();
      }
    }
  });

  const http = () => request(app!.getHttpServer());
  const path = (id: string) => `/api/v1/assets/${id}`;
  async function asset(condition: AssetCondition = 'GOOD') {
    const id = randomUUID();
    assetIds.push(id);
    await prisma.asset.create({
      data: {
        id,
        assetTag: `QA-${id}`,
        name: 'QA laptop',
        categoryId,
        condition,
      },
    });
    return id;
  }
  const state = (id: string) =>
    prisma.asset.findUniqueOrThrow({
      where: { id },
      select: { status: true, condition: true },
    });
  const openAssignments = (assetId: string) =>
    prisma.assetAssignment.count({ where: { assetId, returnedAt: null } });
  const assign = (id: string, role = 'ADMIN') =>
    http()
      .post(`${path(id)}/assign`)
      .set('x-test-role', role)
      .send({ userId });
  const returnAsset = (id: string, body: object) =>
    http()
      .post(`${path(id)}/return`)
      .set('x-test-role', 'ADMIN')
      .send(body);
  async function schedule(id: string) {
    const response = await http()
      .post(`${path(id)}/maintenance`)
      .set('x-test-role', 'ADMIN')
      .send({ title: 'QA inspection', type: 'INSPECTION' })
      .expect(201);
    return String(response.body.id);
  }
  const maintenance = (
    id: string,
    record: string,
    body: object,
    role = 'ADMIN',
  ) =>
    http()
      .patch(`${path(id)}/maintenance/${record}`)
      .set('x-test-role', role)
      .send(body);

  it('counts only recent incidents for authorized staff without changing asset or tickets', async () => {
    const assetId = await asset();
    const unrelatedAssetId = await asset();
    await prisma.category.create({
      data: { id: ticketCategoryId, name: `Asset attention QA ${tag}` },
    });
    const base = {
      assetId, categoryId: ticketCategoryId, requesterId: userId,
      title: 'QA incident', description: 'Asset attention fixture',
      impact: 'LOW', urgency: 'LOW', priority: 'P4', type: 'INCIDENT',
    } as const;
    await prisma.ticket.createMany({
      data: [
        { ...base, code: `QA-new-${tag}` },
        { ...base, code: `QA-closed-${tag}`, status: 'CLOSED' },
        { ...base, code: `QA-rejected-${tag}`, status: 'REJECTED' },
        { ...base, code: `QA-service-${tag}`, type: 'SERVICE_REQUEST' },
        { ...base, code: `QA-other-${tag}`, assetId: unrelatedAssetId },
        { ...base, code: `QA-old-${tag}`, createdAt: new Date(Date.now() - 31 * 86_400_000) },
      ],
    });
    await http().get(path(assetId)).set('x-test-role', 'ADMIN').expect(200)
      .expect(({ body }) => expect(body).toMatchObject({ recentIncidentCount: 2 }));
    await prisma.ticket.create({
      data: { ...base, code: `QA-reopened-${tag}`, status: 'TRIAGED', version: 3 },
    });
    const assetBefore = await prisma.asset.findUniqueOrThrow({ where: { id: assetId } });
    const ticketsBefore = await prisma.ticket.findMany({ where: { assetId }, orderBy: { id: 'asc' } });
    for (const role of ['ADMIN', 'SUPERVISOR']) {
      await http().get(path(assetId)).set('x-test-role', role).expect(200)
        .expect(({ body }) => expect(body).toMatchObject({ recentIncidentCount: 3, warrantyAttention: null }));
    }
    await http().get(path(assetId)).set('x-test-role', 'TECHNICIAN').expect(403);
    await http().get(path(assetId)).set('x-test-role', 'REQUESTER').expect(403)
      .expect(({ body }) => expect(body).not.toHaveProperty('recentIncidentCount'));
    expect(await prisma.asset.findUniqueOrThrow({ where: { id: assetId } })).toEqual(assetBefore);
    expect(await prisma.ticket.findMany({ where: { assetId }, orderBy: { id: 'asc' } })).toEqual(ticketsBefore);
  });

  it('blocks poor/damaged assets over HTTP and preserves damaged return history and roles', async () => {
    for (const condition of ['POOR', 'DAMAGED'] as const) {
      const id = await asset(condition);
      await assign(id).expect(409);
      expect(await openAssignments(id)).toBe(0);
    }
    const id = await asset();
    await assign(id, 'REQUESTER').expect(403);
    await assign(id, 'TECHNICIAN').expect(403);
    const assigned = await assign(id).expect(201);
    expect(assigned.body).toMatchObject({
      userId,
      conditionAtAssignment: 'GOOD',
    });
    await returnAsset(id, { assignmentId: assigned.body.id }).expect(400);
    await returnAsset(id, {
      assignmentId: randomUUID(),
      conditionAtReturn: 'DAMAGED',
    }).expect(409);
    expect(await openAssignments(id)).toBe(1);
    await returnAsset(id, {
      assignmentId: assigned.body.id,
      conditionAtReturn: 'DAMAGED',
    }).expect(201);
    expect(await openAssignments(id)).toBe(0);
    expect(await state(id)).toEqual({
      status: 'AVAILABLE',
      condition: 'DAMAGED',
    });
    await assign(id).expect(409);
    expect(
      await prisma.assetAssignment.findUniqueOrThrow({
        where: { id: assigned.body.id },
      }),
    ).toMatchObject({
      conditionAtReturn: 'DAMAGED',
      returnedAt: expect.any(Date),
    });
    expect(
      (await prisma.assetHistory.findMany({ where: { assetId: id } })).map(
        ({ action }) => action,
      ),
    ).toEqual(expect.arrayContaining(['ASSIGNED', 'RETURNED']));
  });

  it('denies maintenance writes without changing the asset, records or history, including legacy creator', async () => {
    const assetId = await asset();
    const adminRecord = await schedule(assetId);
    const legacyRecord = await schedule(assetId);
    await prisma.assetMaintenance.update({ where: { id: legacyRecord }, data: { createdById: actors.get('TECHNICIAN')!.id } });
    const snapshot = async () => ({
      asset: await prisma.asset.findUniqueOrThrow({ where: { id: assetId } }),
      maintenance: await prisma.assetMaintenance.findMany({ where: { assetId }, orderBy: { id: 'asc' } }),
      history: await prisma.assetHistory.findMany({ where: { assetId }, orderBy: { id: 'asc' } }),
    });
    const before = await snapshot();
    await http().post(`${path(assetId)}/maintenance`).set('x-test-role', 'TECHNICIAN').send({ title: 'QA inspection' }).expect(403);
    for (const record of [adminRecord, legacyRecord]) {
      await maintenance(assetId, record, { status: 'IN_PROGRESS' }, 'TECHNICIAN').expect(403);
    }
    expect(await snapshot()).toEqual(before);
  });

  it('keeps schedules separate, requires a return before start and records condition only on completion', async () => {
    const id = await asset();
    const first = await schedule(id);
    expect(await state(id)).toEqual({ status: 'AVAILABLE', condition: 'GOOD' });
    const assigned = await assign(id).expect(201);
    const second = await schedule(id);
    expect(await state(id)).toEqual({ status: 'ASSIGNED', condition: 'GOOD' });
    expect(await openAssignments(id)).toBe(1);
    await maintenance(
      id,
      first,
      { status: 'IN_PROGRESS' },
      'SUPERVISOR',
    ).expect(403);
    await maintenance(id, first, { status: 'IN_PROGRESS' }).expect(409);
    await maintenance(id, second, {
      status: 'COMPLETED',
      conditionAfterMaintenance: 'GOOD',
    }).expect(409);
    await returnAsset(id, {
      assignmentId: assigned.body.id,
      conditionAtReturn: 'DAMAGED',
    }).expect(201);
    const started = await maintenance(id, first, {
      status: 'IN_PROGRESS',
    }).expect(200);
    expect(started.body.startedAt).toEqual(expect.any(String));
    expect(await state(id)).toEqual({
      status: 'UNDER_MAINTENANCE',
      condition: 'DAMAGED',
    });
    await maintenance(id, second, { status: 'IN_PROGRESS' }).expect(409);
    await maintenance(id, first, { status: 'COMPLETED' }).expect(400);
    expect(await state(id)).toEqual({
      status: 'UNDER_MAINTENANCE',
      condition: 'DAMAGED',
    });
    const completed = await maintenance(id, first, {
      status: 'COMPLETED',
      conditionAfterMaintenance: 'FAIR',
    }).expect(200);
    expect(completed.body.completedAt).toEqual(expect.any(String));
    expect(await state(id)).toEqual({ status: 'AVAILABLE', condition: 'FAIR' });
    expect(
      await prisma.assetMaintenance.findUnique({ where: { id: second } }),
    ).toMatchObject({ status: 'SCHEDULED' });
    expect(
      (
        await prisma.assetHistory.findMany({
          where: { assetId: id, action: 'MAINTENANCE_UPDATED' },
        })
      ).some(
        ({ details }) =>
          (details as { conditionAfterMaintenance?: string })
            .conditionAfterMaintenance === 'FAIR',
      ),
    ).toBe(true);
    await assign(id).expect(201);
  });

  it('preserves damaged condition on cancellation and does not automatically repair legacy state', async () => {
    const id = await asset('DAMAGED');
    const first = await schedule(id);
    const other = await schedule(id);
    await maintenance(id, first, { status: 'IN_PROGRESS' }).expect(200);
    await maintenance(id, other, { status: 'CANCELLED' }).expect(200);
    expect(await state(id)).toEqual({
      status: 'UNDER_MAINTENANCE',
      condition: 'DAMAGED',
    });
    await maintenance(id, first, { status: 'CANCELLED' }).expect(200);
    expect(await state(id)).toEqual({
      status: 'AVAILABLE',
      condition: 'DAMAGED',
    });
    await assign(id).expect(409);

    const legacy = await schedule(id);
    await prisma.asset.update({
      where: { id },
      data: { status: 'UNDER_MAINTENANCE' },
    });
    await maintenance(id, legacy, { status: 'IN_PROGRESS' }).expect(409);
    await maintenance(id, legacy, { status: 'CANCELLED' }).expect(200);
    expect(await state(id)).toEqual({
      status: 'UNDER_MAINTENANCE',
      condition: 'DAMAGED',
    });

    const inconsistent = await asset();
    const active = await schedule(inconsistent);
    await maintenance(inconsistent, active, { status: 'IN_PROGRESS' }).expect(
      200,
    );
    await prisma.asset.update({
      where: { id: inconsistent },
      data: { status: 'AVAILABLE' },
    });
    await assign(inconsistent).expect(409);
    expect(await openAssignments(inconsistent)).toBe(0);

    const duplicated = await asset();
    const original = await schedule(duplicated);
    const extra = await schedule(duplicated);
    await maintenance(duplicated, original, { status: 'IN_PROGRESS' }).expect(
      200,
    );
    await prisma.assetMaintenance.update({
      where: { id: extra },
      data: { status: 'IN_PROGRESS', startedAt: new Date() },
    });
    await maintenance(duplicated, original, { status: 'CANCELLED' }).expect(
      200,
    );
    expect((await state(duplicated)).status).toBe('UNDER_MAINTENANCE');
    await assign(duplicated).expect(409);
    await maintenance(duplicated, extra, {
      status: 'COMPLETED',
      conditionAfterMaintenance: 'GOOD',
    }).expect(200);
    expect((await state(duplicated)).status).toBe('AVAILABLE');
  });

  it('serializes competing assignments, return/start and assignment/start without contradictory records', async () => {
    const id = await asset();
    const plan = await schedule(id);
    const assignments = await Promise.all([assign(id), assign(id)]);
    expect(
      assignments.map(({ status }) => status).sort((a, b) => a - b),
    ).toEqual([201, 409]);
    expect(await openAssignments(id)).toBe(1);
    const [returned, started] = await Promise.all([
      returnAsset(id, {
        assignmentId: assignments.find(({ status }) => status === 201)!.body.id,
        conditionAtReturn: 'GOOD',
      }),
      maintenance(id, plan, { status: 'IN_PROGRESS' }),
    ]);
    expect(returned.status).toBe(201);
    expect([200, 409]).toContain(started.status);
    expect(await openAssignments(id)).toBe(0);
    expect((await state(id)).status).toBe(
      started.status === 200 ? 'UNDER_MAINTENANCE' : 'AVAILABLE',
    );

    const competingId = await asset();
    const competingPlan = await schedule(competingId);
    const [assignResponse, startResponse] = await Promise.all([
      assign(competingId),
      maintenance(competingId, competingPlan, { status: 'IN_PROGRESS' }),
    ]);
    const assignedWon = assignResponse.status === 201;
    expect(assignResponse.status).toBe(assignedWon ? 201 : 409);
    expect(startResponse.status).toBe(assignedWon ? 409 : 200);
    expect(await openAssignments(competingId)).toBe(assignedWon ? 1 : 0);
    expect((await state(competingId)).status).toBe(
      assignedWon ? 'ASSIGNED' : 'UNDER_MAINTENANCE',
    );
  });
});
