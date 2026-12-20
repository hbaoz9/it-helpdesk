import { Prisma } from '../generated/prisma/client.js';
import type { TicketQueryDto } from './dto/ticket-query.dto.js';
import { escapeTicketSearch, getSupervisorQueryScope } from './supervisor-query-scope.js';

function buildTicketSlaCte(
  conditions: Prisma.Sql[],
  now: Date,
) {
  const whereClause =
    conditions.length > 0
      ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}`
      : Prisma.empty;

  return Prisma.sql`
    WITH metrics AS (
      SELECT t.id, t.created_at, t.status::text AS ticket_status,
        t.priority, t.assignee_id,
        s.response_due_at, s.resolution_due_at,
        s.first_response_at, t.resolved_at, t.closed_at,
        CASE
          WHEN s.id IS NULL
            OR s.response_target_minutes IS NULL OR s.response_target_minutes <= 0
            OR s.resolution_target_minutes IS NULL OR s.resolution_target_minutes <= 0
            OR s.response_due_at IS NULL OR s.resolution_due_at IS NULL THEN 'UNKNOWN'
          WHEN t.status::text = 'REJECTED' THEN 'EXCLUDED'
          WHEN COALESCE(
            s.first_response_at,
            CASE WHEN t.status::text IN ('RESOLVED', 'CLOSED')
              THEN COALESCE(t.resolved_at, t.closed_at)
            END
          ) IS NOT NULL THEN
            CASE
              WHEN COALESCE(
                s.first_response_at,
                CASE WHEN t.status::text IN ('RESOLVED', 'CLOSED')
                  THEN COALESCE(t.resolved_at, t.closed_at)
                END
              ) <= s.response_due_at THEN 'MET'
              ELSE 'BREACHED'
            END
          WHEN t.status::text IN ('RESOLVED', 'CLOSED') THEN 'EXCLUDED'
          WHEN ${now} > s.response_due_at THEN 'BREACHED'
          WHEN ${now} >= t.created_at + (s.response_due_at - t.created_at) * 0.8 THEN 'AT_RISK'
          ELSE 'ON_TRACK'
        END AS response_status,
        CASE
          WHEN s.id IS NULL
            OR s.response_target_minutes IS NULL OR s.response_target_minutes <= 0
            OR s.resolution_target_minutes IS NULL OR s.resolution_target_minutes <= 0
            OR s.response_due_at IS NULL OR s.resolution_due_at IS NULL THEN 'UNKNOWN'
          WHEN t.status::text = 'REJECTED' THEN 'EXCLUDED'
          WHEN t.status::text IN ('RESOLVED', 'CLOSED') THEN
            CASE
              WHEN COALESCE(t.resolved_at, t.closed_at) IS NULL THEN 'EXCLUDED'
              WHEN COALESCE(t.resolved_at, t.closed_at) <= s.resolution_due_at THEN 'MET'
              ELSE 'BREACHED'
            END
          WHEN ${now} > s.resolution_due_at THEN 'BREACHED'
          WHEN ${now} >= t.created_at + (s.resolution_due_at - t.created_at) * 0.8 THEN 'AT_RISK'
          ELSE 'ON_TRACK'
        END AS resolution_status
      FROM tickets t
      LEFT JOIN ticket_sla s ON s.ticket_id = t.id
      ${whereClause}
    ),
    ranked AS (
      SELECT *,
        CASE
          WHEN response_status = 'UNKNOWN' THEN 'UNKNOWN'
          WHEN response_status = 'EXCLUDED' AND resolution_status = 'EXCLUDED' THEN 'EXCLUDED'
          WHEN response_status = 'BREACHED' OR resolution_status = 'BREACHED' THEN 'BREACHED'
          WHEN response_status = 'AT_RISK' OR resolution_status = 'AT_RISK' THEN 'AT_RISK'
          WHEN response_status = 'ON_TRACK' OR resolution_status = 'ON_TRACK' THEN 'ON_TRACK'
          ELSE 'MET'
        END AS overall_status
      FROM metrics
    )
  `;
}

function attentionOrderSql(now: Date) {
  return Prisma.sql`
    CASE WHEN overall_status = 'BREACHED' THEN 0 ELSE 1 END,
    CASE WHEN overall_status = 'BREACHED' THEN
      GREATEST(
        CASE WHEN response_status = 'BREACHED'
          THEN EXTRACT(EPOCH FROM (COALESCE(first_response_at, CASE WHEN ticket_status IN ('RESOLVED', 'CLOSED') THEN COALESCE(resolved_at, closed_at) END, ${now}) - response_due_at))
          ELSE 0 END,
        CASE WHEN resolution_status = 'BREACHED'
          THEN EXTRACT(EPOCH FROM (COALESCE(CASE WHEN ticket_status IN ('RESOLVED', 'CLOSED') THEN COALESCE(resolved_at, closed_at) END, ${now}) - resolution_due_at))
          ELSE 0 END
      )
    END DESC,
    CASE WHEN overall_status = 'AT_RISK' THEN
      LEAST(
        CASE WHEN response_status = 'AT_RISK'
          THEN EXTRACT(EPOCH FROM (response_due_at - ${now}))
          ELSE 'Infinity'::numeric END,
        CASE WHEN resolution_status = 'AT_RISK'
          THEN EXTRACT(EPOCH FROM (resolution_due_at - ${now}))
          ELSE 'Infinity'::numeric END
      )
    END ASC,
    created_at DESC, id DESC
  `;
}

// Keep SLA filtering in PostgreSQL so a Technician's ticket count does not
// determine API memory use. These expressions mirror computeTicketSla.
export function assignedSlaRows(
  technicianId: string,
  now: Date,
  query: TicketQueryDto = {},
) {
  const conditions: Prisma.Sql[] = [Prisma.sql`t.assignee_id = ${technicianId}::uuid`];
  if (query.categoryId) conditions.push(Prisma.sql`t.category_id = ${query.categoryId}::uuid`);
  if (query.status) conditions.push(Prisma.sql`t.status::text = ${query.status}`);
  if (query.priority) conditions.push(Prisma.sql`t.priority::text = ${query.priority}`);
  if (query.search) {
    const search = `%${query.search.replace(/[\\%_]/g, '\\$&')}%`;
    conditions.push(Prisma.sql`(
      t.code ILIKE ${search} OR t.title ILIKE ${search}
      OR t.description ILIKE ${search}
      OR EXISTS (SELECT 1 FROM users u WHERE u.id = t.requester_id AND u.full_name ILIKE ${search})
    )`);
  }

  return buildTicketSlaCte(conditions, now);
}

export function assignedSlaPage(
  technicianId: string,
  now: Date,
  query: TicketQueryDto,
) {
  const skip = ((query.page ?? 1) - 1) * (query.limit ?? 100);
  const take = query.limit ?? 100;
  const status = query.slaStatus;
  const matching = status === 'ATTENTION'
    ? Prisma.sql`overall_status IN ('AT_RISK', 'BREACHED')`
    : Prisma.sql`overall_status = ${status}`;
  const order = status === 'ATTENTION'
    ? attentionOrderSql(now)
    : Prisma.sql`created_at DESC, id DESC`;
  return Prisma.sql`
    ${assignedSlaRows(technicianId, now, query)}
    SELECT id FROM ranked WHERE ${matching}
    ORDER BY ${order} LIMIT ${take} OFFSET ${skip}
  `;
}

export function assignedSlaSummary(technicianId: string, now: Date) {
  return Prisma.sql`
    ${assignedSlaRows(technicianId, now)}
    SELECT
      COUNT(*) FILTER (WHERE overall_status = 'AT_RISK') AS "atRisk",
      COUNT(*) FILTER (WHERE overall_status = 'BREACHED') AS "breached",
      COUNT(*) FILTER (WHERE overall_status = 'UNKNOWN') AS "unknown"
    FROM ranked
    WHERE ticket_status IN
      ('NEW', 'TRIAGED', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_REQUESTER')
  `;
}

function supervisorConditions(query: TicketQueryDto = {}): Prisma.Sql[] {
  const conditions: Prisma.Sql[] = [];
  const scope = getSupervisorQueryScope(query);
  if (query.categoryId) conditions.push(Prisma.sql`t.category_id = ${query.categoryId}::uuid`);
  if (scope.statuses) {
    conditions.push(
      scope.statuses.length
        ? Prisma.sql`t.status::text IN (${Prisma.join(scope.statuses, ', ')})`
        : Prisma.sql`FALSE`,
    );
  }
  if (query.priority) conditions.push(Prisma.sql`t.priority::text = ${query.priority}`);
  if (scope.unassigned) {
    conditions.push(Prisma.sql`t.assignee_id IS NULL`);
  } else if (query.assigneeId) {
    conditions.push(Prisma.sql`t.assignee_id = ${query.assigneeId}::uuid`);
  } else if (scope.anyAssigned) {
    conditions.push(Prisma.sql`t.assignee_id IS NOT NULL`);
  }
  if (query.search) {
    const search = `%${escapeTicketSearch(query.search)}%`;
    const fields = [
      Prisma.sql`t.code ILIKE ${search}`,
      Prisma.sql`t.title ILIKE ${search}`,
      Prisma.sql`EXISTS (SELECT 1 FROM users u WHERE u.id = t.requester_id AND u.full_name ILIKE ${search})`,
    ];
    if (scope.searchCategory) fields.push(Prisma.sql`EXISTS (SELECT 1 FROM categories c WHERE c.id = t.category_id AND c.name ILIKE ${search})`);
    if (scope.searchDescription) fields.push(Prisma.sql`t.description ILIKE ${search}`);
    if (scope.searchAssignee) fields.push(Prisma.sql`EXISTS (SELECT 1 FROM users a WHERE a.id = t.assignee_id AND a.full_name ILIKE ${search})`);
    conditions.push(Prisma.sql`(${Prisma.join(fields, ' OR ')})`);
  }
  return conditions;
}

function supervisorSlaMatching(slaStatus: TicketQueryDto['slaStatus']): Prisma.Sql {
  const activeStatuses = Prisma.sql`ticket_status IN ('NEW', 'TRIAGED', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_REQUESTER')`;
  const completedStatuses = Prisma.sql`ticket_status IN ('RESOLVED', 'CLOSED')`;
  switch (slaStatus) {
    case 'ATTENTION':
      return Prisma.sql`${activeStatuses} AND overall_status IN ('AT_RISK', 'BREACHED')`;
    case 'BREACHED':
      return Prisma.sql`${activeStatuses} AND overall_status = 'BREACHED'`;
    case 'AT_RISK':
      return Prisma.sql`${activeStatuses} AND overall_status = 'AT_RISK'`;
    case 'ON_TRACK':
      return Prisma.sql`${activeStatuses} AND overall_status = 'ON_TRACK'`;
    case 'COMPLETED_BREACHED':
      return Prisma.sql`${completedStatuses} AND overall_status = 'BREACHED'`;
    case 'MET':
      return Prisma.sql`${completedStatuses} AND overall_status = 'MET'`;
    default:
      return Prisma.sql`overall_status = ${slaStatus}`;
  }
}

export function supervisorSlaPage(now: Date, query: TicketQueryDto) {
  const skip = ((query.page ?? 1) - 1) * (query.limit ?? 100);
  const take = query.limit ?? 100;
  const matching = supervisorSlaMatching(query.slaStatus);
  const order =
    !query.supervisorView &&
    (query.slaStatus === 'ATTENTION' ||
    query.slaStatus === 'BREACHED' ||
    query.slaStatus === 'AT_RISK')
      ? attentionOrderSql(now)
      : Prisma.sql`created_at DESC, id DESC`;
  return Prisma.sql`
    ${buildTicketSlaCte(supervisorConditions(query), now)}
    SELECT id FROM ranked WHERE ${matching}
    ORDER BY ${order} LIMIT ${take} OFFSET ${skip}
  `;
}

export function supervisorSlaCount(now: Date, query: TicketQueryDto) {
  const matching = supervisorSlaMatching(query.slaStatus);
  return Prisma.sql`
    ${buildTicketSlaCte(supervisorConditions(query), now)}
    SELECT COUNT(*) AS total FROM ranked WHERE ${matching}
  `;
}

export function supervisorDashboardCounts(now: Date) {
  return Prisma.sql`
    ${buildTicketSlaCte([], now)}
    SELECT ticket_status AS status, priority::text AS priority,
      overall_status AS "overallStatus", COUNT(*) AS total,
      COUNT(*) FILTER (WHERE assignee_id IS NULL) AS unassigned
    FROM ranked
    GROUP BY ticket_status, priority, overall_status
  `;
}
