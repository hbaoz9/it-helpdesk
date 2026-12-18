import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { AssetRecordsQueryDto } from './dto/asset.dto.js';

type HistoryFilters = Pick<AssetRecordsQueryDto, 'assetId' | 'type' | 'dateFrom' | 'dateTo' | 'search'>;

export interface AssetHistoryItem {
  id: string;
  assetId: string;
  actorId: string | null;
  action: string;
  details: Prisma.JsonValue | null;
  createdAt: Date;
  asset: { id: string; assetTag: string; name: string };
  actor: { id: string; fullName: string } | null;
}

export async function readAssetHistory(
  prisma: PrismaService,
  filters: HistoryFilters,
  pagination?: Pick<AssetRecordsQueryDto, 'page' | 'limit'>,
) {
  const search = filters.search && `%${filters.search}%`;
  const assetFilter = filters.assetId ? Prisma.sql`AND a.id = ${filters.assetId}::uuid` : Prisma.empty;
  const searchFilter = search ? Prisma.sql`AND (a.asset_tag ILIKE ${search} OR a.name ILIKE ${search})` : Prisma.empty;
  const actionFilter = filters.type ? Prisma.sql`AND action = ${filters.type}` : Prisma.empty;
  const fromFilter = filters.dateFrom ? Prisma.sql`AND created_at >= ${filters.dateFrom}` : Prisma.empty;
  const toFilter = filters.dateTo ? Prisma.sql`AND created_at <= ${filters.dateTo}` : Prisma.empty;
  const limit = pagination
    ? Prisma.sql`LIMIT ${pagination.limit} OFFSET ${(pagination.page - 1) * pagination.limit}`
    : Prisma.empty;

  // Only the persisted link identifies the asset. Audit payloads, current
  // device data and hardware snapshot fields do not belong in staff history.
  const rows = await prisma.$queryRaw<Array<{ total: bigint } & (AssetHistoryItem | { id: null })>>(Prisma.sql`
    WITH scoped_assets AS (
      SELECT a.id, a.asset_tag, a.name FROM assets a WHERE TRUE ${assetFilter} ${searchFilter}
    ), events AS (
      SELECT h.id, h.asset_id, h.actor_id, h.action::text AS action, h.details, h.created_at
      FROM asset_history h JOIN scoped_assets a ON a.id = h.asset_id
      UNION ALL
      SELECT log.id, link.asset_id, log.actor_id, log.action, NULL::jsonb, log.created_at
      FROM asset_device_links link
      JOIN scoped_assets a ON a.id = link.asset_id
      JOIN audit_logs log ON log.entity_type = 'ASSET_DEVICE_LINK' AND log.entity_id = link.id::text
      WHERE log.action IN ('ASSET_DEVICE_LINK_CONFIRMED', 'ASSET_DEVICE_LINK_ENDED', 'ASSET_HARDWARE_SYNCED')
    ), filtered AS NOT MATERIALIZED (
      SELECT * FROM events WHERE TRUE ${actionFilter} ${fromFilter} ${toFilter}
    ), page AS (
      SELECT * FROM filtered ORDER BY created_at DESC, id DESC ${limit}
    ), totals AS (
      SELECT count(*) AS total FROM filtered
    )
    SELECT totals.total, page.id, page.asset_id AS "assetId", page.actor_id AS "actorId",
      page.action, page.details, page.created_at AS "createdAt",
      jsonb_build_object('id', a.id, 'assetTag', a.asset_tag, 'name', a.name) AS asset,
      CASE WHEN actor.id IS NOT NULL THEN jsonb_build_object('id', actor.id, 'fullName', actor.full_name) END AS actor
    FROM totals
    LEFT JOIN page ON TRUE
    LEFT JOIN scoped_assets a ON a.id = page.asset_id
    LEFT JOIN users actor ON actor.id = page.actor_id
    ORDER BY page.created_at DESC, page.id DESC
  `);

  const items: AssetHistoryItem[] = [];
  for (const row of rows) {
    if (row.id === null) continue;
    const { total: _total, ...item } = row;
    items.push(item);
  }
  return { items, total: Number(rows[0]?.total ?? 0n) };
}
