import type {
  SlaHealthStatus,
  TicketSlaSnapshot,
  TicketStatus,
} from '../../api/types';

export interface SlaBadgeMeta {
  label: string;
  color: string;
  alertType: 'success' | 'info' | 'warning' | 'error';
  toneClass: 'met' | 'ontrack' | 'risk' | 'breached' | 'historical' | 'excluded';
}

export const UNIFIED_SLA_STATUS_META: Record<SlaHealthStatus, SlaBadgeMeta> = {
  MET: {
    label: 'Đạt cam kết SLA',
    color: 'success',
    alertType: 'success',
    toneClass: 'met',
  },
  ON_TRACK: {
    label: 'Đúng hạn SLA',
    color: 'processing',
    alertType: 'info',
    toneClass: 'ontrack',
  },
  AT_RISK: {
    label: 'Sắp quá hạn (≥80%)',
    color: 'warning',
    alertType: 'warning',
    toneClass: 'risk',
  },
  BREACHED: {
    label: 'Vi phạm SLA',
    color: 'error',
    alertType: 'error',
    toneClass: 'breached',
  },
  EXCLUDED: {
    label: 'Không tính SLA',
    color: 'default',
    alertType: 'info',
    toneClass: 'excluded',
  },
};

export const HISTORICAL_BREACHED_META: SlaBadgeMeta = {
  label: 'Đã xong · Quá hạn lịch sử',
  color: 'volcano',
  alertType: 'warning',
  toneClass: 'historical',
};

export function isTerminalCompletedStatus(status: TicketStatus): boolean {
  return status === 'RESOLVED' || status === 'CLOSED';
}

export function formatSlaDateTimeVi(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleString('vi-VN');
}

export function formatSlaDurationVi(totalMinutes: number): string {
  if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) return '0 phút';
  const rounded = Math.round(totalMinutes);
  const days = Math.floor(rounded / 1440);
  const hours = Math.floor((rounded % 1440) / 60);
  const mins = rounded % 60;

  const parts: string[] = [];
  if (days > 0) parts.push(`${days} ngày`);
  if (hours > 0) parts.push(`${hours} giờ`);
  if (mins > 0 || parts.length === 0) parts.push(`${mins} phút`);
  return parts.join(' ');
}

export function formatSlaRemainingVi(
  dueAtIso: string,
  nowMs: number = Date.now(),
): { text: string; isOverdue: boolean } {
  const dueMs = Date.parse(dueAtIso);
  if (Number.isNaN(dueMs)) {
    return { text: 'Chưa xác định hạn', isOverdue: false };
  }

  const diffMinutes = Math.round((dueMs - nowMs) / 60_000);
  if (diffMinutes < 0) {
    return {
      text: `Quá hạn ${formatSlaDurationVi(Math.abs(diffMinutes))}`,
      isOverdue: true,
    };
  }
  if (diffMinutes === 0) {
    return { text: 'Chạm hạn ngay lúc này', isOverdue: false };
  }
  return {
    text: `Còn ${formatSlaDurationVi(diffMinutes)}`,
    isOverdue: false,
  };
}

export function computeSlaElapsedPercent(
  createdAtIso: string,
  dueAtIso: string,
  completedAtIso: string | null,
  nowMs: number = Date.now(),
): number {
  const startMs = Date.parse(createdAtIso);
  const dueMs = Date.parse(dueAtIso);
  const referenceMs = completedAtIso ? Date.parse(completedAtIso) : nowMs;

  if (
    Number.isNaN(startMs) ||
    Number.isNaN(dueMs) ||
    Number.isNaN(referenceMs) ||
    dueMs <= startMs
  ) {
    return 0;
  }

  const ratio = ((referenceMs - startMs) / (dueMs - startMs)) * 100;
  return Math.max(0, Math.min(100, Math.round(ratio)));
}

export interface ResolvedTicketSlaView {
  kind: 'missing' | 'excluded' | 'completed' | 'active';
  badge: SlaBadgeMeta;
  headline: string;
  subline: string | null;
  responsePercent: number;
  resolutionPercent: number;
  responseRemainingText: string | null;
  resolutionRemainingText: string | null;
}

export function resolveTicketSlaDisplay(
  ticketStatus: TicketStatus,
  sla: TicketSlaSnapshot | null | undefined,
  options: {
    resolvedAt?: string | null;
    closedAt?: string | null;
    nowMs?: number;
  } = {},
): ResolvedTicketSlaView {
  const nowMs = options.nowMs ?? Date.now();

  if (!sla) {
    return {
      kind: 'missing',
      badge: {
        label: 'Chưa có dữ liệu SLA',
        color: 'default',
        alertType: 'info',
        toneClass: 'excluded',
      },
      headline: 'Chưa có bản ghi SLA cho yêu cầu này',
      subline: null,
      responsePercent: 0,
      resolutionPercent: 0,
      responseRemainingText: null,
      resolutionRemainingText: null,
    };
  }

  if (ticketStatus === 'REJECTED' || sla.overallStatus === 'EXCLUDED') {
    return {
      kind: 'excluded',
      badge: UNIFIED_SLA_STATUS_META.EXCLUDED,
      headline: 'Không áp dụng đo cam kết SLA',
      subline: null,
      responsePercent: 0,
      resolutionPercent: 0,
      responseRemainingText: null,
      resolutionRemainingText: null,
    };
  }

  const completedAt =
    sla.resolvedAt ?? options.resolvedAt ?? options.closedAt ?? null;
  const responseCompletedAt =
    sla.firstResponseAt ??
    (isTerminalCompletedStatus(ticketStatus) ? completedAt : null);

  const responsePercent = computeSlaElapsedPercent(
    sla.createdAt,
    sla.responseDueAt,
    responseCompletedAt,
    nowMs,
  );
  const resolutionPercent = computeSlaElapsedPercent(
    sla.createdAt,
    sla.resolutionDueAt,
    isTerminalCompletedStatus(ticketStatus) ? completedAt : null,
    nowMs,
  );

  if (isTerminalCompletedStatus(ticketStatus)) {
    const wasBreached = sla.overallStatus === 'BREACHED';
    return {
      kind: 'completed',
      badge: wasBreached
        ? HISTORICAL_BREACHED_META
        : UNIFIED_SLA_STATUS_META.MET,
      headline: `Hoàn tất: ${formatSlaDateTimeVi(completedAt)}`,
      subline: wasBreached
        ? 'Yêu cầu đã xử lý xong nhưng từng vượt hạn cam kết.'
        : 'Yêu cầu đã hoàn tất trong thời hạn cam kết.',
      responsePercent,
      resolutionPercent,
      responseRemainingText: responseCompletedAt
        ? `Đã phản hồi ${formatSlaDateTimeVi(responseCompletedAt)}`
        : null,
      resolutionRemainingText: completedAt
        ? `Đã giải quyết ${formatSlaDateTimeVi(completedAt)}`
        : null,
    };
  }

  const badge = UNIFIED_SLA_STATUS_META[sla.overallStatus];
  const needsFirstResponse = !sla.firstResponseAt;
  const nextLabel = needsFirstResponse ? 'Hạn phản hồi' : 'Hạn giải quyết';
  const nextDue = needsFirstResponse ? sla.responseDueAt : sla.resolutionDueAt;
  const nextRemaining = formatSlaRemainingVi(nextDue, nowMs);

  const responseRem = sla.firstResponseAt
    ? `Đã phản hồi ${formatSlaDateTimeVi(sla.firstResponseAt)}`
    : formatSlaRemainingVi(sla.responseDueAt, nowMs).text;

  const resolutionRem = formatSlaRemainingVi(sla.resolutionDueAt, nowMs).text;

  return {
    kind: 'active',
    badge,
    headline: `${nextLabel}: ${formatSlaDateTimeVi(nextDue)}`,
    subline: nextRemaining.text,
    responsePercent,
    resolutionPercent,
    responseRemainingText: responseRem,
    resolutionRemainingText: resolutionRem,
  };
}
