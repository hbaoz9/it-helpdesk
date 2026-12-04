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
} from '../../shared/api/types';
import TicketPriorityTag from '../../shared/components/tickets/TicketPriorityTag';
import TicketStatusTag from '../../shared/components/tickets/TicketStatusTag';
import SupervisorWorkbenchDrawer from './SupervisorWorkbenchDrawer';
import {
  SUPERVISOR_PRIORITY_OPTIONS,
  formatDateTimeVi,
  renderSupervisorSlaCell,
} from './supervisorSla';
import '../../styles/InternalWorkspace.css';

type QueueFilter = 'ALL_QUEUE' | 'NEW' | 'TRIAGED';
type QueueSlaFilter = 'ALL' | 'ATTENTION' | 'BREACHED' | 'AT_RISK' | 'ON_TRACK' | 'UNKNOWN';

const QUEUE_SLA_OPTIONS: { value: QueueSlaFilter; label: string }[] = [
  { value: 'ALL', label: 'Tất cả tình trạng SLA' },
  { value: 'ATTENTION', label: 'Cần chú ý (Sắp quá hạn & Quá hạn)' },
  { value: 'BREACHED', label: 'Quá hạn SLA' },
  { value: 'AT_RISK', label: 'Sắp quá hạn (≥80%)' },
  { value: 'ON_TRACK', label: 'Đúng hạn SLA' },
  { value: 'UNKNOWN', label: 'Chưa có dữ liệu SLA' },
];

const TicketQueuePage = () => {
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [technicians, setTechnicians] = useState<
    SupervisorTechnicianSummary[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('ALL_QUEUE');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | TicketPriority>(
    'ALL',
  );
  const [slaFilter, setSlaFilter] = useState<QueueSlaFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);

  const loadQueue = useCallback(() => {
    setLoading(true);
    Promise.all([
      getTickets({ scope: 'supervisor', statusGroup: 'QUEUE', limit: 100 }),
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
            : 'Không tải được hàng đợi Ticket',
        );
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      getTickets({ scope: 'supervisor', statusGroup: 'QUEUE', limit: 100 }),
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
              : 'Không tải được hàng đợi Ticket',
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
    queueFilter !== 'ALL_QUEUE' ||
    priorityFilter !== 'ALL' ||
    slaFilter !== 'ALL' ||
    searchQuery.trim() !== '';

  const resetFilters = () => {
    setQueueFilter('ALL_QUEUE');
    setPriorityFilter('ALL');
    setSlaFilter('ALL');
    setSearchQuery('');
  };

  const queueTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets.filter((ticket) => {
      const inQueue =
        queueFilter === 'ALL_QUEUE'
          ? ticket.status === 'NEW' || ticket.status === 'TRIAGED'
          : ticket.status === queueFilter;
      if (!inQueue) return false;
      if (priorityFilter !== 'ALL' && ticket.priority !== priorityFilter) {
        return false;
      }
      if (slaFilter !== 'ALL') {
        if (slaFilter === 'UNKNOWN') {
          if (ticket.sla) return false;
        } else if (slaFilter === 'ATTENTION') {
          if (
            !ticket.sla ||
            (ticket.sla.overallStatus !== 'AT_RISK' &&
              ticket.sla.overallStatus !== 'BREACHED')
          ) {
            return false;
          }
        } else if (ticket.sla?.overallStatus !== slaFilter) {
          return false;
        }
      }
      if (
        q &&
        !ticket.code.toLowerCase().includes(q) &&
        !ticket.title.toLowerCase().includes(q) &&
        !ticket.category.name.toLowerCase().includes(q) &&
        !ticket.requester.fullName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [tickets, queueFilter, priorityFilter, slaFilter, searchQuery]);

  const newCount = tickets.filter((t) => t.status === 'NEW').length;
  const triagedCount = tickets.filter((t) => t.status === 'TRIAGED').length;

  const columns: ColumnsType<TicketRecord> = [
    {
      title: 'Mã Ticket',
      dataIndex: 'code',
      key: 'code',
      width: 150,
      render: (code: string) => <span className="iw-ticket-code">{code}</span>,
    },
    {
      title: 'Tiêu đề & Danh mục',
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
      title: 'Impact × Urgency',
      key: 'matrix',
      width: 150,
      render: (_, record) => (
        <span>
          <Tag>{record.impact}</Tag> × <Tag>{record.urgency}</Tag>
        </span>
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
      title: 'Thời điểm tạo',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 165,
      render: (val: string) => formatDateTimeVi(val),
    },
    {
      title: 'Điều phối',
      key: 'action',
      width: 210,
      render: (_, record) => (
        <Space>
          <Button
            type="primary"
            size="small"
            onClick={() => setSelectedTicketId(record.id)}
          >
            {record.status === 'NEW'
              ? 'Phân loại (Triage)'
              : 'Phân công (Assign)'}
          </Button>
          <Button
            size="small"
            onClick={() => setSelectedTicketId(record.id)}
          >
            Chi tiết
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <div className="iw-stack">
      <div className="iw-card">
        <div className="iw-card-header">
          <div>
            <h2 className="iw-card-title">
              Hàng đợi Ticket mới &amp; Phân loại (Triage Queue)
            </h2>
            <p className="iw-card-subtitle">
              Tiếp nhận Ticket ở trạng thái NEW để phân loại sang TRIAGED, từ
              chối Ticket không hợp lệ hoặc phân công Kỹ thuật viên (ASSIGNED)
            </p>
          </div>
          <Space wrap>
            {hasFilters && <Button onClick={resetFilters}>Đặt lại bộ lọc</Button>}
            <Button onClick={loadQueue}>Làm mới</Button>
          </Space>
        </div>

        <Space wrap style={{ marginBottom: 16 }}>
          <Button
            type={queueFilter === 'ALL_QUEUE' ? 'primary' : 'default'}
            onClick={() => setQueueFilter('ALL_QUEUE')}
          >
            Tất cả hàng đợi ({newCount + triagedCount})
          </Button>
          <Button
            type={queueFilter === 'NEW' ? 'primary' : 'default'}
            onClick={() => setQueueFilter('NEW')}
          >
            NEW – Chờ phân loại ({newCount})
          </Button>
          <Button
            type={queueFilter === 'TRIAGED' ? 'primary' : 'default'}
            onClick={() => setQueueFilter('TRIAGED')}
          >
            TRIAGED – Chờ phân công ({triagedCount})
          </Button>
        </Space>

        <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
          <Col xs={24} md={10}>
            <Input.Search
              allowClear
              placeholder="Tìm theo mã Ticket, tiêu đề, danh mục hoặc người gửi..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </Col>
          <Col xs={24} sm={12} md={7}>
            <Select
              style={{ width: '100%' }}
              value={priorityFilter}
              options={SUPERVISOR_PRIORITY_OPTIONS}
              onChange={setPriorityFilter}
            />
          </Col>
          <Col xs={24} sm={12} md={7}>
            <Select
              style={{ width: '100%' }}
              value={slaFilter}
              options={QUEUE_SLA_OPTIONS}
              onChange={setSlaFilter}
            />
          </Col>
        </Row>

        {error && (
          <Alert
            type="error"
            showIcon
            message="Không tải được hàng đợi Ticket"
            description={error}
            style={{ marginBottom: 16 }}
            action={
              <Button size="small" onClick={loadQueue}>
                Thử lại
              </Button>
            }
          />
        )}

        {loading ? (
          <div style={{ textAlign: 'center', padding: 36 }}>
            <Spin tip="Đang tải hàng đợi..." />
          </div>
        ) : !error ? (
          <Table<TicketRecord>
            rowKey="id"
            columns={columns}
            dataSource={queueTickets}
            pagination={{ pageSize: 8, showSizeChanger: false }}
            scroll={{ x: 1180 }}
            locale={{
              emptyText: hasFilters ? (
                <Empty description="Không có Ticket nào trong hàng đợi khớp bộ lọc">
                  <Button size="small" onClick={resetFilters}>
                    Xóa bộ lọc
                  </Button>
                </Empty>
              ) : (
                <Empty description="Không có Ticket nào đang chờ phân loại hoặc phân công" />
              ),
            }}
          />
        ) : null}
      </div>

      <SupervisorWorkbenchDrawer
        ticketId={selectedTicketId}
        technicians={technicians}
        onClose={() => setSelectedTicketId(null)}
        onUpdated={loadQueue}
      />
    </div>
  );
};

export default TicketQueuePage;
