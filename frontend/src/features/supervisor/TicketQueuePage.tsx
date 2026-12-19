import { assessmentLevelLabels } from '../../shared/components/tickets/ticketMetadata';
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
  getSupervisorTicketCount,
  type TicketFilters,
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
import { useSupervisorTicketPage } from './useSupervisorTicketPage';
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
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [queueCounts, setQueueCounts] = useState<{ fresh: number; triaged: number } | null>(null);
  const [technicians, setTechnicians] = useState<
    SupervisorTechnicianSummary[]
  >([]);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('ALL_QUEUE');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | TicketPriority>(
    'ALL',
  );
  const [slaFilter, setSlaFilter] = useState<QueueSlaFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);

  const filters = useMemo<TicketFilters>(() => ({
    scope: 'supervisor',
    supervisorView: 'QUEUE',
    status: queueFilter === 'ALL_QUEUE' ? undefined : queueFilter,
    priority: priorityFilter === 'ALL' ? undefined : priorityFilter,
    slaStatus: slaFilter === 'ALL' ? undefined : slaFilter,
    search: searchQuery.trim() || undefined,
  }), [queueFilter, priorityFilter, slaFilter, searchQuery]);
  const { rows: queueTickets, total, loading, error } = useSupervisorTicketPage(filters, page, 8, reload, setPage);
  const loadQueue = useCallback(() => setReload((value) => value + 1), []);

  useEffect(() => {
    let active = true;
    const queueScope = { scope: 'supervisor', supervisorView: 'QUEUE' } as const;
    Promise.all([
      getSupervisorTicketCount({ ...queueScope, status: 'NEW' }),
      getSupervisorTicketCount({ ...queueScope, status: 'TRIAGED' }),
      getSupervisorTechnicians(),
    ]).then(([fresh, triaged, techList]) => {
      if (!active) return;
      setQueueCounts({ fresh, triaged });
      setTechnicians(techList);
      setSummaryError(null);
    }).catch((cause: unknown) => {
      if (!active) return;
      setQueueCounts(null);
      setSummaryError(cause instanceof Error ? cause.message : 'Không tải được thống kê hàng đợi.');
    });
    return () => { active = false; };
  }, [reload]);

  const hasFilters =
    queueFilter !== 'ALL_QUEUE' ||
    priorityFilter !== 'ALL' ||
    slaFilter !== 'ALL' ||
    searchQuery.trim() !== '';

  const resetFilters = () => {
    setPage(1);
    setQueueFilter('ALL_QUEUE');
    setPriorityFilter('ALL');
    setSlaFilter('ALL');
    setSearchQuery('');
  };

  const columns: ColumnsType<TicketRecord> = [
    {
      title: 'Tiêu đề & Danh mục',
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
      title: 'Ảnh hưởng × Khẩn cấp',
      key: 'matrix',
      width: 96,
      render: (_, record) => (
        <span>
          <Tag>{assessmentLevelLabels[record.impact]}</Tag> × <Tag>{assessmentLevelLabels[record.urgency]}</Tag>
        </span>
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
      title: 'Thời điểm tạo',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 128,
      render: (val: string) => formatDateTimeVi(val),
    },
    {
      title: 'Điều phối',
      key: 'action',
      width: 135,
      fixed: 'right',
      render: (_, record) => (
        <Space wrap>
          <Button
            type="primary"
            size="small"
            onClick={() => setSelectedTicketId(record.id)}
          >
            {record.status === 'NEW'
              ? 'Phân loại'
              : 'Phân công'}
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
              chối Ticket không hợp lệ hoặc phân công Kỹ thuật viên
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
            onClick={() => { setQueueFilter('ALL_QUEUE'); setPage(1); }}
          >
            Tất cả hàng đợi ({queueCounts ? queueCounts.fresh + queueCounts.triaged : '—'})
          </Button>
          <Button
            type={queueFilter === 'NEW' ? 'primary' : 'default'}
            onClick={() => { setQueueFilter('NEW'); setPage(1); }}
          >
            Chờ phân loại ({queueCounts?.fresh ?? '—'})
          </Button>
          <Button
            type={queueFilter === 'TRIAGED' ? 'primary' : 'default'}
            onClick={() => { setQueueFilter('TRIAGED'); setPage(1); }}
          >
            Chờ phân công ({queueCounts?.triaged ?? '—'})
          </Button>
        </Space>

        <Row gutter={[12, 12]} className="sd-table-filters" style={{ marginBottom: 16 }}>
          <Col xs={24} md={10}>
            <Input.Search
              allowClear
              aria-label="Tìm trong hàng đợi"
              placeholder="Tìm theo mã Ticket, tiêu đề, danh mục hoặc người gửi..."
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
            />
          </Col>
          <Col xs={24} sm={12} md={7}>
            <Select
              aria-label="Lọc theo mức ưu tiên"
              style={{ width: '100%' }}
              value={priorityFilter}
              options={SUPERVISOR_PRIORITY_OPTIONS}
              onChange={(value) => { setPriorityFilter(value); setPage(1); }}
            />
          </Col>
          <Col xs={24} sm={12} md={7}>
            <Select
              aria-label="Lọc theo SLA"
              style={{ width: '100%' }}
              value={slaFilter}
              options={QUEUE_SLA_OPTIONS}
              onChange={(value) => { setSlaFilter(value); setPage(1); }}
            />
          </Col>
        </Row>

        {summaryError && <Alert showIcon type="warning" message="Không tải được thống kê hoặc danh sách Kỹ thuật viên" description={summaryError} />}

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
          <DataTable<TicketRecord>
            rowKey="id"
            columns={columns}
            dataSource={queueTickets}
            pagination={{
              current: page, pageSize: 8, total, onChange: setPage,
              showTotal: (count) => 'Tổng ' + count + ' Ticket', showSizeChanger: false,
            }}
            scroll={{ x: 960 }}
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
