import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Col,
  Empty,
  Row,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useNavigate } from 'react-router-dom';
import {
  getSupervisorDashboard,
  getTickets,
} from '../../shared/api/tickets';
import type {
  SupervisorDashboardSummary,
  SupervisorTechnicianSummary,
  TicketRecord,
} from '../../shared/api/types';
import TicketPriorityTag from '../../shared/components/tickets/TicketPriorityTag';
import TicketStatusTag from '../../shared/components/tickets/TicketStatusTag';
import SupervisorWorkbenchDrawer from './SupervisorWorkbenchDrawer';
import { renderSupervisorSlaCell } from './supervisorSla';
import '../../styles/InternalWorkspace.css';

const SupervisorHomePage = () => {
  const navigate = useNavigate();
  const [dashboard, setDashboard] =
    useState<SupervisorDashboardSummary | null>(null);
  const [queueTickets, setQueueTickets] = useState<TicketRecord[]>([]);
  const [attentionTickets, setAttentionTickets] = useState<TicketRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);

  const loadData = useCallback(() => {
    setLoading(true);
    Promise.all([
      getSupervisorDashboard(),
      getTickets({ scope: 'supervisor', statusGroup: 'QUEUE', limit: 100 }),
      getTickets({ scope: 'supervisor', slaStatus: 'ATTENTION', limit: 8 }),
    ])
      .then(([dashResult, queueResult, attentionResult]) => {
        setDashboard(dashResult);
        setQueueTickets(queueResult);
        setAttentionTickets(attentionResult);
        setError(null);
      })
      .catch((cause: unknown) => {
        setError(
          cause instanceof Error
            ? cause.message
            : 'Không tải được dữ liệu điều phối',
        );
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      getSupervisorDashboard(),
      getTickets({ scope: 'supervisor', statusGroup: 'QUEUE', limit: 100 }),
      getTickets({ scope: 'supervisor', slaStatus: 'ATTENTION', limit: 8 }),
    ])
      .then(([dashResult, queueResult, attentionResult]) => {
        if (!active) return;
        setDashboard(dashResult);
        setQueueTickets(queueResult);
        setAttentionTickets(attentionResult);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : 'Không tải được dữ liệu điều phối',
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

  const overviewItems = [
    {
      label: 'Tổng số Ticket',
      value: dashboard?.totalTickets ?? 0,
      meta: `Chờ Triage: ${dashboard?.byStatus.NEW ?? 0} · Chờ Assign: ${dashboard?.byStatus.TRIAGED ?? 0}`,
      tone: '',
      to: '/supervisor/dashboard',
    },
    {
      label: 'Đang xử lý',
      value: dashboard?.inProgressCount ?? 0,
      meta: `Đã giao: ${dashboard?.byStatus.ASSIGNED ?? 0} · Xử lý: ${dashboard?.byStatus.IN_PROGRESS ?? 0} · Chờ KH: ${dashboard?.byStatus.WAITING_REQUESTER ?? 0}`,
      tone: 'is-cyan',
      to: '/supervisor/dashboard?statusGroup=IN_PROGRESS',
    },
    {
      label: 'Đã giải quyết',
      value: dashboard?.resolvedCount ?? 0,
      meta: `RESOLVED: ${dashboard?.byStatus.RESOLVED ?? 0} · CLOSED: ${dashboard?.byStatus.CLOSED ?? 0}`,
      tone: 'is-green',
      to: '/supervisor/dashboard?statusGroup=RESOLVED',
    },
    {
      label: 'Quá hạn SLA (Đang mở)',
      value: dashboard?.sla.breached ?? 0,
      meta:
        (dashboard?.sla.completedBreached ?? 0) > 0
          ? `Không tính ${dashboard?.sla.completedBreached} Ticket đã đóng/giải quyết`
          : 'Chỉ tính Ticket đang mở',
      tone: 'is-red',
      to: '/supervisor/dashboard?slaStatus=BREACHED',
    },
    {
      label: 'Có nguy cơ quá hạn (≥80%)',
      value: dashboard?.sla.atRisk ?? 0,
      meta: `Đúng hạn: ${dashboard?.sla.onTrack ?? 0} · Chưa phân công: ${dashboard?.unassignedCount ?? 0}`,
      tone: 'is-amber',
      to: '/supervisor/dashboard?slaStatus=AT_RISK',
    },
  ];

  const queueColumns: ColumnsType<TicketRecord> = [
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
      title: 'Thao tác điều phối',
      key: 'action',
      width: 185,
      render: (_, record) => (
        <Button
          type="primary"
          size="small"
          onClick={() => setSelectedTicketId(record.id)}
        >
          {record.status === 'NEW'
            ? 'Phân loại (Triage)'
            : 'Phân công Technician'}
        </Button>
      ),
    },
  ];

  const attentionColumns: ColumnsType<TicketRecord> = [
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
            {record.category.name} · Phụ trách:{' '}
            {record.assignee?.fullName ?? 'Chưa phân công'}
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
      width: 225,
      render: (_, record) => renderSupervisorSlaCell(record),
    },
    {
      title: 'Thao tác',
      key: 'action',
      width: 145,
      render: (_, record) => (
        <Button
          size="small"
          onClick={() => setSelectedTicketId(record.id)}
        >
          Điều phối ngay
        </Button>
      ),
    },
  ];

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
      title: 'Đang phụ trách',
      dataIndex: 'activeAssignedCount',
      key: 'activeAssignedCount',
      render: (count: number) => (
        <Tag color={count > 3 ? 'volcano' : count > 0 ? 'blue' : 'default'}>
          {count} Ticket
        </Tag>
      ),
    },
    {
      title: 'Đã giao (ASSIGNED)',
      dataIndex: 'assignedCount',
      key: 'assignedCount',
    },
    {
      title: 'Đang xử lý (IN_PROGRESS)',
      dataIndex: 'inProgressCount',
      key: 'inProgressCount',
    },
    {
      title: 'Chờ phản hồi',
      dataIndex: 'waitingRequesterCount',
      key: 'waitingRequesterCount',
    },
    {
      title: 'Đã giải quyết / Đóng',
      key: 'completed',
      render: (_, tech) => `${tech.resolvedCount + tech.closedCount} Ticket`,
    },
  ];

  return (
    <div className="iw-stack">
      {error && (
        <Alert
          type="error"
          showIcon
          message="Không tải được dữ liệu điều phối"
          description={error}
          action={
            <Button size="small" onClick={loadData}>
              Thử lại
            </Button>
          }
        />
      )}

      {loading ? (
        <div style={{ textAlign: 'center', padding: 48 }}>
          <Spin size="large" tip="Đang tải không gian điều phối..." />
        </div>
      ) : !error && dashboard ? (
        <>
          <Row gutter={[16, 16]}>
            {overviewItems.map((item) => (
              <Col key={item.label} xs={24} sm={12} xl={item.label === 'Tổng số Ticket' ? 4 : 5}>
                <div
                  className="iw-card iw-stat iw-stat-clickable"
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate(item.to)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') navigate(item.to);
                  }}
                >
                  <div className="iw-stat-label">{item.label}</div>
                  <div className={`iw-stat-value ${item.tone}`}>
                    {item.value}
                  </div>
                  <div className="iw-stat-meta">{item.meta}</div>
                </div>
              </Col>
            ))}
          </Row>

          {/* Giám sát SLA toàn hệ thống */}
          <div className="iw-card">
            <div className="iw-card-header">
              <div>
                <h2 className="iw-card-title">Giám sát SLA toàn hệ thống</h2>
                <p className="iw-card-subtitle">
                  Theo dõi Ticket đúng hạn, sắp quá hạn (≥80%) và vi phạm SLA;
                  tách riêng Ticket đã giải quyết / đã đóng để tránh đếm nhầm
                </p>
              </div>
              <Space wrap>
                <Button onClick={() => navigate('/supervisor/queue')}>
                  Mở Hàng đợi Triage
                </Button>
                <Button onClick={() => navigate('/supervisor/assignments')}>
                  Quản lý Phân công
                </Button>
                <Button
                  type="primary"
                  onClick={() => navigate('/supervisor/dashboard')}
                >
                  Xem Dashboard chi tiết
                </Button>
              </Space>
            </div>

            <Space wrap size={[10, 10]}>
              <Tag
                color="processing"
                style={{ fontSize: 13, padding: '6px 12px', cursor: 'pointer' }}
                onClick={() =>
                  navigate('/supervisor/dashboard?slaStatus=ON_TRACK')
                }
              >
                Đúng hạn SLA: <strong>{dashboard.sla.onTrack}</strong>
              </Tag>
              <Tag
                color="warning"
                style={{ fontSize: 13, padding: '6px 12px', cursor: 'pointer' }}
                onClick={() =>
                  navigate('/supervisor/dashboard?slaStatus=AT_RISK')
                }
              >
                Sắp quá hạn (≥80%): <strong>{dashboard.sla.atRisk}</strong>
              </Tag>
              <Tag
                color="error"
                style={{ fontSize: 13, padding: '6px 12px', cursor: 'pointer' }}
                onClick={() =>
                  navigate('/supervisor/dashboard?slaStatus=BREACHED')
                }
              >
                Vi phạm SLA (Đang mở): <strong>{dashboard.sla.breached}</strong>
              </Tag>
              <Tag
                color="success"
                style={{ fontSize: 13, padding: '6px 12px', cursor: 'pointer' }}
                onClick={() => navigate('/supervisor/dashboard?slaStatus=MET')}
              >
                Đã đạt SLA: <strong>{dashboard.sla.met}</strong>
              </Tag>
              {dashboard.sla.completedBreached > 0 && (
                <Tag
                  color="volcano"
                  style={{ fontSize: 13, padding: '6px 12px', cursor: 'pointer' }}
                  onClick={() =>
                    navigate(
                      '/supervisor/dashboard?slaStatus=COMPLETED_BREACHED',
                    )
                  }
                >
                  Đã xong · Quá hạn lịch sử:{' '}
                  <strong>{dashboard.sla.completedBreached}</strong>
                </Tag>
              )}
              {dashboard.sla.excluded > 0 && (
                <Tag
                  style={{ fontSize: 13, padding: '6px 12px', cursor: 'pointer' }}
                  onClick={() =>
                    navigate('/supervisor/dashboard?slaStatus=EXCLUDED')
                  }
                >
                  Không tính SLA (từ chối):{' '}
                  <strong>{dashboard.sla.excluded}</strong>
                </Tag>
              )}
              {dashboard.sla.unknown > 0 && (
                <Tag
                  style={{ fontSize: 13, padding: '6px 12px', cursor: 'pointer' }}
                  onClick={() =>
                    navigate('/supervisor/dashboard?slaStatus=UNKNOWN')
                  }
                >
                  Chưa có dữ liệu SLA: <strong>{dashboard.sla.unknown}</strong>
                </Tag>
              )}
            </Space>

            {dashboard.sla.activeUnknown > 0 && (
              <div style={{ marginTop: 12 }}>
                <Typography.Text type="warning" style={{ fontSize: 13 }}>
                  Lưu ý: Có {dashboard.sla.activeUnknown} Ticket đang mở chưa có
                  SLA snapshot hợp lệ.
                </Typography.Text>
              </div>
            )}
          </div>

          {/* Danh sách Ticket cần chú ý SLA */}
          <div className="iw-card">
            <div className="iw-card-header">
              <div>
                <h2 className="iw-card-title">
                  Cảnh báo SLA cần xử lý ({dashboard.sla.breached + dashboard.sla.atRisk} Ticket)
                </h2>
                <p className="iw-card-subtitle">
                  Ưu tiên hiển thị các Ticket đang mở đã quá hạn lâu nhất hoặc sắp chạm ngưỡng hạn
                </p>
              </div>
              <Space wrap>
                <Button
                  onClick={() =>
                    navigate('/supervisor/dashboard?slaStatus=ATTENTION')
                  }
                >
                  Xem toàn bộ cảnh báo SLA
                </Button>
                <Button onClick={loadData}>Làm mới</Button>
              </Space>
            </div>

            <Table<TicketRecord>
              rowKey="id"
              columns={attentionColumns}
              dataSource={attentionTickets}
              pagination={false}
              scroll={{ x: 980 }}
              locale={{
                emptyText: (
                  <Empty description="Không có Ticket đang mở nào bị quá hạn hoặc sắp quá hạn SLA" />
                ),
              }}
            />
          </div>

          {/* Hàng đợi cần điều phối ngay */}
          <div className="iw-card">
            <div className="iw-card-header">
              <div>
                <h2 className="iw-card-title">
                  Hàng đợi cần điều phối ({dashboard.triageQueueCount} Ticket)
                </h2>
                <p className="iw-card-subtitle">
                  Phân loại Ticket mới (NEW → TRIAGED) và phân công Kỹ thuật
                  viên (TRIAGED → ASSIGNED)
                </p>
              </div>
              <Button onClick={() => navigate('/supervisor/queue')}>
                Mở toàn bộ Hàng đợi
              </Button>
            </div>

            <Table<TicketRecord>
              rowKey="id"
              columns={queueColumns}
              dataSource={queueTickets}
              pagination={{ pageSize: 5, showSizeChanger: false }}
              scroll={{ x: 1020 }}
              locale={{
                emptyText: (
                  <Empty description="Không có Ticket nào đang chờ phân loại hoặc phân công" />
                ),
              }}
            />
          </div>

          {/* Khối lượng công việc theo Technician */}
          <div className="iw-card">
            <div className="iw-card-header">
              <div>
                <h2 className="iw-card-title">
                  Khối lượng công việc theo Kỹ thuật viên
                </h2>
                <p className="iw-card-subtitle">
                  Số lượng Ticket thực tế đang giao cho từng Technician
                </p>
              </div>
            </div>

            <Table<SupervisorTechnicianSummary>
              rowKey="id"
              columns={workloadColumns}
              dataSource={dashboard.workloadByTechnician}
              pagination={false}
              scroll={{ x: 760 }}
              locale={{
                emptyText: (
                  <Empty description="Chưa có tài khoản Kỹ thuật viên đang hoạt động" />
                ),
              }}
            />
          </div>
        </>
      ) : null}

      <SupervisorWorkbenchDrawer
        ticketId={selectedTicketId}
        technicians={dashboard?.workloadByTechnician ?? []}
        onClose={() => setSelectedTicketId(null)}
        onUpdated={loadData}
      />
    </div>
  );
};

export default SupervisorHomePage;
