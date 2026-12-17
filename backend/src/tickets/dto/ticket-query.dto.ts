import { BadRequestException } from '@nestjs/common';
import {
  getSupervisorQueryScope,
  supervisorTicketViews,
  type SupervisorTicketView,
} from '../supervisor-query-scope.js';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type TicketStatusGroup = 'QUEUE' | 'IN_PROGRESS' | 'RESOLVED' | 'OPEN';
export type TicketSlaFilter =
  | 'MET'
  | 'ON_TRACK'
  | 'AT_RISK'
  | 'BREACHED'
  | 'COMPLETED_BREACHED'
  | 'EXCLUDED'
  | 'ATTENTION'
  | 'UNKNOWN';

export class TicketQueryDto {
  scope?: 'requested' | 'assigned' | 'supervisor';
  categoryId?: string;
  status?: string;
  statusGroup?: TicketStatusGroup;
  supervisorView?: SupervisorTicketView;
  priority?: string;
  assigneeId?: string;
  slaStatus?: TicketSlaFilter;
  search?: string;
  page?: number;
  limit?: number;

  static validate(input: unknown): TicketQueryDto {
    if (input === undefined || input === null) {
      return new TicketQueryDto();
    }

    if (typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException('Invalid ticket query parameters');
    }

    const record = input as Record<string, unknown>;
    const dto = new TicketQueryDto();

    if (record.scope !== undefined) {
      if (
        record.scope !== 'requested' &&
        record.scope !== 'assigned' &&
        record.scope !== 'supervisor'
      ) {
        throw new BadRequestException('Query parameter scope is invalid');
      }
      dto.scope = record.scope;
    }

    if (record.categoryId !== undefined) {
      if (
        typeof record.categoryId !== 'string' ||
        !UUID_REGEX.test(record.categoryId.trim())
      ) {
        throw new BadRequestException(
          'Query parameter categoryId must be a UUID',
        );
      }
      dto.categoryId = record.categoryId.trim();
    }

    if (record.status !== undefined) {
      if (
        typeof record.status !== 'string' ||
        ![
          'NEW',
          'TRIAGED',
          'ASSIGNED',
          'IN_PROGRESS',
          'WAITING_REQUESTER',
          'RESOLVED',
          'CLOSED',
          'REJECTED',
        ].includes(record.status.trim())
      ) {
        throw new BadRequestException(
          'Query parameter status is invalid',
        );
      }
      dto.status = record.status.trim();
    }

    if (record.statusGroup !== undefined) {
      if (
        typeof record.statusGroup !== 'string' ||
        !['QUEUE', 'IN_PROGRESS', 'RESOLVED', 'OPEN'].includes(
          record.statusGroup.trim(),
        )
      ) {
        throw new BadRequestException(
          'Query parameter statusGroup is invalid',
        );
      }
      if (dto.scope !== 'supervisor') {
        throw new BadRequestException(
          'Query parameter statusGroup requires supervisor ticket scope',
        );
      }
      dto.statusGroup = record.statusGroup.trim() as TicketStatusGroup;
    }

    if (record.priority !== undefined) {
      if (
        typeof record.priority !== 'string' ||
        !['P1', 'P2', 'P3', 'P4'].includes(record.priority.trim())
      ) {
        throw new BadRequestException(
          'Query parameter priority is invalid',
        );
      }
      dto.priority = record.priority.trim();
    }

    if (record.assigneeId !== undefined) {
      if (typeof record.assigneeId !== 'string') {
        throw new BadRequestException(
          'Query parameter assigneeId must be a UUID or UNASSIGNED',
        );
      }
      const trimmed = record.assigneeId.trim();
      if (trimmed !== 'UNASSIGNED' && !UUID_REGEX.test(trimmed)) {
        throw new BadRequestException(
          'Query parameter assigneeId must be a UUID or UNASSIGNED',
        );
      }
      if (dto.scope !== 'supervisor') {
        throw new BadRequestException(
          'Query parameter assigneeId requires supervisor ticket scope',
        );
      }
      dto.assigneeId = trimmed;
    }

    if (record.supervisorView !== undefined) {
      const view = supervisorTicketViews.find((value) => value === record.supervisorView);
      if (!view || dto.scope !== 'supervisor') {
        throw new BadRequestException('supervisorView must be a valid Supervisor view and requires supervisor scope');
      }
      dto.supervisorView = view;
      if (
        (view === 'ASSIGNMENT_UNASSIGNED' && dto.assigneeId && dto.assigneeId !== 'UNASSIGNED') ||
        (view === 'ASSIGNMENT_ASSIGNED' && dto.assigneeId === 'UNASSIGNED')
      ) {
        throw new BadRequestException('assigneeId conflicts with supervisorView');
      }
      if (getSupervisorQueryScope(dto).statuses?.length === 0) {
        throw new BadRequestException('status and statusGroup must be compatible with supervisorView');
      }
    }

    if (record.slaStatus !== undefined) {
      if (
        typeof record.slaStatus !== 'string' ||
        ![
          'MET',
          'ON_TRACK',
          'AT_RISK',
          'BREACHED',
          'COMPLETED_BREACHED',
          'EXCLUDED',
          'ATTENTION',
          'UNKNOWN',
        ].includes(record.slaStatus.trim())
      ) {
        throw new BadRequestException(
          'Query parameter slaStatus is invalid',
        );
      }
      const trimmed = record.slaStatus.trim() as TicketSlaFilter;
      if (dto.scope !== 'assigned' && dto.scope !== 'supervisor') {
        throw new BadRequestException(
          'Query parameter slaStatus requires assigned or supervisor ticket scope',
        );
      }
      if (trimmed === 'COMPLETED_BREACHED' && dto.scope !== 'supervisor') {
        throw new BadRequestException(
          'Query parameter slaStatus COMPLETED_BREACHED requires supervisor ticket scope',
        );
      }
      dto.slaStatus = trimmed;
    }

    if (record.search !== undefined) {
      if (typeof record.search !== 'string') {
        throw new BadRequestException(
          'Query parameter search must be a string',
        );
      }
      dto.search = record.search.trim();
    }

    if (record.page !== undefined) {
      const page = Number(record.page);
      if (!Number.isInteger(page) || page < 1) {
        throw new BadRequestException(
          'Query parameter page must be a positive integer',
        );
      }
      dto.page = page;
    }

    if (record.limit !== undefined) {
      const limit = Number(record.limit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw new BadRequestException(
          'Query parameter limit must be an integer between 1 and 100',
        );
      }
      dto.limit = limit;
    }

    return dto;
  }
}
