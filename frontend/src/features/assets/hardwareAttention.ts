import type { HardwareSnapshotRecord } from '../../shared/api/types';

const MAX_SNAPSHOT_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const RECENT_INCIDENT_WARNING_THRESHOLD = 3;

export function getHardwareAttention(
  snapshot: Pick<HardwareSnapshotRecord, 'receivedAt' | 'capacityBytes' | 'freeBytes'> | null,
  now: number,
) {
  if (!snapshot) return null;
  const age = now - Date.parse(snapshot.receivedAt);
  if (!Number.isFinite(age) || age < 0) return null;
  if (age >= MAX_SNAPSHOT_AGE_MS) return 'stale';

  const { capacityBytes, freeBytes } = snapshot;
  if (capacityBytes === null || freeBytes === null ||
      !/^[1-9]\d{0,18}$/.test(capacityBytes) || !/^(0|[1-9]\d{0,18})$/.test(freeBytes)) return null;
  return BigInt(freeBytes) * 10n <= BigInt(capacityBytes) ? 'low-disk' : null;
}
