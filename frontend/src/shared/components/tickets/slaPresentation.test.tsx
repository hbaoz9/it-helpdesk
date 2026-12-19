import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { TicketSlaSnapshot } from '../../api/types';
import { TicketSlaCell, TicketSlaOverview } from './TicketSlaOverview';
import {
  computeSlaElapsedPercent,
  formatSlaDurationVi,
  formatSlaRemainingVi,
  resolveTicketSlaDisplay,
} from './slaPresentation';

const NOW_MS = Date.parse('2026-12-19T10:00:00.000Z');

const BASE_SLA: TicketSlaSnapshot = {
  ticketId: 't-100',
  priority: 'P2',
  status: 'IN_PROGRESS',
  createdAt: '2026-12-19T08:00:00.000Z',
  deadlineBasis: 'AT_TICKET_CREATION',
  policyPriority: 'P2',
  policyRevision: 1,
  responseTargetMinutes: 60,
  resolutionTargetMinutes: 240,
  responseDueAt: '2026-12-19T09:00:00.000Z',
  resolutionDueAt: '2026-12-19T12:00:00.000Z',
  firstResponseAt: '2026-12-19T08:25:00.000Z',
  resolvedAt: null,
  responseStatus: 'MET',
  resolutionStatus: 'ON_TRACK',
  overallStatus: 'ON_TRACK',
};

describe('H01 SLA UI presentation & shared components', () => {
  it('formats Vietnamese SLA durations and remaining/overdue countdowns accurately', () => {
    expect(formatSlaDurationVi(45)).toBe('45 phút');
    expect(formatSlaDurationVi(120)).toBe('2 giờ');
    expect(formatSlaDurationVi(150)).toBe('2 giờ 30 phút');
    expect(formatSlaDurationVi(1500)).toBe('1 ngày 1 giờ');

    const remaining = formatSlaRemainingVi('2026-12-19T12:00:00.000Z', NOW_MS);
    expect(remaining).toEqual({ text: 'Còn 2 giờ', isOverdue: false });

    const overdue = formatSlaRemainingVi('2026-12-19T09:25:00.000Z', NOW_MS);
    expect(overdue).toEqual({ text: 'Quá hạn 35 phút', isOverdue: true });
  });

  it('computes clamped 0..100 elapsed percentage for open and completed milestones', () => {
    expect(
      computeSlaElapsedPercent(
        '2026-12-19T08:00:00.000Z',
        '2026-12-19T12:00:00.000Z',
        null,
        NOW_MS,
      ),
    ).toBe(50);

    expect(
      computeSlaElapsedPercent(
        '2026-12-19T08:00:00.000Z',
        '2026-12-19T09:00:00.000Z',
        null,
        NOW_MS,
      ),
    ).toBe(100);
  });

  it('distinguishes active breach vs historical completed breach and excluded tickets', () => {
    const activeBreach = resolveTicketSlaDisplay(
      'IN_PROGRESS',
      {
        ...BASE_SLA,
        resolutionDueAt: '2026-12-19T09:30:00.000Z',
        resolutionStatus: 'BREACHED',
        overallStatus: 'BREACHED',
      },
      { nowMs: NOW_MS },
    );
    expect(activeBreach.kind).toBe('active');
    expect(activeBreach.badge.label).toBe('Vi phạm SLA');
    expect(activeBreach.subline).toBe('Quá hạn 30 phút');

    const historicalBreach = resolveTicketSlaDisplay(
      'RESOLVED',
      {
        ...BASE_SLA,
        status: 'RESOLVED',
        resolvedAt: '2026-12-19T13:00:00.000Z',
        resolutionStatus: 'BREACHED',
        overallStatus: 'BREACHED',
      },
      { resolvedAt: '2026-12-19T13:00:00.000Z', nowMs: NOW_MS },
    );
    expect(historicalBreach.kind).toBe('completed');
    expect(historicalBreach.badge.label).toBe('Đã xong · Quá hạn lịch sử');

    const excluded = resolveTicketSlaDisplay(
      'REJECTED',
      { ...BASE_SLA, status: 'REJECTED', overallStatus: 'EXCLUDED' },
      { nowMs: NOW_MS },
    );
    expect(excluded.kind).toBe('excluded');
    expect(excluded.badge.label).toBe('Không tính SLA');
  });

  it('renders TicketSlaCell and TicketSlaOverview consistently for active, risk, and missing SLA', () => {
    const riskSla: TicketSlaSnapshot = {
      ...BASE_SLA,
      resolutionDueAt: '2026-12-19T10:20:00.000Z',
      resolutionStatus: 'AT_RISK',
      overallStatus: 'AT_RISK',
    };

    const cellHtml = renderToStaticMarkup(
      <TicketSlaCell
        ticket={{
          status: 'IN_PROGRESS',
          sla: riskSla,
          resolvedAt: null,
          closedAt: null,
        }}
        nowMs={NOW_MS}
      />,
    );
    expect(cellHtml).toContain('Sắp quá hạn (≥80%)');
    expect(cellHtml).toContain('Còn 20 phút');

    const overviewHtml = renderToStaticMarkup(
      <TicketSlaOverview
        ticketStatus="IN_PROGRESS"
        sla={riskSla}
        nowMs={NOW_MS}
      />,
    );
    expect(overviewHtml).toContain('Ticket sắp chạm hạn cam kết SLA');
    expect(overviewHtml).toContain('Phản hồi đầu tiên');
    expect(overviewHtml).toContain('Giải quyết sự cố');
    expect(overviewHtml).toContain('phản hồi 1 giờ, giải quyết 4 giờ');

    const errorHtml = renderToStaticMarkup(
      <TicketSlaOverview
        ticketStatus="NEW"
        sla={null}
        slaError="Máy chủ SLA bận"
      />,
    );
    expect(errorHtml).toContain('Không xác định được SLA');
    expect(errorHtml).toContain('Máy chủ SLA bận');
  });
});
