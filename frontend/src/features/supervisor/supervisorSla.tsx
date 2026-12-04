import { Tag } from 'antd';
import type {
  SlaHealthStatus,
  SupervisorSlaFilter,
  TicketPriority,
  TicketRecord,
  TicketStatus,
  TicketStatusGroup,
} from '../../shared/api/types';
import {
  PRIORITY_METADATA,
  STATUS_METADATA,
} from '../../shared/components/tickets/ticketMetadata';

export type SupervisorSlaFilterOption = 'ALL' | SupervisorSlaFilter;

export const SUPERVISOR_STATUS_OPTIONS: {
  value: 'ALL' | TicketStatus;
  label: string;
}[] = [
  { value: 'ALL', label: 'Tất cả trạng thái' },
  ...(
    Object.entries(STATUS_METADATA) as [
      TicketStatus,
      { label: string; color: string },
    ][]
  ).map(([value, meta]) => ({
    value,
    label: meta.label,
  })),
];

export const SUPERVISOR_PRIORITY_OPTIONS: {
  value: 'ALL' | TicketPriority;
  label: string;
}[] = [
  { value: 'ALL', label: 'Tất cả mức ưu tiên' },
  ...(
    Object.entries(PRIORITY_METADATA) as [
      TicketPriority,
      { label: string; color: string },
    ][]
  ).map(([value, meta]) => ({
    value,
    label: meta.label,
  })),
];

export const SUPERVISOR_SLA_FILTER_OPTIONS: {
  value: SupervisorSlaFilterOption;
  label: string;
}[] = [
  { value: 'ALL', label: 'Tất cả tình trạng SLA' },
  { value: 'ATTENTION', label: 'Cần chú ý (Sắp quá hạn & Quá hạn)' },
  { value: 'BREACHED', label: 'Quá hạn SLA (Đang mở)' },
  { value: 'AT_RISK', label: 'Sắp quá hạn (≥80%)' },
  { value: 'ON_TRACK', label: 'Đúng hạn SLA' },
  { value: 'MET', label: 'Đạt cam kết SLA' },
  { value: 'COMPLETED_BREACHED', label: 'Đã xong · Quá hạn lịch sử' },
  { value: 'EXCLUDED', label: 'Không tính SLA' },
  { value: 'UNKNOWN', label: 'Chưa có dữ liệu SLA' },
];

export const STATUS_GROUP_LABELS: Record<TicketStatusGroup, string> = {
  QUEUE: 'Hàng đợi điều phối (NEW + TRIAGED)',
  IN_PROGRESS: 'Đang xử lý (ASSIGNED + IN_PROGRESS + WAITING_REQUESTER)',
  RESOLVED: 'Đã giải quyết & Đã đóng (RESOLVED + CLOSED)',
  OPEN: 'Tất cả Ticket đang mở',
};

export const SLA_STATUS_META: Record<
  SlaHealthStatus,
  { label: string; color: string }
> = {
  MET: { label: 'Đạt cam kết SLA', color: 'success' },
  ON_TRACK: { label: 'Đúng hạn SLA', color: 'processing' },
  AT_RISK: { label: 'Sắp quá hạn (≥80%)', color: 'warning' },
  BREACHED: { label: 'Vi phạm SLA', color: 'error' },
  EXCLUDED: { label: 'Không tính SLA', color: 'default' },
};

export function isCompletedTicketStatus(status: TicketStatus): boolean {
  return status === 'RESOLVED' || status === 'CLOSED';
}

export function isOpenTicketStatus(status: TicketStatus): boolean {
  return (
    status === 'NEW' ||
    status === 'TRIAGED' ||
    status === 'ASSIGNED' ||
    status === 'IN_PROGRESS' ||
    status === 'WAITING_REQUESTER'
  );
}

export function formatDateTimeVi(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleString('vi-VN');
}

export function renderSupervisorSlaCell(ticket: TicketRecord) {
  if (!ticket.sla) {
    return (
      <div className="iw-sla-cell">
        <Tag>Chưa có dữ liệu SLA</Tag>
        <span className="iw-sla-deadline">Thiếu hoặc chưa có bản ghi SLA</span>
      </div>
    );
  }

  if (ticket.status === 'REJECTED' || ticket.sla.overallStatus === 'EXCLUDED') {
    return (
      <div className="iw-sla-cell">
        <Tag color={SLA_STATUS_META.EXCLUDED.color}>
          {SLA_STATUS_META.EXCLUDED.label}
        </Tag>
        <span className="iw-sla-deadline">Không áp dụng đo SLA</span>
      </div>
    );
  }

  if (isCompletedTicketStatus(ticket.status)) {
    const completedAt = ticket.resolvedAt ?? ticket.closedAt;
    if (ticket.sla.overallStatus === 'BREACHED') {
      return (
        <div className="iw-sla-cell">
          <Tag color="volcano">Đã xong · Quá hạn lịch sử</Tag>
          <span className="iw-sla-deadline">
            Hoàn tất: {formatDateTimeVi(completedAt)}
          </span>
        </div>
      );
    }
    return (
      <div className="iw-sla-cell">
        <Tag color={SLA_STATUS_META.MET.color}>{SLA_STATUS_META.MET.label}</Tag>
        <span className="iw-sla-deadline">
          Hoàn tất: {formatDateTimeVi(completedAt)}
        </span>
      </div>
    );
  }

  const meta = SLA_STATUS_META[ticket.sla.overallStatus];
  const needsResponse = !ticket.sla.firstResponseAt;
  const nextLabel = needsResponse ? 'Hạn phản hồi' : 'Hạn giải quyết';
  const nextDue = needsResponse
    ? ticket.sla.responseDueAt
    : ticket.sla.resolutionDueAt;
  const deadlineClass =
    ticket.sla.overallStatus === 'BREACHED'
      ? 'iw-sla-deadline is-breached'
      : ticket.sla.overallStatus === 'AT_RISK'
        ? 'iw-sla-deadline is-risk'
        : 'iw-sla-deadline';

  return (
    <div className="iw-sla-cell">
      <Tag color={meta.color}>{meta.label}</Tag>
      <span className={deadlineClass}>
        {nextLabel}: {formatDateTimeVi(nextDue)}
      </span>
    </div>
  );
}

const AUDIT_ACTION_META: Record<string, { label: string; color: string }> = {
  TICKET_TRIAGED: { label: 'Phân loại Ticket (Triage)', color: 'cyan' },
  TICKET_ASSIGNED: { label: 'Phân công Technician', color: 'geekblue' },
  TICKET_REASSIGNED: { label: 'Phân công lại Technician', color: 'purple' },
  TICKET_PRIORITY_OVERRIDDEN: { label: 'Điều chỉnh mức ưu tiên', color: 'volcano' },
  TICKET_REJECTED: { label: 'Từ chối Ticket', color: 'error' },
};

export function getAuditActionMeta(action: string): {
  label: string;
  color: string;
} {
  return AUDIT_ACTION_META[action] ?? { label: action, color: 'default' };
}

export function formatAuditJsonSummary(json: string | null): string | null {
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as Record<string, unknown>;
    const parts: string[] = [];
    if (typeof parsed.status === 'string') parts.push(`Trạng thái: ${parsed.status}`);
    if (typeof parsed.priority === 'string') parts.push(`Ưu tiên: ${parsed.priority}`);
    if ('assigneeName' in parsed) {
      parts.push(
        `Phụ trách: ${typeof parsed.assigneeName === 'string' && parsed.assigneeName ? parsed.assigneeName : 'Chưa phân công'}`,
      );
    }
    if (typeof parsed.impact === 'string' && typeof parsed.urgency === 'string') {
      parts.push(`Ma trận: ${parsed.impact} × ${parsed.urgency}`);
    }
    return parts.length > 0 ? parts.join(' · ') : json;
  } catch {
    return json;
  }
}
