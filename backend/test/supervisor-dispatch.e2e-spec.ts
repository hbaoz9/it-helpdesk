import { randomUUID } from 'node:crypto';
import {
  UnauthorizedException,
  type ExecutionContext,
  type INestApplication,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { AuthenticatedRequest, AuthenticatedUser } from '../src/auth/auth.types.js';
import { AuthGuard } from '../src/auth/auth.guard.js';
import { RolesGuard } from '../src/auth/roles.guard.js';
import { CategoriesService } from '../src/categories/categories.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { CreateTicketDto } from '../src/tickets/dto/create-ticket.dto.js';
import {
  AssignTicketDto,
  OverridePriorityDto,
  TriageTicketDto,
} from '../src/tickets/dto/supervisor-ticket.dto.js';
import { TicketQueryDto } from '../src/tickets/dto/ticket-query.dto.js';
import { TicketTextActionDto } from '../src/tickets/dto/ticket-text-action.dto.js';
import { TicketsController } from '../src/tickets/tickets.controller.js';
import { TicketsService } from '../src/tickets/tickets.service.js';

describe('SUP-06 Supervisor Dispatch, Technician Visibility, Audit, Notifications & SLA (e2e)', () => {
  it('completes triage -> assign -> override priority -> reassign -> resolve and keeps Technician, Audit, Notifications, and Dashboard SLA in sync', async () => {
    const prisma = new PrismaService();
    const categoriesService = new CategoriesService(prisma);
    const ticketsService = new TicketsService(prisma, categoriesService);

    await prisma.$connect();

    const tag = randomUUID();
    const createdUserIds: string[] = [];
    let categoryId: string | null = null;
    let assetCategoryId: string | null = null;
    let assetId: string | null = null;
    let ticketId: string | null = null;
    let createdP3Policy = false;
    let apiApp: INestApplication | null = null;

    try {
      // Ensure roles and P3 SLA policy exist
      const roles = await Promise.all(
        (['REQUESTER', 'SUPERVISOR', 'TECHNICIAN'] as const).map((code) =>
          prisma.role.upsert({
            where: { code },
            update: {},
            create: { code, name: code },
          }),
        ),
      );
      const roleByCode = new Map(roles.map((r) => [r.code, r.id]));

      const existingP3Policy = await prisma.slaPolicy.findUnique({
        where: { priority: 'P3' },
      });
      if (!existingP3Policy) {
        await prisma.slaPolicy.create({
          data: {
            priority: 'P3',
            responseMinutes: 240,
            resolutionMinutes: 1440,
            revision: 1,
            active: true,
          },
        });
        createdP3Policy = true;
      }

      const makeUser = async (
        prefix: string,
        roleCode: 'REQUESTER' | 'SUPERVISOR' | 'TECHNICIAN',
      ) => {
        const user = await prisma.user.create({
          data: {
            email: `${prefix}-${tag}@example.test`,
            fullName: `${prefix} ${tag.slice(0, 6)}`,
            passwordHash: 'e2e-test-only',
            active: true,
            userRoles: {
              create: [{ roleId: roleByCode.get(roleCode)! }],
            },
          },
        });
        createdUserIds.push(user.id);
        return {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          roles: [roleCode],
        };
      };

      const requester = await makeUser('sup06-req', 'REQUESTER');
      const otherRequester = await makeUser('sup06-other-req', 'REQUESTER');
      const supervisor = await makeUser('sup06-sup', 'SUPERVISOR');
      const tech1 = await makeUser('sup06-tech1', 'TECHNICIAN');
      const tech2 = await makeUser('sup06-tech2', 'TECHNICIAN');
      const usersById = new Map<string, AuthenticatedUser>(
        [requester, otherRequester, supervisor, tech1, tech2].map((user) => [
          user.id,
          user,
        ]),
      );

      const testModule = await Test.createTestingModule({
        controllers: [TicketsController],
        providers: [
          CategoriesService,
          RolesGuard,
          TicketsService,
          { provide: PrismaService, useValue: prisma },
          { provide: Reflector, useValue: new Reflector() },
        ],
      })
        .overrideGuard(AuthGuard)
        .useValue({
          canActivate(context: ExecutionContext) {
            const req =
              context.switchToHttp().getRequest<AuthenticatedRequest>();
            const id = req.headers['x-test-user'];
            const user = typeof id === 'string' ? usersById.get(id) : undefined;
            if (!user) throw new UnauthorizedException();
            req.user = user;
            return true;
          },
        })
        .compile();
      apiApp = testModule.createNestApplication();
      await apiApp.init();

      const category = await prisma.category.create({
        data: { name: `SUP06 QA ${tag}`, active: true },
      });
      categoryId = category.id;
      const assetCategory = await prisma.assetCategory.create({
        data: { name: `SUP06 Asset QA ${tag}` },
      });
      assetCategoryId = assetCategory.id;
      const asset = await prisma.asset.create({
        data: {
          assetTag: `SUP06-${tag}`,
          name: `SUP06 Test Asset ${tag}`,
          categoryId: assetCategory.id,
          sharedReportable: true,
        },
      });
      assetId = asset.id;

      const beforeDashboard = await ticketsService.getSupervisorDashboard(supervisor);

      // 1. Requester creates Ticket (NEW, P3)
      const created = await ticketsService.create(
        requester,
        CreateTicketDto.validate({
          title: `SUP-06 VPN E2E ${tag}`,
          description: 'Cannot connect to office VPN from laptop',
          categoryId: category.id,
          assetId: asset.id,
          impact: 'MEDIUM',
          urgency: 'MEDIUM',
        }),
      );
      ticketId = created.id;
      expect(created.status).toBe('NEW');
      expect(created.priority).toBe('P3');
      expect(created.assetId).toBe(asset.id);

      const requesterPage = await ticketsService.findAll(
        requester,
        TicketQueryDto.validate({
          scope: 'requested',
          categoryId: category.id,
          page: '1',
          limit: '1',
        }),
      );
      expect(requesterPage.map((ticket) => ticket.id)).toEqual([created.id]);
      await expect(
        ticketsService.findAll(
          requester,
          TicketQueryDto.validate({
            scope: 'requested',
            categoryId: category.id,
            page: '2',
            limit: '1',
          }),
        ),
      ).resolves.toEqual([]);
      await expect(
        ticketsService.findAll(
          otherRequester,
          TicketQueryDto.validate({ scope: 'requested', categoryId: category.id }),
        ),
      ).resolves.toEqual([]);

      const requesterDetail = await ticketsService.findById(
        requester,
        created.id,
        'requested',
      );
      expect(requesterDetail.asset).toMatchObject({
        id: asset.id,
        assetTag: asset.assetTag,
        category: { id: assetCategory.id, name: assetCategory.name },
      });

      const requesterApiResponse = await request(apiApp.getHttpServer())
        .get('/api/v1/tickets')
        .set('x-test-user', requester.id)
        .query({ scope: 'requested', limit: 5 })
        .expect(200);
      expect(requesterApiResponse.body.map((ticket: { id: string }) => ticket.id))
        .toEqual([created.id]);
      await request(apiApp.getHttpServer())
        .get('/api/v1/tickets')
        .set('x-test-user', otherRequester.id)
        .query({ scope: 'requested', limit: 5 })
        .expect(200)
        .expect([]);
      await request(apiApp.getHttpServer())
        .get('/api/v1/tickets')
        .set('x-test-user', tech1.id)
        .query({ scope: 'requested', limit: 5 })
        .expect(403);

      const viewQuery = {
        scope: 'supervisor',
        supervisorView: 'QUEUE',
        categoryId: category.id,
        search: category.name,
      };
      const queueResponse = await request(apiApp.getHttpServer())
        .get('/api/v1/tickets')
        .set('x-test-user', supervisor.id)
        .query({ ...viewQuery, page: 1, limit: 8 })
        .expect(200);
      expect(queueResponse.body.map((ticket: { id: string }) => ticket.id)).toEqual([created.id]);
      await request(apiApp.getHttpServer())
        .get('/api/v1/tickets/supervisor/count')
        .set('x-test-user', supervisor.id)
        .query(viewQuery)
        .expect(200, { total: 1 });
      await request(apiApp.getHttpServer())
        .get('/api/v1/tickets')
        .set('x-test-user', tech1.id)
        .query(viewQuery)
        .expect(403);
      await request(apiApp.getHttpServer())
        .get('/api/v1/tickets/supervisor/count')
        .set('x-test-user', requester.id)
        .query(viewQuery)
        .expect(403);
      await request(apiApp.getHttpServer())
        .get('/api/v1/tickets/supervisor/count')
        .set('x-test-user', supervisor.id)
        .query({ ...viewQuery, scope: 'requested' })
        .expect(400);
      await request(apiApp.getHttpServer())
        .get('/api/v1/tickets')
        .set('x-test-user', supervisor.id)
        .query({ ...viewQuery, status: 'CLOSED' })
        .expect(400);

      const afterCreateDashboard =
        await ticketsService.getSupervisorDashboard(supervisor);
      expect(afterCreateDashboard.totalTickets).toBe(beforeDashboard.totalTickets + 1);
      expect(afterCreateDashboard.unassignedCount).toBe(
        beforeDashboard.unassignedCount + 1,
      );
      expect(afterCreateDashboard.triageQueueCount).toBe(
        beforeDashboard.triageQueueCount + 1,
      );
      expect(afterCreateDashboard.sla.onTrack).toBe(beforeDashboard.sla.onTrack + 1);

      // 2. Supervisor filters unassigned NEW ticket with SLA snapshot
      const unassignedMatches = await ticketsService.findAll(
        supervisor,
        TicketQueryDto.validate({
          scope: 'supervisor',
          status: 'NEW',
          priority: 'P3',
          assigneeId: 'UNASSIGNED',
          categoryId: category.id,
        }),
      );
      expect(unassignedMatches.map((t) => t.id)).toEqual([created.id]);
      const unassignedMatch = unassignedMatches[0] as
        | (typeof unassignedMatches)[number] & {
            sla: { overallStatus: string } | null;
          }
        | undefined;
      expect(unassignedMatch?.sla?.overallStatus).toBe('ON_TRACK');
      const dispatcherPage = await ticketsService.findAll(
        supervisor,
        TicketQueryDto.validate({
          scope: 'supervisor',
          categoryId: category.id,
          page: '1',
          limit: '1',
        }),
      );
      expect(dispatcherPage.map((ticket) => ticket.id)).toEqual([created.id]);
      await expect(
        ticketsService.findAll(
          supervisor,
          TicketQueryDto.validate({
            scope: 'supervisor',
            categoryId: category.id,
            page: '2',
            limit: '1',
          }),
        ),
      ).resolves.toEqual([]);
      const dispatcherApiResponse = await request(apiApp.getHttpServer())
        .get('/api/v1/tickets')
        .set('x-test-user', supervisor.id)
        .query({ scope: 'supervisor', limit: 100 })
        .expect(200);
      expect(
        dispatcherApiResponse.body.some(
          (ticket: { id: string }) => ticket.id === created.id,
        ),
      ).toBe(true);
      await request(apiApp.getHttpServer())
        .get('/api/v1/tickets/supervisor/technicians')
        .set('x-test-user', supervisor.id)
        .expect(200);

      // 3. Supervisor triages NEW -> TRIAGED
      const triaged = await ticketsService.triageTicket(
        supervisor,
        created.id,
        TriageTicketDto.validate({
          version: created.version,
          impact: 'MEDIUM',
          urgency: 'MEDIUM',
          reason: 'Xác nhận lỗi VPN',
        }),
      );
      expect(triaged.status).toBe('TRIAGED');

      // 4. Supervisor assigns TRIAGED -> ASSIGNED (Tech 1)
      const assigned = await ticketsService.assignTicket(
        supervisor,
        created.id,
        AssignTicketDto.validate({
          version: triaged.version,
          assigneeId: tech1.id,
          reason: 'Giao kỹ thuật mạng ca sáng',
        }),
      );
      expect(assigned.status).toBe('ASSIGNED');
      expect(assigned.assignee?.id).toBe(tech1.id);

      // Verify Tech 1 sees the assigned Ticket in Technician workspace API
      const tech1Tickets = await ticketsService.findAll(
        tech1,
        TicketQueryDto.validate({ scope: 'assigned', categoryId: category.id }),
      );
      expect(tech1Tickets.map((t) => t.id)).toEqual([created.id]);
      const technicianApiResponse = await request(apiApp.getHttpServer())
        .get('/api/v1/tickets')
        .set('x-test-user', tech1.id)
        .query({ scope: 'assigned', limit: 100 })
        .expect(200);
      expect(technicianApiResponse.body.map((ticket: { id: string }) => ticket.id))
        .toContain(created.id);
      await request(apiApp.getHttpServer())
        .get('/api/v1/tickets/technician/summary')
        .set('x-test-user', tech1.id)
        .expect(200);
      await expect(
        ticketsService.findAll(
          tech1,
          TicketQueryDto.validate({
            scope: 'assigned',
            categoryId: category.id,
            page: '2',
            limit: '1',
          }),
        ),
      ).resolves.toEqual([]);

      // Verify Dashboard reflects assignment accurately
      const afterAssignDashboard =
        await ticketsService.getSupervisorDashboard(supervisor);
      expect(afterAssignDashboard.triageQueueCount).toBe(
        beforeDashboard.triageQueueCount,
      );
      expect(afterAssignDashboard.unassignedCount).toBe(
        beforeDashboard.unassignedCount,
      );
      expect(afterAssignDashboard.inProgressCount).toBe(
        beforeDashboard.inProgressCount + 1,
      );
      const tech1Workload = afterAssignDashboard.workloadByTechnician.find(
        (w) => w.id === tech1.id,
      );
      expect(tech1Workload?.activeAssignedCount).toBe(1);
      expect(tech1Workload?.assignedCount).toBe(1);

      // 5. Supervisor overrides Priority P3 -> P1 with mandatory reason
      const overridden = await ticketsService.overridePriority(
        supervisor,
        created.id,
        OverridePriorityDto.validate({
          version: assigned.version,
          priority: 'P1',
          reason: 'Ảnh hưởng phòng kế toán chốt sổ',
        }),
      );
      expect(overridden.priority).toBe('P1');

      // 6. Supervisor reassigns to Tech 2
      const reassigned = await ticketsService.assignTicket(
        supervisor,
        created.id,
        AssignTicketDto.validate({
          version: overridden.version,
          assigneeId: tech2.id,
          reason: 'Điều chuyển ca chiều',
        }),
      );
      expect(reassigned.assignee?.id).toBe(tech2.id);

      // Tech 2 now sees Ticket, Tech 1 no longer sees Ticket
      const tech1AfterReassign = await ticketsService.findAll(
        tech1,
        TicketQueryDto.validate({ scope: 'assigned', categoryId: category.id }),
      );
      const tech2AfterReassign = await ticketsService.findAll(
        tech2,
        TicketQueryDto.validate({ scope: 'assigned', categoryId: category.id }),
      );
      expect(tech1AfterReassign).toEqual([]);
      expect(tech2AfterReassign.map((t) => t.id)).toEqual([created.id]);

      // Verify AuditLog records exist for triage, assign, priority override, reassign
      const auditLogs = await ticketsService.getSupervisorTicketAuditLogs(
        supervisor,
        created.id,
      );
      expect(auditLogs.map((a) => a.action)).toEqual([
        'TICKET_REASSIGNED',
        'TICKET_PRIORITY_OVERRIDDEN',
        'TICKET_ASSIGNED',
        'TICKET_TRIAGED',
      ]);

      // Verify Notifications were persisted for Tech 1, Tech 2, and Requester
      const notifications = await prisma.notification.findMany({
        where: { ticketId: created.id },
        orderBy: { createdAt: 'asc' },
      });
      const tech1Notifs = notifications.filter((n) => n.userId === tech1.id);
      const tech2Notifs = notifications.filter((n) => n.userId === tech2.id);
      const requesterNotifs = notifications.filter(
        (n) => n.userId === requester.id,
      );
      // Tech 1: assigned, priority override, reassigned away
      expect(tech1Notifs.length).toBe(3);
      // Tech 2: reassigned to
      expect(tech2Notifs.length).toBe(1);
      // Requester: triaged, assigned, priority override, reassigned
      expect(requesterNotifs.length).toBe(4);

      // 7. Tech 2 starts and resolves Ticket -> Dashboard SLA moves from onTrack to met (NOT active risk)
      const started = await ticketsService.startAssignedTicket(
        tech2,
        created.id,
        { version: reassigned.version },
      );
      const resolved = await ticketsService.resolveAssignedTicket(
        tech2,
        created.id,
        TicketTextActionDto.validate(
          { version: started.version, content: 'Đã cấu hình lại VPN client.' },
          'Resolution',
        ),
      );
      expect(resolved.status).toBe('RESOLVED');

      const finalDashboard =
        await ticketsService.getSupervisorDashboard(supervisor);
      expect(finalDashboard.inProgressCount).toBe(beforeDashboard.inProgressCount);
      expect(finalDashboard.resolvedCount).toBe(beforeDashboard.resolvedCount + 1);
      expect(finalDashboard.sla.onTrack).toBe(beforeDashboard.sla.onTrack);
      expect(finalDashboard.sla.atRisk).toBe(beforeDashboard.sla.atRisk);
      expect(finalDashboard.sla.breached).toBe(beforeDashboard.sla.breached);
      expect(finalDashboard.sla.met).toBe(beforeDashboard.sla.met + 1);
    } finally {
      if (apiApp) {
        await apiApp.close();
      }
      if (ticketId) {
        await prisma.notification.deleteMany({ where: { ticketId } });
        await prisma.auditLog.deleteMany({ where: { ticketId } });
        await prisma.ticketActivity.deleteMany({ where: { ticketId } });
        await prisma.ticketSla.deleteMany({ where: { ticketId } });
        await prisma.ticket.deleteMany({ where: { id: ticketId } });
      }
      if (assetId) {
        await prisma.asset.deleteMany({ where: { id: assetId } });
      }
      if (assetCategoryId) {
        await prisma.assetCategory.deleteMany({ where: { id: assetCategoryId } });
      }
      if (categoryId) {
        await prisma.category.deleteMany({ where: { id: categoryId } });
      }
      if (createdUserIds.length > 0) {
        await prisma.userRole.deleteMany({
          where: { userId: { in: createdUserIds } },
        });
        await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      }
      if (createdP3Policy) {
        await prisma.slaPolicy.deleteMany({ where: { priority: 'P3' } });
      }
      await prisma.$disconnect();
    }
  });
});
