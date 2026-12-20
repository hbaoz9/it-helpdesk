import { Alert, Tag } from 'antd';
import type {
  SlaHealthStatus,
  TicketRecord,
  TicketSlaSnapshot,
  TicketStatus,
} from '../../api/types';
import {
  UNIFIED_SLA_STATUS_META,
  formatSlaDateTimeVi,
  formatSlaDurationVi,
  resolveTicketSlaDisplay,
} from './slaPresentation';
import './TicketSlaOverview.css';

export interface TicketSlaCellProps {
  ticket: Pick<TicketRecord, 'status' | 'sla' | 'resolvedAt' | 'closedAt'>;
  nowMs?: number;
}

export function TicketSlaCell({ ticket, nowMs }: TicketSlaCellProps) {
  const view = resolveTicketSlaDisplay(ticket.status, ticket.sla, {
    resolvedAt: ticket.resolvedAt,
    closedAt: ticket.closedAt,
    nowMs,
  });

  if (view.kind === 'missing') {
    return (
      <div className="sd-sla-cell">
        <Tag>{view.badge.label}</Tag>
      </div>
    );
  }

  const toneSuffix =
    view.badge.toneClass === 'breached'
      ? ' is-breached'
      : view.badge.toneClass === 'risk'
        ? ' is-risk'
        : '';

  return (
    <div className="sd-sla-cell">
      <Tag color={view.badge.color}>{view.badge.label}</Tag>
      <span className={`sd-sla-cell-due${toneSuffix}`}>{view.headline}</span>
      {view.kind === 'active' && view.subline && (
        <span className={`sd-sla-cell-remaining${toneSuffix}`}>
          {view.subline}
        </span>
      )}
    </div>
  );
}

export interface TicketSlaOverviewProps {
  ticketStatus: TicketStatus;
  sla: TicketSlaSnapshot | null | undefined;
  slaError?: string | null;
  loading?: boolean;
  resolvedAt?: string | null;
  closedAt?: string | null;
  stacked?: boolean;
  nowMs?: number;
}

function getMilestoneToneClass(status: SlaHealthStatus): string {
  if (status === 'BREACHED') return 'is-breached';
  if (status === 'AT_RISK') return 'is-risk';
  if (status === 'MET') return 'is-met';
  return '';
}

export function TicketSlaOverview({
  ticketStatus,
  sla,
  slaError = null,
  loading = false,
  resolvedAt,
  closedAt,
  stacked = false,
  nowMs,
}: TicketSlaOverviewProps) {
  if (slaError) {
    return (
      <Alert
        type="warning"
        showIcon
        title="Không xác định được SLA"
        description={slaError}
      />
    );
  }

  if (!sla) {
    return (
      <Alert
        type="info"
        showIcon
        title={
          loading ? 'Đang tải trạng thái SLA...' : 'Chưa có dữ liệu SLA'
        }
        description={
          loading
            ? undefined
            : 'Ticket cũ hoặc chưa có bản ghi SLA snapshot hợp lệ.'
        }
      />
    );
  }

  const view = resolveTicketSlaDisplay(ticketStatus, sla, {
    resolvedAt,
    closedAt,
    nowMs,
  });

  if (view.kind === 'excluded') {
    return (
      <Alert
        type="info"
        showIcon
        title="Không áp dụng đo cam kết SLA"
        description="Yêu cầu đã từ chối hoặc nằm ngoài phạm vi đo thời hạn SLA."
      />
    );
  }

  const responseMeta = UNIFIED_SLA_STATUS_META[sla.responseStatus];
  const resolutionMeta = UNIFIED_SLA_STATUS_META[sla.resolutionStatus];
  const responseTone = getMilestoneToneClass(sla.responseStatus);
  const resolutionTone = getMilestoneToneClass(sla.resolutionStatus);

  return (
    <div className="sd-sla-overview">
      {view.kind === 'active' &&
        (sla.overallStatus === 'AT_RISK' ||
          sla.overallStatus === 'BREACHED') && (
          <Alert
            type={view.badge.alertType}
            showIcon
            title={
              sla.overallStatus === 'BREACHED'
                ? 'Ticket đã quá hạn cam kết SLA'
                : 'Ticket sắp chạm hạn cam kết SLA (≥80% thời lượng)'
            }
            description={view.subline ?? undefined}
          />
        )}

      {view.kind === 'completed' && view.subline && (
        <Alert
          type={view.badge.alertType}
          showIcon
          title={view.subline}
        />
      )}

      <div
        className="sd-sla-milestones"
        style={stacked ? { gridTemplateColumns: '1fr' } : undefined}
      >
        <div className="sd-sla-milestone">
          <div className="sd-sla-milestone-head">
            <span className="sd-sla-milestone-title">Phản hồi đầu tiên</span>
            <Tag color={responseMeta.color}>{responseMeta.label}</Tag>
          </div>
          <div className="sd-sla-milestone-due">
            Hạn: {formatSlaDateTimeVi(sla.responseDueAt)}
          </div>
          {view.responseRemainingText && (
            <div className={`sd-sla-milestone-countdown ${responseTone}`}>
              {view.responseRemainingText}
            </div>
          )}
          <div className="sd-sla-progress-track" aria-hidden="true">
            <div
              className={`sd-sla-progress-fill ${responseTone}`}
              style={{ width: `${view.responsePercent}%` }}
            />
          </div>
        </div>

        <div className="sd-sla-milestone">
          <div className="sd-sla-milestone-head">
            <span className="sd-sla-milestone-title">Giải quyết sự cố</span>
            <Tag color={resolutionMeta.color}>{resolutionMeta.label}</Tag>
          </div>
          <div className="sd-sla-milestone-due">
            Hạn: {formatSlaDateTimeVi(sla.resolutionDueAt)}
          </div>
          {view.resolutionRemainingText && (
            <div className={`sd-sla-milestone-countdown ${resolutionTone}`}>
              {view.resolutionRemainingText}
            </div>
          )}
          <div className="sd-sla-progress-track" aria-hidden="true">
            <div
              className={`sd-sla-progress-fill ${resolutionTone}`}
              style={{ width: `${view.resolutionPercent}%` }}
            />
          </div>
        </div>
      </div>

      <span className="sd-sla-policy-caption">
        Mục tiêu SLA 24/7 chốt khi tạo yêu cầu (chính sách{' '}
        {sla.policyPriority ?? sla.priority} · rev {sla.policyRevision}): phản
        hồi {formatSlaDurationVi(sla.responseTargetMinutes)}, giải quyết{' '}
        {formatSlaDurationVi(sla.resolutionTargetMinutes)}.
      </span>
    </div>
  );
}

export default TicketSlaOverview;
