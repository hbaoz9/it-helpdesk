import DataTable from '../../shared/components/DataTable';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Col,
  Descriptions,
  Empty,
  Input,
  Row,
  Select,
  Space,
  Spin,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useSearchParams } from 'react-router-dom';
import {
  getSupervisorDashboard,
  getSupervisorTicketCount,
  getTickets,
} from '../../shared/api/tickets';
import type {
  SupervisorDashboardSummary,
  SupervisorTechnicianSummary,
  TicketPriority,
  TicketRecord,
  TicketStatus,
  TicketStatusGroup,
} from '../../shared/api/types';
import TicketPriorityTag from '../../shared/components/tickets/TicketPriorityTag';
import TicketStatusTag from '../../shared/components/tickets/TicketStatusTag';
import {
  PRIORITY_METADATA,
  STATUS_METADATA,
} from '../../shared/components/tickets/ticketMetadata';
import SupervisorWorkbenchDrawer from './SupervisorWorkbenchDrawer';
import {
  STATUS_GROUP_LABELS,
  SUPERVISOR_PRIORITY_OPTIONS,
  SUPERVISOR_SLA_FILTER_OPTIONS,
  SUPERVISOR_STATUS_OPTIONS,
  type SupervisorSlaFilterOption,
  formatDateTimeVi,
  renderSupervisorSlaCell,
} from './supervisorSla';
import '../../styles/InternalWorkspace.css';

const PAGE_SIZE = 10;

const VALID_STATUS_GROUPS: TicketStatusGroup[] = [
  'QUEUE',
  'IN_PROGRESS',
  'RESOLVED',
  'OPEN',
];

function parseInitialStatus(value: string | null): 'ALL' | TicketStatus {
  if (value && value in STATUS_METADATA) {
    return value as TicketStatus;
  }
  return 'ALL';
}

function parseInitialStatusGroup(value: string | null): TicketStatusGroup | null {
  if (value && VALID_STATUS_GROUPS.includes(value as TicketStatusGroup)) {
    return value as TicketStatusGroup;
  }
  return null;
}

function parseInitialPriority(value: string | null): 'ALL' | TicketPriority {
  if (value && value in PRIORITY_METADATA) {
    return value as TicketPriority;
  }
  return 'ALL';
}

function parseInitialSlaStatus(value: string | null): SupervisorSlaFilterOption {
  if (
    value &&
    SUPERVISOR_SLA_FILTER_OPTIONS.some((item) => item.value === value)
  ) {
    return value as SupervisorSlaFilterOption;
  }
  return 'ALL';
}

const SupervisorDashboardPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();

  const [dashboard, setDashboard] =
    useState<SupervisorDashboardSummary | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [totalTicketsCount, setTotalTicketsCount] = useState(0);
  const [ticketsLoading, setTicketsLoading] = useState(true);
  const [ticketsError, setTicketsError] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const [searchQuery, setSearchQuery] = useState(
    () => searchParams.get('search') ?? '',
  );
  const [statusFilter, setStatusFilter] = useState<'ALL' | TicketStatus>(() =>
    parseInitialStatus(searchParams.get('status')),
  );
  const [statusGroupFilter, setStatusGroupFilter] =
    useState<TicketStatusGroup | null>(() =>
      parseInitialStatusGroup(searchParams.get('statusGroup')),
    );
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | TicketPriority>(
    () => parseInitialPriority(searchParams.get('priority')),
  );
  const [assigneeFilter, setAssigneeFilter] = useState<string>(
    () => searchParams.get('assigneeId') ?? 'ALL',
  );
  const [slaFilter, setSlaFilter] = useState<SupervisorSlaFilterOption>(() =>
    parseInitialSlaStatus(searchParams.get('slaStatus')),
  );

  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(() =>
    searchParams.get('ticket'),
  );
  const [reloadTick, setReloadTick] = useState(0);
  const [summaryReload, setSummaryReload] = useState(0);
  const listRequestId = useRef(0);

  // Sync deep-link ?ticket=<id> when navigating from notifications
  useEffect(() => {
    const ticketParam = searchParams.get('ticket');
    if (!ticketParam) return;
    const timer = setTimeout(() => {
      setSelectedTicketId(ticketParam);
    }, 0);
    return () => clearTimeout(timer);
  }, [searchParams]);

  const loadDashboardSummary = useCallback(() => {
    setDashboardLoading(true);
    setDashboardError(null);
    setSummaryReload((value) => value + 1);
  }, []);

  useEffect(() => {
    let active = true;
    getSupervisorDashboard()
      .then((dashResult) => {
        if (!active) return;
        setDashboard(dashResult);
        setDashboardError(null);
      })
      .catch((cause: unknown) => {
        if (active) {
          setDashboardError(
            cause instanceof Error
              ? cause.message
              : 'Không tải được dữ liệu tổng quan Dashboard',
          );
        }
      })
      .finally(() => {
        if (active) setDashboardLoading(false);
      });
    return () => {
      active = false;
    };
  }, [summaryReload]);

  useEffect(() => {
    let active = true;
    const reqId = ++listRequestId.current;
    const trimmedSearch = searchQuery.trim();
    const timer = setTimeout(
      () => {
        setTicketsLoading(true);
        setTicketsError(null);

        const baseFilters = {
          scope: 'supervisor' as const,
          status: statusFilter === 'ALL' ? undefined : statusFilter,
          statusGroup:
            statusFilter === 'ALL' && statusGroupFilter
              ? statusGroupFilter
              : undefined,
          priority: priorityFilter === 'ALL' ? undefined : priorityFilter,
          assigneeId: assigneeFilter === 'ALL' ? undefined : assigneeFilter,
          slaStatus: slaFilter === 'ALL' ? undefined : slaFilter,
          search: trimmedSearch || undefined,
        };

        Promise.all([
          getTickets({ ...baseFilters, page, limit: PAGE_SIZE }),
          getSupervisorTicketCount(baseFilters),
        ])
          .then(([ticketRows, total]) => {
            if (!active || reqId !== listRequestId.current) return;
            const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
            if (page > lastPage) {
              setPage(lastPage);
              return;
            }
            setTickets(ticketRows);
            setTotalTicketsCount(total);
            setTicketsError(null);
          })
          .catch((cause: unknown) => {
            if (!active || reqId !== listRequestId.current) return;
            setTicketsError(
              cause instanceof Error
                ? cause.message
                : 'Không tải được danh sách Ticket',
            );
          })
          .finally(() => {
            if (active && reqId === listRequestId.current) {
              setTicketsLoading(false);
            }
          });
      },
      trimmedSearch ? 300 : 0,
    );

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    statusFilter,
    statusGroupFilter,
    priorityFilter,
    assigneeFilter,
    slaFilter,
    searchQuery,
    page,
    reloadTick,
  ]);

  const refreshAll = useCallback(() => {
    loadDashboardSummary();
    setReloadTick((v) => v + 1);
  }, [loadDashboardSummary]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    statusFilter !== 'ALL' ||
    statusGroupFilter !== null ||
    priorityFilter !== 'ALL' ||
    assigneeFilter !== 'ALL' ||
    slaFilter !== 'ALL';

  const resetFilters = useCallback(() => {
    setSearchQuery('');
    setStatusFilter('ALL');
    setStatusGroupFilter(null);
    setPriorityFilter('ALL');
    setAssigneeFilter('ALL');
    setSlaFilter('ALL');
    setPage(1);
    setSearchParams({}, { replace: true });
  }, [setSearchParams]);

  const applyQuickFilter = useCallback(
    (next: {
      status?: 'ALL' | TicketStatus;
      statusGroup?: TicketStatusGroup | null;
      priority?: 'ALL' | TicketPriority;
      assigneeId?: string;
      slaStatus?: SupervisorSlaFilterOption;
    }) => {
      setSearchQuery('');
      setStatusFilter(next.status ?? 'ALL');
      setStatusGroupFilter(next.statusGroup ?? null);
      setPriorityFilter(next.priority ?? 'ALL');
      setAssigneeFilter(next.assigneeId ?? 'ALL');
      setSlaFilter(next.slaStatus ?? 'ALL');
      setPage(1);
    },
    [],
  );

  const assigneeOptions = useMemo(() => {
    const technicians = dashboard?.workloadByTechnician ?? [];
    return [
      { value: 'ALL', label: 'Tất cả người phụ trách' },
      { value: 'UNASSIGNED', label: 'Chưa phân công (Unassigned)' },
      ...technicians.map((tech) => ({
        value: tech.id,
        label: `${tech.fullName} (Đang giữ: ${tech.activeAssignedCount})`,
      })),
    ];
  }, [dashboard]);

  const workloadColumns: ColumnsType<SupervisorTechnicianSummary> = [
    {
      title: 'Kỹ thuật viên',
      dataIndex: 'fullName',
      key: 'fullName',
      render: (name: string, tech) => (
        <div>
          <strong>{name}</strong>
          <div className="iw-muted" style={{ fontSize: 12 }}>
            {tech.email}
          </div>
        </div>
      ),
    },
    {
      title: 'Tổng đang mở',
      dataIndex: 'activeAssignedCount',
      key: 'activeAssignedCount',
      render: (count: number) => (
        <Tag color={count > 3 ? 'volcano' : count > 0 ? 'blue' : 'default'}>
          {count} Ticket
        </Tag>
      ),
    },
    {
      title: 'Đã giao',
      dataIndex: 'assignedCount',
      key: 'assignedCount',
    },
    {
      title: 'Đang xử lý',
      dataIndex: 'inProgressCount',
      key: 'inProgressCount',
    },
    {
      title: 'Chờ phản hồi',
      dataIndex: 'waitingRequesterCount',
      key: 'waitingRequesterCount',
    },
    {
      title: 'Đã giải quyết',
      dataIndex: 'resolvedCount',
      key: 'resolvedCount',
    },
    {
      title: 'Đã đóng',
      dataIndex: 'closedCount',
      key: 'closedCount',
    },
    {
      title: 'Lọc Ticket',
      key: 'filter',
      width: 120,
      render: (_, tech) => (
        <Button
          size="small"
          type={assigneeFilter === tech.id ? 'primary' : 'default'}
          onClick={() => {
            if (assigneeFilter === tech.id) {
              setAssigneeFilter('ALL');
            } else {
              setAssigneeFilter(tech.id);
            }
            setPage(1);
          }}
        >
          {assigneeFilter === tech.id ? 'Đang lọc' : 'Xem Ticket'}
        </Button>
      ),
    },
  ];

  const ticketColumns: ColumnsType<TicketRecord> = [
    {
      title: 'Tiêu đề sự cố',
      dataIndex: 'title',
      key: 'title',
      className: 'sd-table-main-cell',
      render: (title: string, record) => (
        <div>
          <span className="iw-ticket-code sd-table-id">{record.code}</span>
          <div className="iw-ticket-title">{title}</div>
          <span className="iw-muted" style={{ fontSize: 12 }}>
            {record.category.name} · Người gửi: {record.requester.fullName}
          </span>
        </div>
      ),
    },
    {
      title: 'Ưu tiên',
      dataIndex: 'priority',
      key: 'priority',
      width: 105,
      render: (priority: TicketRecord['priority']) => (
        <TicketPriorityTag priority={priority} />
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 123,
      render: (status: TicketRecord['status']) => (
        <TicketStatusTag status={status} />
      ),
    },
    {
      title: 'Tình trạng SLA',
      key: 'sla',
      width: 158,
      render: (_, record) => renderSupervisorSlaCell(record),
    },
    {
      title: 'Người phụ trách',
      key: 'assignee',
      width: 130,
      render: (_, record) =>
        record.assignee ? (
          <strong>{record.assignee.fullName}</strong>
        ) : (
          <span className="iw-muted">Chưa phân công</span>
        ),
    },
    {
      title: 'Thời điểm tạo',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 128,
      render: (val: string) => formatDateTimeVi(val),
    },
    {
      title: 'Thao tác',
      key: 'action',
      width: 135,
      fixed: 'right',
      render: (_, record) => (
        <Button
          type="link"
          size="small"
          onClick={() => setSelectedTicketId(record.id)}
        >
          Chi tiết / Điều phối
        </Button>
      ),
    },
  ];

  const handleCloseDrawer = () => {
    setSelectedTicketId(null);
    if (searchParams.has('ticket')) {
      const next = new URLSearchParams(searchParams);
      next.delete('ticket');
      setSearchParams(next, { replace: true });
    }
  };

  return (
    <div className="iw-stack">
      {dashboardError && (
        <Alert
          type="error"
          showIcon
          message="Không tải được số liệu tổng quan Dashboard"
          description={dashboardError}
          action={
            <Button size="small" onClick={loadDashboardSummary}>
              Thử lại
            </Button>
          }
        />
      )}

      {dashboardLoading ? (
        <div role="status" aria-label="Đang tải dữ liệu giám sát" style={{ textAlign: 'center', padding: 48 }}>
          <Spin size="large" tip="Đang tải dữ liệu giám sát..." />
        </div>
      ) : !dashboardError && dashboard ? (
        <>
          {/* Hàng KPI chính theo SUP-06.1 (nhấp vào từng thẻ để lọc khớp 100% danh sách) */}
          <Row gutter={[16, 16]}>
            <Col xs={24} sm={12} xl={4}>
              <div
                className={`iw-card iw-stat iw-stat-clickable ${!hasActiveFilters ? 'is-active' : ''}`}
                role="button"
                tabIndex={0}
                onClick={resetFilters}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') resetFilters();
                }}
              >
                <div className="iw-stat-label">Tổng số Ticket</div>
                <div className="iw-stat-value">{dashboard.totalTickets}</div>
                <div className="iw-stat-meta">
                  Chờ điều phối: {dashboard.triageQueueCount} · Từ chối:{' '}
                  {dashboard.byStatus.REJECTED}
                </div>
              </div>
            </Col>

            <Col xs={24} sm={12} xl={5}>
              <div
                className={`iw-card iw-stat iw-stat-clickable ${statusGroupFilter === 'IN_PROGRESS' && statusFilter === 'ALL' ? 'is-active' : ''}`}
                role="button"
                tabIndex={0}
                onClick={() =>
                  applyQuickFilter({ statusGroup: 'IN_PROGRESS' })
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ')
                    applyQuickFilter({ statusGroup: 'IN_PROGRESS' });
                }}
              >
                <div className="iw-stat-label">Đang xử lý</div>
                <div className="iw-stat-value is-cyan">
                  {dashboard.inProgressCount}
                </div>
                <div className="iw-stat-meta">
                  Đã giao: {dashboard.byStatus.ASSIGNED} · Xử lý:{' '}
                  {dashboard.byStatus.IN_PROGRESS} · Chờ KH:{' '}
                  {dashboard.byStatus.WAITING_REQUESTER}
                </div>
              </div>
            </Col>

            <Col xs={24} sm={12} xl={5}>
              <div
                className={`iw-card iw-stat iw-stat-clickable ${statusGroupFilter === 'RESOLVED' && statusFilter === 'ALL' ? 'is-active' : ''}`}
                role="button"
                tabIndex={0}
                onClick={() => applyQuickFilter({ statusGroup: 'RESOLVED' })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ')
                    applyQuickFilter({ statusGroup: 'RESOLVED' });
                }}
              >
                <div className="iw-stat-label">Đã giải quyết</div>
                <div className="iw-stat-value is-green">
                  {dashboard.resolvedCount}
                </div>
                <div className="iw-stat-meta">
                  RESOLVED: {dashboard.byStatus.RESOLVED} · CLOSED:{' '}
                  {dashboard.byStatus.CLOSED}
                </div>
              </div>
            </Col>

            <Col xs={24} sm={12} xl={5}>
              <div
                className={`iw-card iw-stat iw-stat-clickable ${slaFilter === 'BREACHED' ? 'is-active' : ''}`}
                role="button"
                tabIndex={0}
                onClick={() => applyQuickFilter({ slaStatus: 'BREACHED' })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ')
                    applyQuickFilter({ slaStatus: 'BREACHED' });
                }}
              >
                <div className="iw-stat-label">Quá hạn SLA (Đang mở)</div>
                <div className="iw-stat-value is-red">
                  {dashboard.sla.breached}
                </div>
                <div className="iw-stat-meta">
                  {dashboard.sla.completedBreached > 0
                    ? `Không tính ${dashboard.sla.completedBreached} Ticket đã đóng/giải quyết`
                    : 'Chỉ tính Ticket đang mở'}
                </div>
              </div>
            </Col>

            <Col xs={24} sm={12} xl={5}>
              <div
                className={`iw-card iw-stat iw-stat-clickable ${slaFilter === 'AT_RISK' ? 'is-active' : ''}`}
                role="button"
                tabIndex={0}
                onClick={() => applyQuickFilter({ slaStatus: 'AT_RISK' })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ')
                    applyQuickFilter({ slaStatus: 'AT_RISK' });
                }}
              >
                <div className="iw-stat-label">Có nguy cơ quá hạn (≥80%)</div>
                <div className="iw-stat-value is-amber">
                  {dashboard.sla.atRisk}
                </div>
                <div className="iw-stat-meta">
                  Đúng hạn: {dashboard.sla.onTrack} · Chưa phân công:{' '}
                  {dashboard.unassignedCount}
                </div>
              </div>
            </Col>
          </Row>

          {/* Cảnh báo nếu có Ticket đang mở thiếu dữ liệu SLA */}
          {dashboard.sla.activeUnknown > 0 && (
            <Alert
              type="warning"
              showIcon
              message={`Có ${dashboard.sla.activeUnknown} Ticket đang mở chưa có dữ liệu SLA hợp lệ`}
              description="Các Ticket này được phân loại vào 'Chưa có dữ liệu SLA' để tránh báo sai trạng thái đúng hạn hoặc quá hạn."
              action={
                <Button
                  size="small"
                  onClick={() =>
                    applyQuickFilter({
                      statusGroup: 'OPEN',
                      slaStatus: 'UNKNOWN',
                    })
                  }
                >
                  Xem danh sách
                </Button>
              }
            />
          )}

          {/* Phân bố theo Trạng thái, Priority & SLA */}
          <Row gutter={[16, 16]}>
            <Col xs={24} lg={13}>
              <div className="iw-card" style={{ height: '100%' }}>
                <div className="iw-card-header">
                  <div>
                    <h2 className="iw-card-title">
                      Thống kê theo Trạng thái Ticket
                    </h2>
                    <p className="iw-card-subtitle">
                      Số liệu khớp trực tiếp với cơ sở dữ liệu; nhấp vào từng
                      trạng thái để lọc danh sách bên dưới
                    </p>
                  </div>
                </div>
                <Descriptions column={{ xs: 1, sm: 2 }} size="small" bordered>
                  {(
                    Object.keys(STATUS_METADATA) as TicketStatus[]
                  ).map((st) => (
                    <Descriptions.Item
                      key={st}
                      label={<TicketStatusTag status={st} />}
                    >
                      <Button
                        type="link"
                        size="small"
                        style={{ padding: 0, fontWeight: 700 }}
                        onClick={() => applyQuickFilter({ status: st })}
                      >
                        {dashboard.byStatus[st]} Ticket
                      </Button>
                    </Descriptions.Item>
                  ))}
                </Descriptions>
              </div>
            </Col>

            <Col xs={24} lg={11}>
              <div className="iw-card" style={{ height: '100%' }}>
                <div className="iw-card-header">
                  <div>
                    <h2 className="iw-card-title">
                      Thống kê theo Mức ưu tiên &amp; Giám sát SLA
                    </h2>
                    <p className="iw-card-subtitle">
                      Phân bổ P1–P4 và phân tách rõ SLA đang mở vs đã hoàn tất
                    </p>
                  </div>
                </div>
                <Descriptions column={1} size="small" bordered>
                  {(['P1', 'P2', 'P3', 'P4'] as TicketPriority[]).map(
                    (prio) => (
                      <Descriptions.Item
                        key={prio}
                        label={<TicketPriorityTag priority={prio} />}
                      >
                        <Button
                          type="link"
                          size="small"
                          style={{ padding: 0, fontWeight: 700 }}
                          onClick={() => applyQuickFilter({ priority: prio })}
                        >
                          {dashboard.byPriority[prio]} Ticket
                        </Button>
                      </Descriptions.Item>
                    ),
                  )}
                  <Descriptions.Item label="SLA đang theo dõi (Ticket mở)">
                    <Space wrap size={[6, 6]}>
                      <Tag
                        color="processing"
                        style={{ cursor: 'pointer' }}
                        onClick={() =>
                          applyQuickFilter({ slaStatus: 'ON_TRACK' })
                        }
                      >
                        Đúng hạn: <strong>{dashboard.sla.onTrack}</strong>
                      </Tag>
                      <Tag
                        color="warning"
                        style={{ cursor: 'pointer' }}
                        onClick={() =>
                          applyQuickFilter({ slaStatus: 'AT_RISK' })
                        }
                      >
                        Sắp quá hạn: <strong>{dashboard.sla.atRisk}</strong>
                      </Tag>
                      <Tag
                        color="error"
                        style={{ cursor: 'pointer' }}
                        onClick={() =>
                          applyQuickFilter({ slaStatus: 'BREACHED' })
                        }
                      >
                        Vi phạm SLA: <strong>{dashboard.sla.breached}</strong>
                      </Tag>
                    </Space>
                  </Descriptions.Item>
                  <Descriptions.Item label="SLA hoàn tất & ngoại lệ">
                    <Space wrap size={[6, 6]}>
                      <Tag
                        color="success"
                        style={{ cursor: 'pointer' }}
                        onClick={() => applyQuickFilter({ slaStatus: 'MET' })}
                      >
                        Đạt SLA: <strong>{dashboard.sla.met}</strong>
                      </Tag>
                      {dashboard.sla.completedBreached > 0 && (
                        <Tag
                          color="volcano"
                          style={{ cursor: 'pointer' }}
                          onClick={() =>
                            applyQuickFilter({
                              slaStatus: 'COMPLETED_BREACHED',
                            })
                          }
                        >
                          Đã xong · Quá hạn lịch sử:{' '}
                          <strong>{dashboard.sla.completedBreached}</strong>
                        </Tag>
                      )}
                      {dashboard.sla.excluded > 0 && (
                        <Tag
                          style={{ cursor: 'pointer' }}
                          onClick={() =>
                            applyQuickFilter({ slaStatus: 'EXCLUDED' })
                          }
                        >
                          Không tính SLA: <strong>{dashboard.sla.excluded}</strong>
                        </Tag>
                      )}
                      {dashboard.sla.unknown > 0 && (
                        <Tag
                          style={{ cursor: 'pointer' }}
                          onClick={() =>
                            applyQuickFilter({ slaStatus: 'UNKNOWN' })
                          }
                        >
                          Chưa có SLA: <strong>{dashboard.sla.unknown}</strong>
                        </Tag>
                      )}
                    </Space>
                  </Descriptions.Item>
                </Descriptions>
              </div>
            </Col>
          </Row>

          {/* Khối lượng công việc theo Kỹ thuật viên */}
          <div className="iw-card">
            <div className="iw-card-header">
              <div>
                <h2 className="iw-card-title">
                  Khối lượng công việc theo Kỹ thuật viên (Technician Workload)
                </h2>
                <p className="iw-card-subtitle">
                  Tự động đồng bộ khi Supervisor phân công hoặc điều chuyển Ticket
                </p>
              </div>
            </div>
            <DataTable<SupervisorTechnicianSummary>
              rowKey="id"
              columns={workloadColumns}
              dataSource={dashboard.workloadByTechnician}
              pagination={false}
              scroll={{ x: 780 }}
              locale={{
                emptyText: (
                  <Empty description="Chưa có Kỹ thuật viên nào đang hoạt động" />
                ),
              }}
            />
          </div>
        </>
      ) : null}

      {/* Danh sách toàn bộ Ticket với bộ lọc Server-side đầy đủ */}
      <div className="iw-card">
        <div className="iw-card-header">
          <div>
            <h2 className="iw-card-title">
              Danh sách Ticket giám sát &amp; điều phối ({totalTicketsCount})
            </h2>
            <p className="iw-card-subtitle">
              Lọc theo trạng thái, mức ưu tiên, người phụ trách và tình trạng SLA
              trực tiếp từ dữ liệu thật
            </p>
          </div>
          <Space wrap>
            {hasActiveFilters && (
              <Button onClick={resetFilters}>Đặt lại bộ lọc</Button>
            )}
            <Button onClick={refreshAll} loading={ticketsLoading || dashboardLoading}>Làm mới</Button>
          </Space>
        </div>

        <Row gutter={[12, 12]} className="sd-table-filters" style={{ marginBottom: 14 }}>
          <Col xs={24} lg={6}>
            <Input.Search
              allowClear
              aria-label="Tìm Ticket giám sát"
              placeholder="Tìm mã Ticket, tiêu đề, người gửi, KTV..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
            />
          </Col>
          <Col xs={24} sm={12} lg={4}>
            <Select
              aria-label="Lọc trạng thái Ticket"
              style={{ width: '100%' }}
              value={statusFilter}
              options={SUPERVISOR_STATUS_OPTIONS}
              onChange={(val) => {
                setStatusFilter(val);
                if (val !== 'ALL') setStatusGroupFilter(null);
                setPage(1);
              }}
            />
          </Col>
          <Col xs={24} sm={12} lg={4}>
            <Select
              aria-label="Lọc mức ưu tiên Ticket"
              style={{ width: '100%' }}
              value={priorityFilter}
              options={SUPERVISOR_PRIORITY_OPTIONS}
              onChange={(val) => {
                setPriorityFilter(val);
                setPage(1);
              }}
            />
          </Col>
          <Col xs={24} sm={12} lg={5}>
            <Select
              aria-label="Lọc người phụ trách Ticket"
              style={{ width: '100%' }}
              value={assigneeFilter}
              options={assigneeOptions}
              onChange={(val) => {
                setAssigneeFilter(val);
                setPage(1);
              }}
            />
          </Col>
          <Col xs={24} sm={12} lg={5}>
            <Select
              aria-label="Lọc tình trạng SLA"
              style={{ width: '100%' }}
              value={slaFilter}
              options={SUPERVISOR_SLA_FILTER_OPTIONS}
              onChange={(val) => {
                setSlaFilter(val);
                setPage(1);
              }}
            />
          </Col>
        </Row>

        {statusGroupFilter && statusFilter === 'ALL' && (
          <div style={{ marginBottom: 12 }}>
            <Tag
              color="blue"
              closable
              onClose={() => {
                setStatusGroupFilter(null);
                setPage(1);
              }}
            >
              Nhóm trạng thái: {STATUS_GROUP_LABELS[statusGroupFilter]}
            </Tag>
          </div>
        )}

        {ticketsError && (
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: 16 }}
            message="Không tải được danh sách Ticket"
            description={ticketsError}
            action={
              <Button size="small" onClick={() => setReloadTick((value) => value + 1)}>
                Thử lại
              </Button>
            }
          />
        )}

        {!ticketsError && <DataTable<TicketRecord>
          rowKey="id"
          loading={ticketsLoading}
          columns={ticketColumns}
          dataSource={tickets}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total: totalTicketsCount,
            showSizeChanger: false,
            showTotal: (total, range) =>
              `Hiển thị ${range[0]}–${range[1]} / ${total} Ticket`,
            onChange: (nextPage) => setPage(nextPage),
          }}
          scroll={{ x: 950 }}
          locale={{
            emptyText: ticketsLoading ? (
              <Typography.Text type="secondary">
                Đang tải danh sách Ticket...
              </Typography.Text>
            ) : hasActiveFilters ? (
              <Empty description="Không có Ticket nào khớp bộ lọc hiện tại">
                <Button size="small" onClick={resetFilters}>
                  Xóa bộ lọc
                </Button>
              </Empty>
            ) : (
              <Empty description="Hệ thống chưa có Ticket nào." />
            ),
          }}
        />}
      </div>

      <SupervisorWorkbenchDrawer
        ticketId={selectedTicketId}
        technicians={dashboard?.workloadByTechnician ?? []}
        onClose={handleCloseDrawer}
        onUpdated={refreshAll}
      />
    </div>
  );
};

export default SupervisorDashboardPage;
