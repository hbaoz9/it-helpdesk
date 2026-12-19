import type { AssetCondition } from '../generated/prisma/client.js';

const RECENT_INCIDENT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
export const ASSIGNABLE_CONDITIONS: readonly AssetCondition[] = ['NEW', 'GOOD', 'FAIR'];

export function recentIncidentWindow(now: Date) {
  return { gte: new Date(now.getTime() - RECENT_INCIDENT_WINDOW_MS), lte: now };
}

export function warrantyWindow(now: Date) {
  // Use the server's calendar day, encoded as UTC midnight for PostgreSQL DATE.
  const start = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 30);
  return { start, end };
}

export function warrantyAttention(expires: Date | null, now: Date) {
  if (!expires) return null;
  const { start, end } = warrantyWindow(now);
  if (expires < start) return 'expired';
  return expires <= end ? 'expiring' : null;
}
