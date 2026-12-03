import { Prisma } from '../generated/prisma/client.js';
import type { TicketQueryDto } from './dto/ticket-query.dto.js';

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

  return Prisma.sql`
    WITH metrics AS (
      SELECT t.id, t.created_at, s.response_due_at, s.resolution_due_at,
        s.first_response_at, t.resolved_at,
        CASE
          WHEN s.id IS NULL OR s.response_target_minutes IS NULL
            OR s.resolution_target_minutes IS NULL THEN 'UNKNOWN'
          WHEN t.status::text = 'REJECTED' THEN 'EXCLUDED'
          WHEN s.first_response_at IS NOT NULL THEN
            CASE WHEN s.first_response_at <= s.response_due_at THEN 'MET' ELSE 'BREACHED' END
          WHEN ${now} > s.response_due_at THEN 'BREACHED'
          WHEN ${now} >= t.created_at + (s.response_due_at - t.created_at) * 0.8 THEN 'AT_RISK'
          ELSE 'ON_TRACK'
        END AS response_status,
        CASE
          WHEN s.id IS NULL OR s.response_target_minutes IS NULL
            OR s.resolution_target_minutes IS NULL THEN 'UNKNOWN'
          WHEN t.status::text = 'REJECTED' THEN 'EXCLUDED'
          WHEN t.status::text IN ('RESOLVED', 'CLOSED') AND t.resolved_at IS NOT NULL THEN
            CASE WHEN t.resolved_at <= s.resolution_due_at THEN 'MET' ELSE 'BREACHED' END
          WHEN ${now} > s.resolution_due_at THEN 'BREACHED'
          WHEN ${now} >= t.created_at + (s.resolution_due_at - t.created_at) * 0.8 THEN 'AT_RISK'
          ELSE 'ON_TRACK'
        END AS resolution_status
      FROM tickets t
      LEFT JOIN ticket_sla s ON s.ticket_id = t.id
      WHERE ${Prisma.join(conditions, ' AND ')}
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
    ? Prisma.sql`
        CASE WHEN overall_status = 'BREACHED' THEN 0 ELSE 1 END,
        CASE WHEN overall_status = 'BREACHED' THEN
          GREATEST(
            CASE WHEN response_status = 'BREACHED'
              THEN EXTRACT(EPOCH FROM (COALESCE(first_response_at, ${now}) - response_due_at))
              ELSE 0 END,
            CASE WHEN resolution_status = 'BREACHED'
              THEN EXTRACT(EPOCH FROM (COALESCE(resolved_at, ${now}) - resolution_due_at))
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
      `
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
    WHERE id IN (
      SELECT id FROM tickets WHERE status::text IN
        ('NEW', 'TRIAGED', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_REQUESTER')
    )
  `;
}
