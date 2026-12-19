import 'reflect-metadata';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { InventoryController } from '../inventory/inventory.controller.js';
import { InventoryService } from '../inventory/inventory.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { AssetsController } from './assets.controller.js';
import { AssetsService } from './assets.service.js';
import { AssetQueryDto, AssetRecordsQueryDto, CreateMaintenanceDto, UpdateMaintenanceDto } from './dto/asset.dto.js';

const tech: AuthenticatedUser = { id: '10000000-0000-4000-8000-000000000001', fullName: 'A', email: 'a@example.test', roles: ['TECHNICIAN'] };
const id = '10000000-0000-4000-8000-000000000002';
const list = AssetQueryDto.validate({});
const records = AssetRecordsQueryDto.validate({});

describe('standalone asset boundaries', () => {
  const operations = {
    dashboard: (s) => s.dashboard(tech),
    categories: (s) => s.categories(tech),
    findAll: (s) => s.findAll(tech, list),
    findOne: (s) => s.findOne(tech, id),
    assignments: (s) => s.assignments(tech, id),
    assignmentRecords: (s) => s.assignmentRecords(tech, records),
    history: (s) => s.history(tech, id),
    historyRecords: (s) => s.historyRecords(tech, records),
    maintenance: (s) => s.maintenance(tech, id),
    maintenanceRecords: (s) => s.maintenanceRecords(tech, records),
    relatedTickets: (s) => s.relatedTickets(tech, id),
    createMaintenance: (s) => s.createMaintenance(tech, id, CreateMaintenanceDto.validate({ title: 'QA' })),
    updateMaintenance: (s) => s.updateMaintenance(tech, id, id, UpdateMaintenanceDto.validate({ status: 'IN_PROGRESS' })),
  } satisfies Partial<Record<keyof AssetsController, (service: AssetsService) => Promise<unknown>>>;

  it.each(Object.entries(operations))('%s rejects before any database access', async (_, call) => {
    const get = vi.fn(() => { throw new Error('unexpected database access'); });
    const service = new AssetsService(new Proxy({} as PrismaService, { get }));
    await expect(call(service)).rejects.toThrow(ForbiddenException);
    expect(get).not.toHaveBeenCalled();
  });

  it.each([...Object.keys(operations) as (keyof typeof operations)[], 'forAsset' as const])('%s honors effective roles in the route guard', (method) => {
    const controller = method === 'forAsset' ? InventoryController : AssetsController;
    const handler = Object.getOwnPropertyDescriptor(controller.prototype, method)!.value;
    const guard = new RolesGuard(new Reflector());
    const write = method === 'createMaintenance' || method === 'updateMaintenance';
    const requesterRead = method === 'forAsset' || method === 'categories';
    const accounts: AuthenticatedUser['roles'][] = [
      ['TECHNICIAN'], ['REQUESTER'], ['SUPERVISOR'], ['ADMIN'],
      ['TECHNICIAN', 'REQUESTER'], ['TECHNICIAN', 'SUPERVISOR'], ['TECHNICIAN', 'ADMIN'],
    ];
    for (const roles of accounts) {
      const check = () => guard.canActivate(new ExecutionContextHost([{ user: { roles } }], controller, handler));
      if (roles.includes('ADMIN') || (!write && roles.includes('SUPERVISOR')) || (requesterRead && roles.includes('REQUESTER'))) {
        expect(check()).toBe(true);
      } else {
        expect(check).toThrow(ForbiddenException);
      }
    }
  });

  it('denies standalone snapshot before lookup; a second Requester role grants only current-holder lookup', async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    const service = new InventoryService({ asset: { findFirst } } as unknown as PrismaService);
    await expect(service.forAsset(tech, id)).rejects.toThrow(ForbiddenException);
    expect(findFirst).not.toHaveBeenCalled();
    await expect(service.forAsset({ ...tech, roles: ['TECHNICIAN', 'REQUESTER'] }, id)).rejects.toThrow(NotFoundException);
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: {
      id, deletedAt: null, assignments: { some: { userId: tech.id, returnedAt: null } },
    } }));
  });
});