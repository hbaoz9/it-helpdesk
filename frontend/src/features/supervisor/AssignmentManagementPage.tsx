import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Col,
  Empty,
  Input,
  Row,
  Select,
  Space,
  Spin,
  Table,
  Tag,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  getSupervisorTechnicians,
  getTickets,
} from '../../shared/api/tickets';
import type {
  SupervisorTechnicianSummary,
  TicketPriority,
  TicketRecord,
  TicketStatus,
} from '../../shared/api/types';
import TicketPriorityTag from '../../shared/components/tickets/TicketPriorityTag';
import TicketStatusTag from '../../shared/components/tickets/TicketStatusTag';
import SupervisorWorkbenchDrawer from './SupervisorWorkbenchDrawer';
import {
  SUPERVISOR_PRIORITY_OPTIONS,
  SUPERVISOR_SLA_FILTER_OPTIONS,
  SUPERVISOR_STATUS_OPTIONS,
  type SupervisorSlaFilterOption,
  formatDateTimeVi,
  isCompletedTicketStatus,
  isOpenTicketStatus,
  renderSupervisorSlaCell,
} from './supervisorSla';
import '../../styles/InternalWorkspace.css';

function matchesSlaFilter(
  ticket: TicketRecord,
  filter: SupervisorSlaFilterOption,
): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'UNKNOWN') return !ticket.sla;
  if (!ticket.sla) return false;
  const isOpen = isOpenTicketStatus(ticket.status);
  const isCompleted = isCompletedTicketStatus(ticket.status);
  switch (filter) {
    case 'ATTENTION':
      return (
        isOpen &&
        (ticket.sla.overallStatus === 'AT_RISK' ||
          ticket.sla.overallStatus === 'BREACHED')
      );
    case 'BREACHED':
      return isOpen && ticket.sla.overallStatus === 'BREACHED';
    case 'AT_RISK':
      return isOpen && ticket.sla.overallStatus === 'AT_RISK';
    case 'ON_TRACK':
      return isOpen && ticket.sla.overallStatus === 'ON_TRACK';
    case 'MET':
      return isCompleted && ticket.sla.overallStatus === 'MET';
    case 'COMPLETED_BREACHED':
      return isCompleted && ticket.sla.overallStatus === 'BREACHED';
    case 'EXCLUDED':
      return ticket.sla.overallStatus === 'EXCLUDED';
    default:
      return true;
  }
}

const AssignmentManagementPage = () => {
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [technicians, setTechnicians] = useState<
    SupervisorTechnicianSummary[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | TicketStatus>('ALL');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | TicketPriority>(
    'ALL',
  );
  const [assigneeFilter, setAssigneeFilter] = useState<string>('ALL');
  const [slaFilter, setSlaFilter] = useState<SupervisorSlaFilterOption>('ALL');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);

  const loadAssignments = useCallback(() => {
    setLoading(true);
    Promise.all([
      getTickets({ scope: 'supervisor', limit: 100 }),
      getSupervisorTechnicians(),
    ])
      .then(([ticketList, techList]) => {
        setTickets(ticketList);
        setTechnicians(techList);
        setError(null);
      })
      .catch((cause: unknown) => {
        setError(
          cause instanceof Error
            ? cause.message
            : 'Không tải được dữ liệu phân công',
        );
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      getTickets({ scope: 'supervisor', limit: 100 }),
      getSupervisorTechnicians(),
    ])
      .then(([ticketList, techList]) => {
        if (!active) return;
        setTickets(ticketList);
        setTechnicians(techList);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : 'Không tải được dữ liệu phân công',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const hasFilters =
    searchQuery.trim() !== '' ||
    statusFilter !== 'ALL' ||
    priorityFilter !== 'ALL' ||
    assigneeFilter !== 'ALL' ||
    slaFilter !== 'ALL';

  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('ALL');
    setPriorityFilter('ALL');
    setAssigneeFilter('ALL');
    setSlaFilter('ALL');
  };

  const assigneeOptions = useMemo(
    () => [
      { value: 'ALL', label: 'Tất cả người phụ trách' },
      { value: 'UNASSIGNED', label: 'Chưa phân công (Unassigned)' },
      ...technicians.map((tech) => ({
        value: tech.id,
        label: `${tech.fullName} (Đang giữ: ${tech.activeAssignedCount})`,
      })),
    ],
    [technicians],
  );

  const filteredTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets.filter((ticket) => {
      if (statusFilter !== 'ALL' && ticket.status !== statusFilter) {
        return false;
      }
      if (priorityFilter !== 'ALL' && ticket.priority !== priorityFilter) {
        return false;
      }
      if (assigneeFilter === 'UNASSIGNED' && ticket.assignee !== null) {
        return false;
      }
      if (
        assigneeFilter !== 'ALL' &&
        assigneeFilter !== 'UNASSIGNED' &&
        ticket.assignee?.id !== assigneeFilter
      ) {
        return false;
      }
      if (!matchesSlaFilter(ticket, slaFilter)) {
        return false;
      }
      if (
        q &&
        !ticket.code.toLowerCase().includes(q) &&
        !ticket.title.toLowerCase().includes(q) &&
        !ticket.category.name.toLowerCase().includes(q) &&
        !ticket.requester.fullName.toLowerCase().includes(q) &&
        !(ticket.assignee?.fullName.toLowerCase().includes(q) ?? false)
      ) {
        return false;
      }
      return true;
    });
  }, [
    tickets,
    statusFilter,
    priorityFilter,
    assigneeFilter,
    slaFilter,
    searchQuery,
  ]);

  const unassignedTickets = useMemo(
    () =>
      filteredTickets.filter(
        (ticket) => !ticket.assignee && isOpenTicketStatus(ticket.status),
      ),
    [filteredTickets],
  );
  const assignedTickets = useMemo(
    () => filteredTickets.filter((ticket) => Boolean(ticket.assignee)),
    [filteredTickets],
  );

  const buildColumns = (isAssignedTable: boolean): ColumnsType<TicketRecord> => [
    {
      title: 'Mã Ticket',
      dataIndex: 'code',
      key: 'code',
      width: 150,
      render: (code: string) => <span className="iw-ticket-code">{code}</span>,
    },
    {
      title: 'Tiêu đề sự cố',
      dataIndex: 'title',
      key: 'title',
      render: (title: string, record) => (
        <div>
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
      width: 135,
      render: (priority: TicketRecord['priority']) => (
        <TicketPriorityTag priority={priority} />
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 210,
      render: (status: TicketRecord['status']) => (
        <TicketStatusTag status={status} />
      ),
    },
    {
      title: 'Tình trạng SLA',
      key: 'sla',
      width: 220,
      render: (_, record) => renderSupervisorSlaCell(record),
    },
    {
      title: 'Kỹ thuật viên hiện tại',
      key: 'assignee',
      width: 170,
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
      width: 165,
      render: (val: string) => formatDateTimeVi(val),
    },
    {
      title: 'Thao tác',
      key: 'action',
      width: 190,
      render: (_, record) => {
        const canReassign =
          isAssignedTable &&
          ['TRIAGED', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_REQUESTER'].includes(
            record.status,
          );
        return (
          <Button
            type={isAssignedTable ? 'default' : 'primary'}
            size="small"
            onClick={() => setSelectedTicketId(record.id)}
          >
            {record.status === 'NEW'
              ? 'Phân loại trước (BR-01)'
              : isAssignedTable
                ? canReassign
                  ? 'Phân công lại (Reassign)'
                  : 'Xem chi tiết'
                : 'Phân công Technician'}
          </Button>
        );
      },
    },
  ];

  return (
    <div className="iw-stack">
      {error && (
        <Alert
          type="error"
          showIcon
          message="Không tải được dữ liệu phân công"
          description={error}
          action={
            <Button size="small" onClick={loadAssignments}>
              Thử lại
            </Button>
          }
        />
      )}

      {loading ? (
        <div style={{ textAlign: 'center', padding: 48 }}>
          <Spin size="large" tip="Đang tải dữ liệu phân công..." />
        </div>
      ) : !error ? (
        <>
          {/* Thẻ tải công việc hiện tại của các Technician (nhấp để lọc nhanh theo người phụ trách) */}
          {technicians.length > 0 ? (
            <Row gutter={[16, 16]}>
              {technicians.map((tech) => {
                const isSelected = assigneeFilter === tech.id;
                return (
                  <Col key={tech.id} xs={24} sm={12} lg={8}>
                    <div
                      className={`iw-card iw-stat-clickable ${isSelected ? 'is-active' : ''}`}
                      style={{ padding: 18 }}
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        setAssigneeFilter(isSelected ? 'ALL' : tech.id)
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          setAssigneeFilter(isSelected ? 'ALL' : tech.id);
                        }
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                        }}
                      >
                        <div>
                          <strong>{tech.fullName}</strong>
                          <div className="iw-muted" style={{ fontSize: 12 }}>
                            {tech.email}
                          </div>
                        </div>
                        <Tag
                          color={
                            tech.activeAssignedCount > 3
                              ? 'volcano'
                              : tech.activeAssignedCount > 0
                                ? 'blue'
                                : 'green'
                          }
                        >
                          Đang giữ: {tech.activeAssignedCount} Ticket
                        </Tag>
                      </div>
                      <Space
                        wrap
                        size={8}
                        style={{ marginTop: 10, fontSize: 12 }}
                      >
                        <span>Đã giao: {tech.assignedCount}</span>
                        <span>·</span>
                        <span>Đang xử lý: {tech.inProgressCount}</span>
                        <span>·</span>
                        <span>Chờ phản hồi: {tech.waitingRequesterCount}</span>
                        <span>·</span>
                        <span>
                          Đã xong: {tech.resolvedCount + tech.closedCount}
                        </span>
                      </Space>
                    </div>
                  </Col>
                );
              })}
            </Row>
          ) : (
            <Alert
              type="info"
              showIcon
              message="Chưa có tài khoản Kỹ thuật viên nào đang hoạt động."
            />
          )}

          {/* Bộ lọc phân công */}
          <div className="iw-card" style={{ paddingBottom: 16 }}>
            <div
              className="iw-card-header"
              style={{ marginBottom: 14, paddingBottom: 12 }}
            >
              <div>
                <h2 className="iw-card-title">Bộ lọc điều phối &amp; phân công</h2>
                <p className="iw-card-subtitle">
                  Lọc theo trạng thái, mức ưu tiên, người phụ trách hoặc tình trạng SLA
                </p>
              </div>
              <Space wrap>
                {hasFilters && (
                  <Button onClick={resetFilters}>Đặt lại bộ lọc</Button>
                )}
                <Button onClick={loadAssignments}>Làm mới</Button>
              </Space>
            </div>
            <Row gutter={[12, 12]}>
              <Col xs={24} lg={6}>
                <Input.Search
                  allowClear
                  placeholder="Tìm mã Ticket, tiêu đề, người gửi, KTV..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </Col>
              <Col xs={24} sm={12} lg={4}>
                <Select
                  style={{ width: '100%' }}
                  value={statusFilter}
                  options={SUPERVISOR_STATUS_OPTIONS}
                  onChange={setStatusFilter}
                />
              </Col>
              <Col xs={24} sm={12} lg={4}>
                <Select
                  style={{ width: '100%' }}
                  value={priorityFilter}
                  options={SUPERVISOR_PRIORITY_OPTIONS}
                  onChange={setPriorityFilter}
                />
              </Col>
              <Col xs={24} sm={12} lg={5}>
                <Select
                  style={{ width: '100%' }}
                  value={assigneeFilter}
                  options={assigneeOptions}
                  onChange={setAssigneeFilter}
                />
              </Col>
              <Col xs={24} sm={12} lg={5}>
                <Select
                  style={{ width: '100%' }}
                  value={slaFilter}
                  options={SUPERVISOR_SLA_FILTER_OPTIONS}
                  onChange={setSlaFilter}
                />
              </Col>
            </Row>
          </div>

          {assigneeFilter === 'ALL' || assigneeFilter === 'UNASSIGNED' ? (
            <div className="iw-card">
              <div className="iw-card-header">
                <div>
                  <h2 className="iw-card-title">
                    Ticket chưa phân công ({unassignedTickets.length})
                  </h2>
                  <p className="iw-card-subtitle">
                    Các yêu cầu đang mở chờ người phụ trách (Ticket NEW cần được
                    Triage sang TRIAGED trước khi Assign theo BR-01).
                  </p>
                </div>
              </div>

              <Table<TicketRecord>
                rowKey="id"
                columns={buildColumns(false)}
                dataSource={unassignedTickets}
                pagination={{ pageSize: 6, showSizeChanger: false }}
                scroll={{ x: 1180 }}
                locale={{
                  emptyText: hasFilters ? (
                    <Empty description="Không có Ticket chưa phân công khớp bộ lọc">
                      <Button size="small" onClick={resetFilters}>
                        Xóa bộ lọc
                      </Button>
                    </Empty>
                  ) : (
                    <Empty description="Không có Ticket chưa phân công" />
                  ),
                }}
              />
            </div>
          ) : null}

          {assigneeFilter !== 'UNASSIGNED' ? (
            <div className="iw-card">
              <div className="iw-card-header">
                <div>
                  <h2 className="iw-card-title">
                    Ticket đã phân công &amp; Điều chuyển (
                    {assignedTickets.length})
                  </h2>
                  <p className="iw-card-subtitle">
                    Theo dõi Ticket đã giao cho Technician; chọn Phân công lại
                    (Reassign) để đổi người xử lý, gửi thông báo và lưu Audit Log.
                  </p>
                </div>
              </div>

              <Table<TicketRecord>
                rowKey="id"
                columns={buildColumns(true)}
                dataSource={assignedTickets}
                pagination={{ pageSize: 8, showSizeChanger: false }}
                scroll={{ x: 1180 }}
                locale={{
                  emptyText: hasFilters ? (
                    <Empty description="Không có Ticket đã phân công khớp bộ lọc">
                      <Button size="small" onClick={resetFilters}>
                        Xóa bộ lọc
                      </Button>
                    </Empty>
                  ) : (
                    <Empty description="Không có Ticket đã phân công" />
                  ),
                }}
              />
            </div>
          ) : null}
        </>
      ) : null}

      <SupervisorWorkbenchDrawer
        ticketId={selectedTicketId}
        technicians={technicians}
        onClose={() => setSelectedTicketId(null)}
        onUpdated={loadAssignments}
      />
    </div>
  );
};

export default AssignmentManagementPage;
