import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { CategoriesService } from '../categories/categories.service.js';
import { REQUIRED_ROLES } from '../auth/roles.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateTicketDto } from './dto/create-ticket.dto.js';
import { TicketQueryDto } from './dto/ticket-query.dto.js';
import { UpdateTicketDto } from './dto/update-ticket.dto.js';
import { TicketsController } from './tickets.controller.js';
import { TicketsModule } from './tickets.module.js';
import { TicketsService } from './tickets.service.js';

describe('TicketsModule', () => {
  let ticketsController: TicketsController;
  let ticketsService: TicketsService;
  let categoriesService: CategoriesService;
  let prismaMock: Partial<PrismaService>;

  beforeEach(async () => {
    process.env.AUTH_SESSION_SECRET ??=
      'test-session-secret-with-at-least-32-bytes';
    prismaMock = {};

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [TicketsModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    ticketsController = moduleRef.get<TicketsController>(TicketsController);
    ticketsService = moduleRef.get<TicketsService>(TicketsService);
    categoriesService = moduleRef.get<CategoriesService>(CategoriesService);
  });

  it('should initialize TicketsController, TicketsService, and CategoriesService dependency', () => {
    expect(ticketsController).toBeDefined();
    expect(ticketsService).toBeDefined();
    expect(ticketsService.getPrismaClient()).toBe(prismaMock);
    expect(ticketsService.getCategoriesService()).toBe(categoriesService);
  });

  describe('DTO Validation', () => {
    it('should validate a valid CreateTicketDto payload', () => {
      const dto = CreateTicketDto.validate({
        title: '  Cannot connect to VPN  ',
        description: '  VPN client shows error 809  ',
        categoryId: '  10000000-0000-4000-8000-000000000001  ',
        impact: 'MEDIUM',
        urgency: 'HIGH',
      });

      expect(dto.title).toBe('Cannot connect to VPN');
      expect(dto.description).toBe('VPN client shows error 809');
      expect(dto.categoryId).toBe('10000000-0000-4000-8000-000000000001');
      expect(dto.impact).toBe('MEDIUM');
      expect(dto.urgency).toBe('HIGH');
    });

    it('should reject invalid CreateTicketDto payloads', () => {
      expect(() => CreateTicketDto.validate(null)).toThrow(BadRequestException);
      expect(() =>
        CreateTicketDto.validate({
          title: '',
          description: 'desc',
          categoryId: '10000000-0000-4000-8000-000000000001',
          impact: 'LOW',
          urgency: 'LOW',
        }),
      ).toThrow(BadRequestException);
      expect(() =>
        CreateTicketDto.validate({
          title: 'Title',
          description: '',
          categoryId: '10000000-0000-4000-8000-000000000001',
          impact: 'LOW',
          urgency: 'LOW',
        }),
      ).toThrow(BadRequestException);
      expect(() =>
        CreateTicketDto.validate({
          title: 'Title',
          description: 'desc',
          categoryId: '',
          impact: 'LOW',
          urgency: 'LOW',
        }),
      ).toThrow(BadRequestException);
      expect(() =>
        CreateTicketDto.validate({
          title: 'Title',
          description: 'desc',
          categoryId: '10000000-0000-4000-8000-000000000001',
          impact: 'URGENT',
          urgency: 'LOW',
        }),
      ).toThrow(BadRequestException);
    });

    it('should validate UpdateTicketDto and reject invalid fields', () => {
      const dto = UpdateTicketDto.validate({
        title: ' Updated Title ',
        categoryId: ' 10000000-0000-4000-8000-000000000002 ',
      });

      expect(dto.title).toBe('Updated Title');
      expect(dto.categoryId).toBe('10000000-0000-4000-8000-000000000002');

      expect(() => UpdateTicketDto.validate({ title: '   ' })).toThrow(
        BadRequestException,
      );
      expect(() => UpdateTicketDto.validate([])).toThrow(BadRequestException);
    });

    it('should validate TicketQueryDto', () => {
      const dto = TicketQueryDto.validate({
        categoryId: ' 10000000-0000-4000-8000-000000000001 ',
        status: ' NEW ',
        page: '1',
        limit: '20',
        scope: 'assigned',
        slaStatus: 'AT_RISK',
      });

      expect(dto.categoryId).toBe('10000000-0000-4000-8000-000000000001');
      expect(dto.status).toBe('NEW');
      expect(dto.page).toBe(1);
      expect(dto.limit).toBe(20);
      expect(dto.slaStatus).toBe('AT_RISK');
      expect(
        TicketQueryDto.validate({ scope: 'assigned', slaStatus: 'ATTENTION' }).slaStatus,
      ).toBe('ATTENTION');
      expect(TicketQueryDto.validate({ scope: 'requested' }).scope).toBe('requested');
      expect(TicketQueryDto.validate({ scope: 'assigned' }).scope).toBe('assigned');
      expect(() => TicketQueryDto.validate({ scope: 'all' })).toThrow(BadRequestException);
      expect(() => TicketQueryDto.validate({ scope: 'assigned', slaStatus: 'INVALID' })).toThrow(BadRequestException);
      expect(() => TicketQueryDto.validate({ slaStatus: 'AT_RISK' })).toThrow(BadRequestException);

      expect(() => TicketQueryDto.validate({ page: '0' })).toThrow(
        BadRequestException,
      );
      expect(() => TicketQueryDto.validate({ limit: '500' })).toThrow(
        BadRequestException,
      );
    });
  });

  it('limits requester-scoped lists to tickets created by the requester', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    prismaMock.ticket = { findMany } as unknown as PrismaService['ticket'];
    const user = {
      id: 'multi-id', email: 'multi@example.com', fullName: 'Multi',
      roles: ['REQUESTER', 'TECHNICIAN'] as ('REQUESTER' | 'TECHNICIAN')[],
    };
    await ticketsService.findAll(user, TicketQueryDto.validate({ scope: 'requested', page: '2', limit: '10' }));
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { requesterId: user.id }, skip: 10, take: 10,
    }));
  });

  it('does not grant ADMIN-only accounts Ticket route access', () => {
    for (const method of [
      'findAll', 'findById', 'create', 'countRequested',
      'getRequesterActivity', 'addRequesterComment', 'closeRequesterTicket', 'reopenRequesterTicket',
      'getTechnicianSummary', 'getTechnicianActivity', 'startAssignedTicket',
      'addTechnicianComment', 'addTechnicianNote', 'requestInformation', 'resolveAssignedTicket',
    ] as const) {
      const roles = Reflect.getMetadata(REQUIRED_ROLES, ticketsController[method]) as string[];
      expect(roles).not.toContain('ADMIN');
    }
    for (const method of ['getRequesterActivity', 'addRequesterComment', 'closeRequesterTicket', 'reopenRequesterTicket'] as const) {
      const roles = Reflect.getMetadata(REQUIRED_ROLES, ticketsController[method]) as string[];
      expect(roles).toEqual(['REQUESTER']);
    }
    for (const method of [
      'getTechnicianSummary', 'getTechnicianActivity', 'startAssignedTicket',
      'addTechnicianComment', 'addTechnicianNote', 'requestInformation', 'resolveAssignedTicket',
    ] as const) {
      const roles = Reflect.getMetadata(REQUIRED_ROLES, ticketsController[method]) as string[];
      expect(roles).toEqual(['TECHNICIAN']);
    }
  });

  it('denies ADMIN-only Ticket reads and creation before querying data', async () => {
    const admin = {
      id: 'admin-id', email: 'admin@example.com', fullName: 'Admin',
      roles: ['ADMIN' as const],
    };
    const dto = CreateTicketDto.validate({
      title: 'Cannot connect to VPN', description: 'VPN client shows error 809',
      categoryId: '10000000-0000-4000-8000-000000000001',
      impact: 'MEDIUM', urgency: 'HIGH',
    });
    await expect(ticketsService.findAll(admin, TicketQueryDto.validate({}))).rejects.toThrow(ForbiddenException);
    await expect(ticketsService.findById(admin, 'ticket-id')).rejects.toThrow(ForbiddenException);
    await expect(ticketsService.findAll(admin, TicketQueryDto.validate({ scope: 'requested' }))).rejects.toThrow(ForbiddenException);
    await expect(ticketsService.countRequested(admin, TicketQueryDto.validate({}))).rejects.toThrow(ForbiddenException);
    await expect(ticketsService.create(admin, dto)).rejects.toThrow(ForbiddenException);
    expect(prismaMock.ticket).toBeUndefined();
    expect(prismaMock.category).toBeUndefined();
  });

  it('combines only assigned and owned Ticket access for REQUESTER + TECHNICIAN + ADMIN', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    prismaMock.ticket = { findMany } as unknown as PrismaService['ticket'];
    const user = {
      id: 'multi-id', email: 'multi@example.com', fullName: 'Multi',
      roles: ['REQUESTER', 'TECHNICIAN', 'ADMIN'] as ('REQUESTER' | 'TECHNICIAN' | 'ADMIN')[],
    };
    await ticketsService.findAll(user, TicketQueryDto.validate({ search: 'printer' }));
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        AND: [{ OR: [{ requesterId: user.id }, { assigneeId: user.id }] }],
        OR: [
          { code: { contains: 'printer', mode: 'insensitive' } },
          { title: { contains: 'printer', mode: 'insensitive' } },
          { description: { contains: 'printer', mode: 'insensitive' } },
          { requester: { fullName: { contains: 'printer', mode: 'insensitive' } } },
        ],
      },
    }));
  });

  it('includes a computed SLA snapshot on assigned-ticket rows without exposing the relation', async () => {
    const now = new Date();
    const createdAt = new Date(now.getTime() - 9 * 60_000);
    const findMany = vi.fn().mockResolvedValue([{
      id: 'ticket-id',
      code: 'INC-TEST',
      title: 'Printer offline',
      description: 'Printer is not responding',
      priority: 'P2',
      status: 'IN_PROGRESS',
      createdAt,
      resolvedAt: null,
      closedAt: null,
      category: { id: 'category-id', name: 'Hardware' },
      requester: { id: 'requester-id', fullName: 'Requester' },
      assignee: { id: 'tech-id', fullName: 'Tech' },
      ticketSla: {
        policyRevision: 1,
        responseTargetMinutes: 10,
        resolutionTargetMinutes: 120,
        responseDueAt: new Date(now.getTime() + 60_000),
        resolutionDueAt: new Date(now.getTime() + 60 * 60_000),
        firstResponseAt: null,
        slaPolicy: { priority: 'P2' },
      },
    }]);
    prismaMock.ticket = { findMany } as unknown as PrismaService['ticket'];
    const technician = {
      id: 'tech-id', email: 'tech@example.com', fullName: 'Tech',
      roles: ['TECHNICIAN' as const],
    };

    const result = await ticketsService.findAll(
      technician,
      TicketQueryDto.validate({ scope: 'assigned', search: 'Requester' }),
    );

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        assigneeId: technician.id,
        OR: expect.arrayContaining([
          { requester: { fullName: { contains: 'Requester', mode: 'insensitive' } } },
        ]),
      }),
    }));
    expect(result[0]).toMatchObject({ sla: { overallStatus: 'AT_RISK' } });
    expect(result[0]).not.toHaveProperty('ticketSla');
  });

  it('filters assigned tickets by computed SLA status before applying pagination', async () => {
    const now = new Date();
    const makeTicket = (
      id: string,
      createdAt: Date,
      responseDueAt: Date,
      ticketSla: unknown,
    ) => ({
      id,
      code: id,
      title: id,
      description: '',
      priority: 'P1',
      status: 'IN_PROGRESS',
      createdAt,
      resolvedAt: null,
      closedAt: null,
      category: { id: 'category-id', name: 'Hardware' },
      requester: { id: 'requester-id', fullName: 'Requester' },
      assignee: { id: 'tech-id', fullName: 'Tech' },
      ticketSla: ticketSla
        ? {
            policyRevision: 1,
            responseTargetMinutes: 10,
            resolutionTargetMinutes: 120,
            responseDueAt,
            resolutionDueAt: new Date(now.getTime() + 60 * 60_000),
            firstResponseAt: null,
            slaPolicy: { priority: 'P1' },
          }
        : null,
    });
    const findMany = vi.fn().mockResolvedValue([
      makeTicket(
        'at-risk-older',
        new Date(now.getTime() - 9 * 60_000),
        new Date(now.getTime() + 60_000),
        true,
      ),
    ]);
    prismaMock.ticket = { findMany } as unknown as PrismaService['ticket'];
    const queryRaw = vi.fn().mockResolvedValue([{ id: 'at-risk-older' }]);
    prismaMock.$queryRaw = queryRaw as PrismaService['$queryRaw'];
    const technician = {
      id: 'tech-id', email: 'tech@example.com', fullName: 'Tech',
      roles: ['TECHNICIAN' as const],
    };

    const result = await ticketsService.findAll(
      technician,
      TicketQueryDto.validate({
        scope: 'assigned',
        slaStatus: 'AT_RISK',
        page: '2',
        limit: '1',
      }),
    );

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { AND: [{ assigneeId: technician.id }, { id: { in: ['at-risk-older'] } }] },
    }));
    expect(findMany.mock.calls[0]?.[0]).not.toHaveProperty('skip');
    expect(findMany.mock.calls[0]?.[0]).not.toHaveProperty('take');
    expect(queryRaw.mock.calls[0]?.[0].sql).toContain('LIMIT');
    expect(queryRaw.mock.calls[0]?.[0].values).toContain(1);
    expect(result.map((ticket) => ticket.id)).toEqual(['at-risk-older']);
  });

  it('orders attention tickets by longest overdue first, then nearest deadline', async () => {
    const now = new Date();
    const makeTicket = (id: string, createdAt: Date, responseDueAt: Date) => ({
      id,
      code: id,
      title: id,
      description: '',
      priority: 'P1',
      status: 'IN_PROGRESS',
      createdAt,
      resolvedAt: null,
      closedAt: null,
      category: { id: 'category-id', name: 'Hardware' },
      requester: { id: 'requester-id', fullName: 'Requester' },
      assignee: { id: 'tech-id', fullName: 'Tech' },
      ticketSla: {
        policyRevision: 1,
        responseTargetMinutes: 10,
        resolutionTargetMinutes: 120,
        responseDueAt,
        resolutionDueAt: new Date(now.getTime() + 60 * 60_000),
        firstResponseAt: null,
        slaPolicy: { priority: 'P1' },
      },
    });
    const findMany = vi.fn().mockResolvedValue([
      makeTicket(
        'at-risk-later',
        new Date(now.getTime() - 8.5 * 60_000),
        new Date(now.getTime() + 90_000),
      ),
      makeTicket(
        'overdue-shorter',
        new Date(now.getTime() - 12 * 60_000),
        new Date(now.getTime() - 2 * 60_000),
      ),
      makeTicket(
        'at-risk-sooner',
        new Date(now.getTime() - 9.75 * 60_000),
        new Date(now.getTime() + 15_000),
      ),
      makeTicket(
        'overdue-longer',
        new Date(now.getTime() - 16 * 60_000),
        new Date(now.getTime() - 6 * 60_000),
      ),
    ]);
    prismaMock.ticket = { findMany } as unknown as PrismaService['ticket'];
    prismaMock.$queryRaw = vi.fn().mockResolvedValue([
      { id: 'overdue-longer' },
      { id: 'overdue-shorter' },
      { id: 'at-risk-sooner' },
      { id: 'at-risk-later' },
    ]) as PrismaService['$queryRaw'];
    const technician = {
      id: 'tech-id', email: 'tech@example.com', fullName: 'Tech',
      roles: ['TECHNICIAN' as const],
    };

    const result = await ticketsService.findAll(
      technician,
      TicketQueryDto.validate({
        scope: 'assigned',
        slaStatus: 'ATTENTION',
        limit: '10',
      }),
    );

    expect(result.map((ticket) => ticket.id)).toEqual([
      'overdue-longer',
      'overdue-shorter',
      'at-risk-sooner',
      'at-risk-later',
    ]);
  });

  it('counts assigned tickets that are at risk, breached, or missing an SLA snapshot', async () => {
    const now = new Date();
    const makeTicket = (id: string, createdAt: Date, ticketSla: unknown) => ({
      id,
      priority: 'P1',
      status: 'IN_PROGRESS',
      createdAt,
      resolvedAt: null,
      closedAt: null,
      ticketSla,
    });
    const findMany = vi.fn().mockResolvedValue([
      makeTicket(
        'at-risk',
        new Date(now.getTime() - 9 * 60_000),
        {
          policyRevision: 1,
          responseTargetMinutes: 10,
          resolutionTargetMinutes: 120,
          responseDueAt: new Date(now.getTime() + 60_000),
          resolutionDueAt: new Date(now.getTime() + 60 * 60_000),
          firstResponseAt: null,
          slaPolicy: { priority: 'P1' },
        },
      ),
      makeTicket(
        'breached',
        new Date(now.getTime() - 11 * 60_000),
        {
          policyRevision: 1,
          responseTargetMinutes: 10,
          resolutionTargetMinutes: 120,
          responseDueAt: new Date(now.getTime() - 60_000),
          resolutionDueAt: new Date(now.getTime() + 60 * 60_000),
          firstResponseAt: null,
          slaPolicy: { priority: 'P1' },
        },
      ),
      makeTicket('unknown', now, null),
    ]);
    const count = vi.fn().mockResolvedValue(0);
    prismaMock.ticket = { count, findMany } as unknown as PrismaService['ticket'];
    prismaMock.$queryRaw = vi.fn().mockResolvedValue([
      { atRisk: 1n, breached: 1n, unknown: 1n },
    ]) as PrismaService['$queryRaw'];
    prismaMock.ticketActivity = {
      findMany: vi.fn().mockResolvedValue([]),
    } as unknown as PrismaService['ticketActivity'];
    const technician = {
      id: 'tech-id', email: 'tech@example.com', fullName: 'Tech',
      roles: ['TECHNICIAN' as const],
    };

    await expect(ticketsService.getTechnicianSummary(technician)).resolves.toMatchObject({
      slaAtRisk: 1,
      slaBreached: 1,
      slaUnknown: 1,
    });
  });

  it('restricts Ticket detail to the granted role scopes', async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    prismaMock.ticket = { findFirst } as unknown as PrismaService['ticket'];
    const requester = {
      id: 'requester-id', email: 'requester@example.com', fullName: 'Requester', roles: ['REQUESTER' as const],
    };
    const technician = {
      id: 'tech-id', email: 'tech@example.com', fullName: 'Tech', roles: ['TECHNICIAN' as const],
    };
    await expect(ticketsService.findById(requester, 'ticket-id')).rejects.toThrow();
    expect(findFirst).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: 'ticket-id', AND: [{ requesterId: requester.id }] },
    }));
    await expect(ticketsService.findById(technician, 'ticket-id')).rejects.toThrow();
    expect(findFirst).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: 'ticket-id', AND: [{ assigneeId: technician.id }] },
    }));
    await expect(ticketsService.findById(technician, 'ticket-id', 'assigned')).rejects.toThrow();
    expect(findFirst).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: 'ticket-id', assigneeId: technician.id },
      include: expect.objectContaining({
        asset: {
          select: {
            id: true,
            assetTag: true,
            name: true,
            status: true,
            location: true,
            category: { select: { id: true, name: true } },
          },
        },
      }),
    }));
  });

  it('rejects requester scope when the account has no REQUESTER role', async () => {
    const technician = {
      id: 'tech-id', email: 'tech@example.com', fullName: 'Tech', roles: ['TECHNICIAN' as const],
    };
    await expect(ticketsService.findAll(technician, TicketQueryDto.validate({ scope: 'requested' })))
      .rejects.toThrow(ForbiddenException);
    await expect(ticketsService.findById(technician, 'ticket-id', 'requested'))
      .rejects.toThrow(ForbiddenException);
  });

  it('counts only requester-owned Tickets with the selected filters', async () => {
    const count = vi.fn().mockResolvedValue(4);
    prismaMock.ticket = { count } as unknown as PrismaService['ticket'];
    const requester = {
      id: 'requester-id', email: 'requester@example.com', fullName: 'Requester',
      roles: ['REQUESTER' as const],
    };
    await expect(ticketsService.countRequested(requester, TicketQueryDto.validate({ status: 'NEW', search: 'wifi' })))
      .resolves.toEqual({ total: 4 });
    expect(count).toHaveBeenCalledWith({ where: {
      requesterId: requester.id,
      status: 'NEW',
      OR: [
        { code: { contains: 'wifi', mode: 'insensitive' } },
        { title: { contains: 'wifi', mode: 'insensitive' } },
        { description: { contains: 'wifi', mode: 'insensitive' } },
      ],
    } });
  });

  it('keeps Requester Ticket creation and Backend priority calculation available', async () => {
    const categoryId = '10000000-0000-4000-8000-000000000001';
    const assetId = '10000000-0000-4000-8000-000000000002';
    const create = vi.fn().mockResolvedValue({ code: 'INC-TEST' });
    const findUnique = vi.fn().mockResolvedValue({
      id: 'policy-p1', priority: 'P1', revision: 3, active: true,
      responseMinutes: 15, resolutionMinutes: 240,
    });

    prismaMock.category = { findFirst: vi.fn().mockResolvedValue({ id: categoryId }) } as unknown as PrismaService['category'];
    prismaMock.$transaction = vi.fn((callback) => callback({
      $queryRaw: vi.fn().mockResolvedValue([{ id: assetId }]),
      asset: { findFirst: vi.fn().mockResolvedValue({ id: assetId }) },
      ticket: { create }, slaPolicy: { findUnique },
    })) as unknown as PrismaService['$transaction'];
    const requester = {
      id: 'requester-id', email: 'requester@example.com', fullName: 'Requester', roles: ['REQUESTER' as const],
    };
    const dto = CreateTicketDto.validate({
      title: 'Cannot connect to office Wi-Fi', description: 'Office Wi-Fi has been unavailable since morning',
      categoryId, assetId, impact: 'HIGH', urgency: 'HIGH',
    });
    await expect(ticketsService.create(requester, dto)).resolves.toEqual({ code: 'INC-TEST' });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        requesterId: requester.id, priority: 'P1', assetId,
        ticketSla: { create: expect.objectContaining({
          slaPolicyId: 'policy-p1', policyRevision: 3,
          responseTargetMinutes: 15, resolutionTargetMinutes: 240,
          responseDueAt: expect.any(Date), resolutionDueAt: expect.any(Date),
        }) },
      }),
    }));
    const data = create.mock.calls[0][0].data;
    expect(data.ticketSla.create.responseDueAt.getTime() - data.createdAt.getTime()).toBe(15 * 60_000);
    expect(data.ticketSla.create.resolutionDueAt.getTime() - data.createdAt.getTime()).toBe(240 * 60_000);
  });

  it('rejects a foreign, missing or soft-deleted Ticket asset', async () => {
    const categoryId = '10000000-0000-4000-8000-000000000001';
    const assetId = '10000000-0000-4000-8000-000000000002';
    const requester = {
      id: 'requester-id',
      email: 'requester@example.com',
      fullName: 'Requester',
      roles: ['REQUESTER' as const],
    };
    prismaMock.category = {
      findFirst: vi.fn().mockResolvedValue({ id: categoryId }),
    } as unknown as PrismaService['category'];
    const findAsset = vi.fn().mockResolvedValue(null);
    const create = vi.fn();
    prismaMock.$transaction = vi.fn((callback) => callback({
      $queryRaw: vi.fn().mockResolvedValue([]),
      asset: { findFirst: findAsset },
      ticket: { create },
    })) as unknown as PrismaService['$transaction'];

    await expect(
      ticketsService.create(
        requester,
        CreateTicketDto.validate({
          title: 'Broken laptop',
          description: 'Laptop does not start',
          categoryId,
          assetId,
          impact: 'MEDIUM',
          urgency: 'MEDIUM',
        }),
      ),
    ).rejects.toMatchObject({
      response: { statusCode: 400, code: 'TICKET_ASSET_UNAVAILABLE' },
    });
    expect(create).not.toHaveBeenCalled();
    expect(findAsset).toHaveBeenCalledWith({
      where: {
        id: assetId,
        deletedAt: null,
        OR: [
          { assignments: { some: { userId: requester.id, returnedAt: null } } },
          { sharedReportable: true, status: 'AVAILABLE' },
        ],
      },
      select: { id: true },
    });
  });

  it('snapshots each policy revision only for Tickets created after the change', async () => {
    const categoryId = '10000000-0000-4000-8000-000000000001';
    const saved: Array<{ ticketSla: { create: { policyRevision: number; responseTargetMinutes: number; responseDueAt: Date } } }> = [];
    let policy = { id: 'policy-p1', revision: 1, active: true, responseMinutes: 15, resolutionMinutes: 240 };
    prismaMock.category = { findFirst: vi.fn().mockResolvedValue({ id: categoryId }) } as unknown as PrismaService['category'];
    prismaMock.$transaction = vi.fn((callback) => callback({
      slaPolicy: { findUnique: vi.fn(async () => policy) },
      ticket: { create: vi.fn(async ({ data }) => { saved.push(data); return data; }) },
    })) as unknown as PrismaService['$transaction'];
    const requester = {
      id: 'requester-id', email: 'requester@example.com', fullName: 'Requester', roles: ['REQUESTER' as const],
    };
    const dto = CreateTicketDto.validate({
      title: 'Cannot connect to office Wi-Fi', description: 'Office Wi-Fi has been unavailable since morning',
      categoryId, impact: 'HIGH', urgency: 'HIGH',
    });
    await ticketsService.create(requester, dto);
    policy = { ...policy, revision: 2, responseMinutes: 30 };
    await ticketsService.create(requester, dto);
    expect(saved.map(({ ticketSla }) => [ticketSla.create.policyRevision, ticketSla.create.responseTargetMinutes]))
      .toEqual([[1, 15], [2, 30]]);
    expect(saved[0].ticketSla.create.responseDueAt.getTime()).toBeLessThan(saved[1].ticketSla.create.responseDueAt.getTime());
  });
});
