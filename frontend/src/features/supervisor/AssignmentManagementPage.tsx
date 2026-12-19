import DataTable from '../../shared/components/DataTable';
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
  Tag,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  getSupervisorTechnicians,
  type TicketFilters,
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
  isOpenTicketStatus,
  renderSupervisorSlaCell,
} from './supervisorSla';
import { useSupervisorTicketPage } from './useSupervisorTicketPage';
import '../../styles/InternalWorkspace.css';
import './AssignmentManagementPage.css';

const assignmentTableWidth = 1062;

const AssignmentManagementPage = () => {
  const [unassignedPage, setUnassignedPage] = useState(1);
  const [assignedPage, setAssignedPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [technicians, setTechnicians] = useState<
    SupervisorTechnicianSummary[]
  >([]);
  const [techniciansError, setTechniciansError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | TicketStatus>('ALL');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | TicketPriority>(
    'ALL',
  );
  const [assigneeFilter, setAssigneeFilter] = useState<string>('ALL');
  const [slaFilter, setSlaFilter] = useState<SupervisorSlaFilterOption>('ALL');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);

  const loadAssignments = useCallback(() => setReload((value) => value + 1), []);
  const resetPages = () => { setUnassignedPage(1); setAssignedPage(1); };
  const changeAssignee = (value: string) => { setAssigneeFilter(value); resetPages(); };

  useEffect(() => {
    let active = true;
    getSupervisorTechnicians().then((techList) => {
      if (!active) return;
      setTechnicians(techList);
      setTechniciansError(null);
    }).catch((cause: unknown) => {
      if (!active) return;
      setTechniciansError(cause instanceof Error ? cause.message : 'Không tải được danh sách Kỹ thuật viên.');
    });
    return () => { active = false; };
  }, [reload]);

  const commonFilters = useMemo<TicketFilters>(() => ({
    scope: 'supervisor',
    status: statusFilter === 'ALL' ? undefined : statusFilter,
    priority: priorityFilter === 'ALL' ? undefined : priorityFilter,
    slaStatus: slaFilter === 'ALL' ? undefined : slaFilter,
    search: searchQuery.trim() || undefined,
  }), [statusFilter, priorityFilter, slaFilter, searchQuery]);
  const showUnassigned = assigneeFilter === 'ALL' || assigneeFilter === 'UNASSIGNED';
  const unassignedFilters = useMemo<TicketFilters | null>(() => (
    showUnassigned && (statusFilter === 'ALL' || isOpenTicketStatus(statusFilter))
      ? { ...commonFilters, supervisorView: 'ASSIGNMENT_UNASSIGNED' } : null
  ), [commonFilters, showUnassigned, statusFilter]);
  const assignedFilters = useMemo<TicketFilters | null>(() => (
    assigneeFilter !== 'UNASSIGNED' ? {
      ...commonFilters,
      supervisorView: 'ASSIGNMENT_ASSIGNED',
      assigneeId: assigneeFilter === 'ALL' ? undefined : assigneeFilter,
    } : null
  ), [commonFilters, assigneeFilter]);
  const unassigned = useSupervisorTicketPage(unassignedFilters, unassignedPage, 6, reload, setUnassignedPage);
  const assigned = useSupervisorTicketPage(assignedFilters, assignedPage, 8, reload, setAssignedPage);

  const hasFilters =
    searchQuery.trim() !== '' ||
    statusFilter !== 'ALL' ||
    priorityFilter !== 'ALL' ||
    assigneeFilter !== 'ALL' ||
    slaFilter !== 'ALL';

  const resetFilters = () => {
    resetPages();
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

  const buildColumns = (isAssignedTable: boolean): ColumnsType<TicketRecord> => [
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
      width: 132,
      className: 'iw-assignment-tag-cell',
      render: (priority: TicketRecord['priority']) => (
        <TicketPriorityTag priority={priority} />
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 128,
      className: 'iw-assignment-tag-cell',
      render: (status: TicketRecord['status']) => (
        <TicketStatusTag status={status} />
      ),
    },
    {
      title: 'Tình trạng SLA',
      key: 'sla',
      width: 154,
      render: (_, record) => renderSupervisorSlaCell(record),
    },
    {
      title: 'Kỹ thuật viên hiện tại',
      key: 'assignee',
      width: 146,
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
      width: 156,
      render: (value: string) => <time className="iw-assignment-time" dateTime={value}>{formatDateTimeVi(value)}</time>,
    },
    {
      title: 'Thao tác',
      key: 'action',
      width: 132,
      fixed: 'right',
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
            title={record.status === 'NEW' ? 'Phải phân loại trước khi phân công (BR-01)' : undefined}
            onClick={() => setSelectedTicketId(record.id)}
          >
            {record.status === 'NEW'
              ? 'Phân loại trước'
              : isAssignedTable
                ? canReassign
                  ? 'Phân công lại'
                  : 'Xem chi tiết'
                : 'Phân công'}
          </Button>
        );
      },
    },
  ];

  return (
    <div className="iw-stack">
      {techniciansError && (
        <Alert type="warning" showIcon message="Không tải được danh sách Kỹ thuật viên" description={techniciansError}
          action={<Button size="small" onClick={loadAssignments}>Thử lại</Button>} />
      )}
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
                        changeAssignee(isSelected ? 'ALL' : tech.id)
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          changeAssignee(isSelected ? 'ALL' : tech.id);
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
          ) : !techniciansError ? (
            <Alert
              type="info"
              showIcon
              message="Chưa có tài khoản Kỹ thuật viên nào đang hoạt động."
            />
          ) : null}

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
            <Row gutter={[12, 12]} className="sd-table-filters">
              <Col xs={24} lg={6}>
                <Input.Search
                  allowClear
                  placeholder="Tìm mã Ticket, tiêu đề, danh mục, người gửi, KTV..."
                  value={searchQuery}
                  onChange={(e) => { setSearchQuery(e.target.value); resetPages(); }}
                />
              </Col>
              <Col xs={24} sm={12} lg={4}>
                <Select
                  style={{ width: '100%' }}
                  value={statusFilter}
                  options={SUPERVISOR_STATUS_OPTIONS}
                  onChange={(value) => { setStatusFilter(value); resetPages(); }}
                />
              </Col>
              <Col xs={24} sm={12} lg={4}>
                <Select
                  style={{ width: '100%' }}
                  value={priorityFilter}
                  options={SUPERVISOR_PRIORITY_OPTIONS}
                  onChange={(value) => { setPriorityFilter(value); resetPages(); }}
                />
              </Col>
              <Col xs={24} sm={12} lg={5}>
                <Select
                  style={{ width: '100%' }}
                  value={assigneeFilter}
                  options={assigneeOptions}
                  onChange={changeAssignee}
                />
              </Col>
              <Col xs={24} sm={12} lg={5}>
                <Select
                  style={{ width: '100%' }}
                  value={slaFilter}
                  options={SUPERVISOR_SLA_FILTER_OPTIONS}
                  onChange={(value) => { setSlaFilter(value); resetPages(); }}
                />
              </Col>
            </Row>
          </div>

          {showUnassigned ? (
            <div className="iw-card">
              <div className="iw-card-header">
                <div>
                  <h2 className="iw-card-title">
                    Ticket chưa phân công ({unassigned.loading || unassigned.error ? '—' : unassigned.total})
                  </h2>
                  <p className="iw-card-subtitle">
                    Các yêu cầu đang mở chờ người phụ trách (Ticket NEW cần được
                    Triage sang TRIAGED trước khi Assign theo BR-01).
                  </p>
                </div>
              </div>

              {unassigned.error ? (
                <Alert type="error" showIcon message="Không tải được dữ liệu Ticket" description={unassigned.error}
                  action={<Button size="small" onClick={loadAssignments}>Thử lại</Button>} />
              ) : unassigned.loading ? (
                <Spin aria-label="Đang tải dữ liệu Ticket" />
              ) : (
                <DataTable<TicketRecord>
                  className="iw-assignment-table"
                  rowKey="id"
                  columns={buildColumns(false)}
                  dataSource={unassigned.rows}
                  pagination={{ current: unassignedPage, pageSize: 6, total: unassigned.total, onChange: setUnassignedPage, showSizeChanger: false }}
                  scroll={{ x: assignmentTableWidth }}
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
              )}
            </div>
          ) : null}

          {assigneeFilter !== 'UNASSIGNED' ? (
            <div className="iw-card">
              <div className="iw-card-header">
                <div>
                  <h2 className="iw-card-title">
                    Ticket đã phân công &amp; Điều chuyển (
                    {assigned.loading || assigned.error ? '—' : assigned.total})
                  </h2>
                  <p className="iw-card-subtitle">
                    Theo dõi Ticket đã giao cho Technician; chọn Phân công lại
                    (Reassign) để đổi người xử lý, gửi thông báo và lưu Audit Log.
                  </p>
                </div>
              </div>

              {assigned.error ? (
                <Alert type="error" showIcon message="Không tải được dữ liệu Ticket" description={assigned.error}
                  action={<Button size="small" onClick={loadAssignments}>Thử lại</Button>} />
              ) : assigned.loading ? (
                <Spin aria-label="Đang tải dữ liệu Ticket" />
              ) : (
                <DataTable<TicketRecord>
                  className="iw-assignment-table"
                  rowKey="id"
                  columns={buildColumns(true)}
                  dataSource={assigned.rows}
                  pagination={{ current: assignedPage, pageSize: 8, total: assigned.total, onChange: setAssignedPage, showSizeChanger: false }}
                  scroll={{ x: assignmentTableWidth }}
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
              )}
            </div>
          ) : null}
      </>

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
