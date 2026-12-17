import { randomUUID } from 'node:crypto';
import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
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
import { CategoriesService } from '../src/categories/categories.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { TicketsController } from '../src/tickets/tickets.controller.js';
import { TicketsService } from '../src/tickets/tickets.service.js';

describe('Requester asset-to-ticket flow in PostgreSQL', () => {
  it('looks up an asset outside the search limit, enforces its access at submission and scopes Ticket detail', async () => {
    const prisma = new PrismaService();
    const rollback = new Error('Rollback ticket asset fixtures');
    const tag = randomUUID();
    const categoryId = randomUUID();
    const assetId = randomUUID();
    const otherAssetId = randomUUID();
    const assignmentId = randomUUID();
    const actors = new Map<string, AuthenticatedUser>(
      (['requester', 'other', 'admin', 'supervisor'] as const).map((key) => [
        key,
        {
          id: randomUUID(),
          fullName: key,
          email: `${key}-${tag}@example.test`,
          roles: [
            key === 'admin'
              ? 'ADMIN'
              : key === 'supervisor'
                ? 'SUPERVISOR'
                : 'REQUESTER',
          ],
        },
      ]),
    );
    const requester = actors.get('requester')!;
    const admin = actors.get('admin')!;
    try {
      await expect(
        prisma.$transaction(
          async (tx) => {
            await tx.user.createMany({
              data: Array.from(actors.values(), ({ id, email, fullName }) => ({
                id,
                email,
                fullName,
                passwordHash: 'fixture-only',
              })),
            });
            await tx.category.create({
              data: {
                id: categoryId,
                name: `Ticket Asset QA ${tag}`,
                active: true,
              },
            });
            const assetCategory = await tx.assetCategory.create({
              data: { name: `Asset QA ${tag}` },
            });
            const assetBase = {
              categoryId: assetCategory.id,
              condition: 'GOOD' as const,
            };
            await tx.asset.createMany({
              data: [
                ...Array.from({ length: 20 }, (_, i) => ({
                  ...assetBase,
                  assetTag: `QA-${tag}-${i}`,
                  name: `A Shared ${tag} ${i}`,
                  sharedReportable: true,
                })),
                {
                  ...assetBase,
                  id: assetId,
                  name: `Z Assigned ${tag}`,
                  assetTag: `QA-${tag}-assigned`,
                  status: 'ASSIGNED',
                  manufacturer: 'QA Vendor',
                  model: 'QA Model',
                  location: 'QA Office',
                  serialNumber: `private-${tag}`,
                  notes: 'Private asset notes',
                },
                {
                  ...assetBase,
                  id: otherAssetId,
                  name: `Z Other ${tag}`,
                  assetTag: `QA-${tag}-other`,
                  status: 'ASSIGNED',
                },
              ],
            });
            await tx.assetAssignment.createMany({
              data: [
                {
                  id: assignmentId,
                  assetId,
                  userId: requester.id,
                  assignedById: admin.id,
                },
                {
                  assetId: otherAssetId,
                  userId: actors.get('other')!.id,
                  assignedById: admin.id,
                },
              ],
            });

            const db = tx as PrismaService;
            const tickets = new TicketsService(db, new CategoriesService(db));
            // This suite tests HTTP and database permissions, not background sweeps.
            vi.spyOn(tickets, 'onApplicationBootstrap').mockImplementation(
              () => {},
            );
            const module = await Test.createTestingModule({
              controllers: [AssetsController, TicketsController],
              providers: [
                RolesGuard,
                { provide: AssetsService, useValue: new AssetsService(db) },
                { provide: TicketsService, useValue: tickets },
              ],
            })
              .overrideGuard(AuthGuard)
              .useValue({
                canActivate(context: ExecutionContext) {
                  const req = context
                    .switchToHttp()
                    .getRequest<AuthenticatedRequest>();
                  const actor = actors.get(String(req.headers['x-test-user']));
                  if (!actor) throw new UnauthorizedException();
                  req.user = actor;
                  return true;
                },
              })
              .compile();
            const app = module.createNestApplication();
            try {
              await app.init();
              const http = () => request(app.getHttpServer());
              const lookup = (id: string, actor = 'requester') =>
                http()
                  .get('/api/v1/assets/search-for-ticket')
                  .set('x-test-user', actor)
                  .query({ assetId: id });
              const send = (id?: string) =>
                http()
                  .post('/api/v1/tickets')
                  .set('x-test-user', 'requester')
                  .send({
                    title: 'Device issue',
                    description: 'The screen flickers',
                    categoryId,
                    impact: 'MEDIUM',
                    urgency: 'MEDIUM',
                    ...(id ? { assetId: id } : {}),
                  });
              const list = await http()
                .get('/api/v1/assets/search-for-ticket')
                .set('x-test-user', 'requester')
                .query({ search: tag })
                .expect(200);
              expect(list.body).toHaveLength(20);
              expect(
                list.body.some(({ id }: { id: string }) => id === assetId),
              ).toBe(false);
              const linked = await lookup(assetId).expect(200);
              expect(linked.body).toHaveLength(1);
              expect(linked.body[0]).toMatchObject({
                id: assetId,
                assetTag: `QA-${tag}-assigned`,
              });
              expect(linked.body[0]).not.toHaveProperty('serialNumber');
              await lookup(otherAssetId).expect(200, []);
              await lookup(assetId, 'other').expect(200, []);
              await lookup(assetId, 'admin').expect(403);
              await lookup('not-a-uuid').expect(400);
              await send(otherAssetId)
                .expect(400)
                .expect(({ body }) => {
                  expect(body.code).toBe('TICKET_ASSET_UNAVAILABLE');
                });

              // No UserDevice/Agent fixture exists for this requester.
              expect(
                await tx.userDevice.count({ where: { ownerId: requester.id } }),
              ).toBe(0);
              const created = await send(assetId).expect(201);
              expect(created.body.assetId).toBe(assetId);
              const ticketPath = `/api/v1/tickets/${created.body.id}`;
              const detail = await http()
                .get(ticketPath)
                .set('x-test-user', 'requester')
                .query({ scope: 'requested' })
                .expect(200);
              expect(detail.body.asset).toMatchObject({
                manufacturer: 'QA Vendor',
                model: 'QA Model',
                condition: 'GOOD',
              });
              expect(detail.body.asset).not.toHaveProperty('serialNumber');
              expect(detail.body.asset).not.toHaveProperty('notes');
              await http()
                .get(ticketPath)
                .set('x-test-user', 'other')
                .query({ scope: 'requested' })
                .expect(404);

              await http()
                .post(`/api/v1/assets/${assetId}/return`)
                .set('x-test-user', 'admin')
                .send({ assignmentId, conditionAtReturn: 'GOOD' })
                .expect(201);
              await lookup(assetId).expect(200, []);
              await send(assetId)
                .expect(400)
                .expect(({ body }) => {
                  expect(body.code).toBe('TICKET_ASSET_UNAVAILABLE');
                });
              expect(
                await tx.ticket.count({ where: { requesterId: requester.id } }),
              ).toBe(1);
              await http()
                .get(ticketPath)
                .set('x-test-user', 'requester')
                .query({ scope: 'requested' })
                .expect(200)
                .expect(({ body }) => {
                  expect(body.assetId).toBe(assetId);
                  expect(body.asset).toBeNull();
                });
              await http()
                .get(ticketPath)
                .set('x-test-user', 'supervisor')
                .query({ scope: 'supervisor' })
                .expect(200)
                .expect(({ body }) => {
                  expect(body.asset).toMatchObject({ id: assetId });
                });
              const standalone = await send().expect(201);
              expect(standalone.body.assetId).toBeNull();
            } finally {
              await app.close();
            }
            throw rollback;
          },
          { timeout: 15_000 },
        ),
      ).rejects.toBe(rollback);
    } finally {
      await prisma.$disconnect();
    }
  });
});
