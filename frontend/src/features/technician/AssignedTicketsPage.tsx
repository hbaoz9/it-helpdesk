import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Input, Select, Spin, Tag } from 'antd';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { getCategories, getTickets } from '../../shared/api/tickets';
import type { Category, SlaHealthStatus, TicketRecord } from '../../shared/api/types';
import type { TicketPriority, TicketStatus } from '../../shared/types/ticket';
import { INTERNAL_PATHS } from '../../layouts/internalPaths';
import './TechnicianWorkspace.css';

const PAGE_SIZE = 25;

const statuses: { value: 'ALL' | TicketStatus; label: string }[] = [
  { value: 'ALL', label: 'Tất cả trạng thái' },
  { value: 'ASSIGNED', label: 'Chờ tiếp nhận' },
  { value: 'IN_PROGRESS', label: 'Đang xử lý' },
  { value: 'WAITING_REQUESTER', label: 'Chờ người gửi' },
  { value: 'RESOLVED', label: 'Đã giải quyết' },
  { value: 'CLOSED', label: 'Đã đóng' },
];

const priorities: { value: 'ALL' | TicketPriority; label: string }[] = [
  { value: 'ALL', label: 'Tất cả mức ưu tiên' },
  { value: 'P1', label: 'P1 · Khẩn cấp' },
  { value: 'P2', label: 'P2 · Cao' },
  { value: 'P3', label: 'P3 · Trung bình' },
  { value: 'P4', label: 'P4 · Thấp' },
];

type SlaFilterValue = 'ALL' | 'ATTENTION' | SlaHealthStatus | 'UNKNOWN';

const slaFilters: { value: SlaFilterValue; label: string }[] = [
  { value: 'ALL', label: 'Tất cả tình trạng SLA' },
  { value: 'ATTENTION', label: 'Cần chú ý (gần hoặc đã quá hạn)' },
  { value: 'AT_RISK', label: 'Gần quá hạn' },
  { value: 'BREACHED', label: 'Đã quá hạn' },
  { value: 'ON_TRACK', label: 'Còn thời gian' },
  { value: 'MET', label: 'Đạt hạn' },
  { value: 'EXCLUDED', label: 'Không tính SLA' },
  { value: 'UNKNOWN', label: 'Chưa có dữ liệu SLA' },
];

const slaMeta: Record<SlaHealthStatus, { label: string; color: string }> = {
  MET: { label: 'Đạt hạn', color: 'success' },
  ON_TRACK: { label: 'Còn thời gian', color: 'processing' },
  AT_RISK: { label: 'Sắp quá hạn', color: 'warning' },
  BREACHED: { label: 'Đã quá hạn', color: 'error' },
  EXCLUDED: { label: 'Không tính SLA', color: 'default' },
};

function statusLabel(status: TicketStatus) {
  return statuses.find((item) => item.value === status)?.label ?? status;
}

function statusClass(status: TicketStatus) {
  if (status === 'IN_PROGRESS') return 'tech-badge tech-badge-progress';
  if (status === 'WAITING_REQUESTER') return 'tech-badge tech-badge-waiting';
  if (status === 'RESOLVED') return 'tech-badge tech-badge-resolved';
  if (status === 'CLOSED') return 'tech-badge tech-badge-neutral';
  return 'tech-badge tech-badge-assigned';
}

function formatDate(value: string) {
  return new Date(value).toLocaleString('vi-VN');
}

function nextSlaDeadline(ticket: TicketRecord) {
  if (!ticket.sla) return null;
  if (!ticket.sla.firstResponseAt) return ticket.sla.responseDueAt;
  if (ticket.status !== 'RESOLVED' && ticket.status !== 'CLOSED') {
    return ticket.sla.resolutionDueAt;
  }
  return null;
}

function renderSla(ticket: TicketRecord) {
  if (!ticket.sla) return <Tag>Chưa có dữ liệu SLA</Tag>;
  const deadline = nextSlaDeadline(ticket);
  return (
    <div className="tech-sla-cell">
      <Tag color={slaMeta[ticket.sla.overallStatus].color}>
        {slaMeta[ticket.sla.overallStatus].label}
      </Tag>
      {deadline && <span>Hạn tiếp theo: {formatDate(deadline)}</span>}
    </div>
  );
}

export default function AssignedTicketsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [categoryRetry, setCategoryRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const requestId = useRef(0);

  const initialStatus = searchParams.get('status');
  const [status, setStatus] = useState<'ALL' | TicketStatus>(
    statuses.some((item) => item.value === initialStatus)
      ? (initialStatus as TicketStatus)
      : 'ALL',
  );
  const initialPriority = searchParams.get('priority');
  const [priority, setPriority] = useState<'ALL' | TicketPriority>(
    priorities.some((item) => item.value === initialPriority)
      ? (initialPriority as TicketPriority)
      : 'ALL',
  );
  const initialSlaStatus = searchParams.get('slaStatus');
  const [slaStatus, setSlaStatus] = useState<SlaFilterValue>(
    slaFilters.some((item) => item.value === initialSlaStatus)
      ? (initialSlaStatus as SlaFilterValue)
      : 'ALL',
  );
  const [categoryId, setCategoryId] = useState('ALL');
  const [search, setSearch] = useState('');

  useEffect(() => {
    let active = true;
    getCategories()
      .then((result) => {
        if (active) setCategories(result);
      })
      .catch((cause: unknown) => {
        if (active) {
          setCategoryError(cause instanceof Error ? cause.message : 'Không tải được danh mục');
        }
      });
    return () => {
      active = false;
    };
  }, [categoryRetry]);

  useEffect(() => {
    let active = true;
    requestId.current++;
    const timer = setTimeout(() => {
      setLoading(true);
      setLoadingMore(false);
      setError(null);
      setTickets([]);
      setPage(1);
      setHasMore(false);
      getTickets({
        scope: 'assigned',
        page: 1,
        limit: PAGE_SIZE,
        status: status === 'ALL' ? undefined : status,
        priority: priority === 'ALL' ? undefined : priority,
        slaStatus: slaStatus === 'ALL' ? undefined : slaStatus,
        categoryId: categoryId === 'ALL' ? undefined : categoryId,
        search: search.trim() || undefined,
      })
        .then((result) => {
          if (active) {
            setTickets(result);
            setHasMore(result.length === PAGE_SIZE);
          }
        })
        .catch((cause: unknown) => {
          if (active) setError(cause instanceof Error ? cause.message : 'Không tải được Ticket');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, search.trim() ? 300 : 0);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [status, priority, slaStatus, categoryId, search, retry]);

  const categoryOptions = useMemo(
    () => [
      { value: 'ALL', label: 'Tất cả danh mục' },
      ...categories.map((category) => ({ value: category.id, label: category.name })),
    ],
    [categories],
  );

  async function loadMore() {
    if (loadingMore || !hasMore) return;
    const currentRequest = requestId.current;
    const nextPage = page + 1;
    setLoadingMore(true);
    setError(null);
    try {
      const result = await getTickets({
        scope: 'assigned',
        page: nextPage,
        limit: PAGE_SIZE,
        status: status === 'ALL' ? undefined : status,
        priority: priority === 'ALL' ? undefined : priority,
        slaStatus: slaStatus === 'ALL' ? undefined : slaStatus,
        categoryId: categoryId === 'ALL' ? undefined : categoryId,
        search: search.trim() || undefined,
      });
      if (requestId.current === currentRequest) {
        setTickets((current) => [...current, ...result]);
        setPage(nextPage);
        setHasMore(result.length === PAGE_SIZE);
      }
    } catch (cause) {
      if (requestId.current === currentRequest) {
        setError(cause instanceof Error ? cause.message : 'Không tải thêm được Ticket');
      }
    } finally {
      if (requestId.current === currentRequest) setLoadingMore(false);
    }
  }

  return (
    <main className="tech-page">
      <div className="tech-page-heading">
        <div>
          <span className="tech-eyebrow">KỸ THUẬT VIÊN</span>
          <h1>Công việc được giao</h1>
          <p>Chỉ hiển thị các Ticket thuộc trách nhiệm xử lý của bạn.</p>
        </div>
        <button className="tech-primary-button" type="button" onClick={() => navigate(INTERNAL_PATHS.technician)}>
          Quay về trang chủ
        </button>
      </div>

      <div className="tech-filter-card">
        <div className="tech-filter-row">
          <Input
            aria-label="Tìm Ticket"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Tìm mã, mô tả, tiêu đề, người gửi..."
          />
          <Select aria-label="Lọc theo danh mục" value={categoryId} onChange={setCategoryId} options={categoryOptions} />
          <Select aria-label="Lọc theo mức ưu tiên" value={priority} onChange={setPriority} options={priorities} />
          <Select aria-label="Lọc theo trạng thái" value={status} onChange={setStatus} options={statuses} />
          <Select aria-label="Lọc theo SLA" value={slaStatus} onChange={setSlaStatus} options={slaFilters} />
        </div>
      </div>

      {categoryError && <Alert type="warning" showIcon title="Không tải được danh mục" description={categoryError}
        action={<Button size="small" onClick={() => { setCategoryError(null); setCategoryRetry((value) => value + 1); }}>Thử lại</Button>} />}
      {error && <Alert type="error" showIcon title={tickets.length ? 'Không tải thêm được công việc' : 'Không tải được công việc'} description={error}
        action={!tickets.length && <Button size="small" onClick={() => setRetry((value) => value + 1)}>Thử lại</Button>} />}
      {loading && <div className="tech-card" style={{ padding: 32, textAlign: 'center' }}><Spin aria-label="Đang tải công việc" /></div>}
      {!loading && (!error || tickets.length > 0) && (
        <section className="tech-card">
          <div className="tech-ticket-table-wrap">
            <table className="tech-ticket-table tech-ticket-table--assigned">
              <thead>
                <tr>
                  <th style={{ width: 135 }}>Mã yêu cầu</th>
                  <th>Nội dung</th>
                  <th style={{ width: 68 }}>Ưu tiên</th>
                  <th style={{ width: 112 }}>Trạng thái</th>
                  <th style={{ width: 112 }}>Người gửi</th>
                  <th style={{ width: 155 }}>SLA</th>
                  <th style={{ width: 86 }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {tickets.map((ticket) => (
                  <tr className="tech-ticket-row" key={ticket.id}>
                    <td data-label="Mã yêu cầu"><a className="tech-ticket-code" href={INTERNAL_PATHS.technicianTicketDetail(ticket.id)} onClick={(event) => { event.preventDefault(); navigate(INTERNAL_PATHS.technicianTicketDetail(ticket.id)); }}>{ticket.code}</a></td>
                    <td data-label="Nội dung"><span className="tech-ticket-title">{ticket.title}</span><span className="tech-ticket-subtitle">{ticket.category.name} · {new Date(ticket.createdAt).toLocaleString('vi-VN')}</span></td>
                    <td data-label="Ưu tiên"><span className={`tech-badge tech-badge-${ticket.priority.toLowerCase()}`}>{ticket.priority}</span></td>
                    <td data-label="Trạng thái"><span className={statusClass(ticket.status)}>{statusLabel(ticket.status)}</span></td>
                    <td data-label="Người gửi">{ticket.requester.fullName}</td>
                    <td className="tech-sla-td" data-label="SLA">{renderSla(ticket)}</td>
                    <td data-label="Thao tác"><button className="tech-text-link" type="button" onClick={() => navigate(INTERNAL_PATHS.technicianTicketDetail(ticket.id))}>Chi tiết →</button></td>
                  </tr>
                ))}
                {tickets.length === 0 && (
                  <tr className="tech-ticket-empty-row"><td colSpan={7} style={{ height: 160, textAlign: 'center', color: '#94a3b8' }}>Không có công việc phù hợp với bộ lọc.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          {hasMore && (
            <div className="tech-load-more">
              <Button loading={loadingMore} onClick={() => void loadMore()}>Tải thêm Ticket</Button>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
