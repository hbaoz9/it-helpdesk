import { randomUUID } from 'node:crypto';
import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { deviceInvalidationDigest } from '../src/assets/asset-device-links.js';
import { AuthGuard } from '../src/auth/auth.guard.js';
import type { AuthenticatedRequest, AuthenticatedUser } from '../src/auth/auth.types.js';
import { RolesGuard } from '../src/auth/roles.guard.js';
import { CategoriesService } from '../src/categories/categories.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { TicketsController } from '../src/tickets/tickets.controller.js';
import { TicketsService } from '../src/tickets/tickets.service.js';

describe('Technician Insight (PostgreSQL)', () => {
  it('scopes metadata, separates result groups, protects handover snapshots and performs no writes', async () => {
    const prisma = new PrismaService();
    const rollback = new Error('rollback Insight QA');
    const users = new Map<string, AuthenticatedUser>();
    for (const [key, role] of [['tech', 'TECHNICIAN'], ['other', 'TECHNICIAN'], ['owner', 'REQUESTER']] as const) {
      const id = randomUUID();
      users.set(key, { id, roles: [role], fullName: key, email: `insight-${id}@example.test` });
    }
    const techId = users.get('tech')!.id;
    const ownerId = users.get('owner')!.id;
    try {
      await expect(prisma.$transaction(async (tx) => {
        await tx.user.createMany({ data: [...users.values()].map(({ id, email, fullName }) => (
          { id, email, fullName, passwordHash: 'fixture-only' }
        )) });
        const category = await tx.category.create({ data: { name: `Insight ${randomUUID()}` } });
        const assetCategory = await tx.assetCategory.create({ data: { name: `Insight ${randomUUID()}` } });
        const asset = await tx.asset.create({ data: {
          assetTag: `QA-${randomUUID()}`, name: 'QA asset', categoryId: assetCategory.id, status: 'ASSIGNED',
        } });
        const now = Date.now();
        const day = 86_400_000;
        const makeTicket = (title: string, fields: Partial<{
          assetId: string | null; assigneeId: string; createdAt: Date;
          type: 'SERVICE_REQUEST'; status: 'REJECTED';
        }> = {}) => tx.ticket.create({ data: {
          title, code: `QA-${randomUUID()}`, description: 'Private fixture text',
          impact: 'LOW', urgency: 'LOW', priority: 'P4', categoryId: category.id,
          requesterId: ownerId, assigneeId: techId, assetId: asset.id, ...fields,
        } });
        const current = await makeTicket('current');
        const previousHandover = await makeTicket('before handover', { createdAt: new Date(now - 40 * day) });
        const noAsset = await makeTicket('without asset', { assetId: null });
        const privateTicket = await makeTicket('outside scope', { assigneeId: users.get('other')!.id });
        await makeTicket('rejected', { status: 'REJECTED' });
        await makeTicket('request', { type: 'SERVICE_REQUEST' });
        const recent: { id: string }[] = [];
        for (let i = 1; i <= 5; i++) {
          recent.push(await makeTicket(`same asset ${i}`, { createdAt: new Date(now - i * day) }));
        }
        const assignment = await tx.assetAssignment.create({ data: {
          assetId: asset.id, userId: ownerId, assignedById: techId, assignedAt: new Date(now - 35 * day),
        } });
        const device = await tx.userDevice.create({ data: { ownerId, label: 'QA device', verificationStatus: 'VERIFIED' } });
        const link = await tx.assetDeviceLink.create({ data: {
          assetId: asset.id, assignmentId: assignment.id, userDeviceId: device.id, confirmedById: techId,
          deviceInvalidationDigest: await deviceInvalidationDigest(tx, device.id),
        } });
        const db = tx as PrismaService;
        const service = new TicketsService(db, new CategoriesService(db));
        vi.spyOn(service, 'onApplicationBootstrap').mockImplementation(() => {});
        const module = await Test.createTestingModule({
          controllers: [TicketsController],
          providers: [RolesGuard, { provide: TicketsService, useValue: service }],
        }).overrideGuard(AuthGuard).useValue({
          canActivate(context: ExecutionContext) {
            const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
            const actor = users.get(String(req.headers['x-test-user']));
            if (!actor) throw new UnauthorizedException();
            req.user = actor;
            return true;
          },
        }).compile();
        const app = module.createNestApplication();
        await app.init();
        try {
          const http = () => request(app.getHttpServer());
          const detail = (id: string) => http().get(`/api/v1/tickets/${id}?scope=assigned`).set('x-test-user', 'tech');
          const insight = (id: string, who = 'tech') => http().get(`/api/v1/tickets/${id}/technician-insight`).set('x-test-user', who);
          const before = await tx.ticket.findMany({ where: { categoryId: category.id }, orderBy: { id: 'asc' } });
          await detail(current.id).expect(200).expect(({ body }) => expect(body.asset?.hardware).toBeNull());
          await tx.assetHardwareSnapshot.create({ data: {
            linkId: link.id, revision: 1, submissionId: randomUUID(), consentVersion: 1,
            schemaVersion: 1, actorId: ownerId, receivedAt: new Date(now), hostname: 'private-host', osName: 'QA OS',
          } });
          await detail(current.id).expect(200).expect(({ body }) => {
            expect(body.asset?.hardware).toMatchObject({ osName: 'QA OS' });
            expect(body.asset?.hardware).not.toHaveProperty('hostname');
          });
          await detail(previousHandover.id).expect(200).expect(({ body }) => expect(body.asset?.hardware).toBeNull());
          await insight(current.id).expect(200).expect(({ body }) => {
            expect(body.assetAttention.recentCount).toBe(5);
            expect(body.recent.map(({ id }: { id: string }) => id)).toEqual(recent.map(({ id }) => id));
            expect(body.references).toMatchObject([
              { id: previousHandover.id, match: 'asset' }, { id: noAsset.id, match: 'category' },
            ]);
            expect([...body.recent, ...body.references].map(Object.keys)).toEqual([
              ...Array.from({ length: 5 }, () => ['id', 'code', 'title', 'status', 'createdAt']),
              ...Array.from({ length: 2 }, () => ['id', 'code', 'title', 'status', 'createdAt', 'match']),
            ]);
          });
          await insight(noAsset.id).expect(200).expect(({ body }) => {
            expect(body.assetAttention).toBeNull();
            expect(body.recent).toEqual([]);
            expect(body.references).toHaveLength(3);
            expect(body.references.every(({ match }: { match: string }) => match === 'category')).toBe(true);
          });
          await insight(privateTicket.id).expect(404);
          await detail(privateTicket.id).expect(404);
          await detail(noAsset.id).expect(200).expect(({ body }) => expect(body.asset).toBeNull());
          await tx.assetDeviceLink.update({ where: { id: link.id }, data: { endedAt: new Date(), endReason: 'ASSET_RETURNED' } });
          await detail(current.id).expect(200).expect(({ body }) => expect(body.asset?.hardware).toBeNull());
          await insight(current.id, 'other').expect(404);
          await insight(current.id, 'owner').expect(403);
          expect(await tx.ticket.findMany({ where: { categoryId: category.id }, orderBy: { id: 'asc' } })).toEqual(before);
        } finally {
          await app.close();
        }
        throw rollback;
      }, { timeout: 15_000 })).rejects.toBe(rollback);
    } finally {
      await prisma.$disconnect();
    }
  });
});
