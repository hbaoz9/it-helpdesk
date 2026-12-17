import type { TicketStatus } from '../generated/prisma/client.js';
import type { TicketQueryDto, TicketStatusGroup } from './dto/ticket-query.dto.js';

const statusGroups: Record<TicketStatusGroup, TicketStatus[]> = {
  QUEUE: ['NEW', 'TRIAGED'],
  IN_PROGRESS: ['ASSIGNED', 'IN_PROGRESS', 'WAITING_REQUESTER'],
  RESOLVED: ['RESOLVED', 'CLOSED'],
  OPEN: ['NEW', 'TRIAGED', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_REQUESTER'],
};

export const supervisorTicketViews = [
  'QUEUE',
  'ASSIGNMENT_UNASSIGNED',
  'ASSIGNMENT_ASSIGNED',
] as const;

export type SupervisorTicketView = (typeof supervisorTicketViews)[number];

export function getSupervisorQueryScope(query: TicketQueryDto) {
  const view = query.supervisorView;
  const status = query.status as TicketStatus | undefined;
  const group = query.statusGroup ? statusGroups[query.statusGroup] : undefined;
  const viewStatuses = view === 'QUEUE'
    ? statusGroups.QUEUE
    : view === 'ASSIGNMENT_UNASSIGNED' ? statusGroups.OPEN : undefined;
  let statuses = status ? [status] : group;
  if (view && status && group && !group.includes(status)) statuses = [];
  if (viewStatuses) {
    statuses = statuses?.filter((item) => viewStatuses.includes(item)) ?? viewStatuses;
  }

  return {
    statuses,
    unassigned: view === 'ASSIGNMENT_UNASSIGNED' || query.assigneeId === 'UNASSIGNED',
    anyAssigned: view === 'ASSIGNMENT_ASSIGNED' && !query.assigneeId,
    searchCategory: view !== undefined,
    searchDescription: view === undefined,
    searchAssignee: view !== 'QUEUE',
  };
}

export function escapeTicketSearch(search: string): string {
  return search.replace(/[\\%_]/g, '\\$&');
}
