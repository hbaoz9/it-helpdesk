import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Empty,
  Input,
  Select,
  Spin,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  AppstoreOutlined,
  ArrowRightOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  DesktopOutlined,
  EyeOutlined,
  FileTextOutlined,
  HddOutlined,
  InfoCircleOutlined,
  LaptopOutlined,
  MobileOutlined,
  PlusOutlined,
  PrinterOutlined,
  RightOutlined,
  SearchOutlined,
  SyncOutlined,
  WifiOutlined,
} from '@ant-design/icons';
import { Link, useNavigate } from 'react-router-dom';
import { getMyAssignedAssets } from '../../shared/api/assets';
import { getRequesterTicketCount, getTickets } from '../../shared/api/tickets';
import type {
  AssetCondition,
  AssetRecord,
  AssetStatus,
  TicketPriority,
  TicketRecord,
  TicketStatus,
} from '../../shared/api/types';
import { useAuth } from '../../shared/auth/useAuth';
import { PRIORITY_METADATA, STATUS_METADATA } from './ticketMetadata';
import welcomeBannerIllustration from '../../assets/welcome-banner-illustration.png';

interface TicketCounts {
  total: number;
  new: number;
  inProgress: number;
  resolved: number;
}

type TicketTabKey = 'ALL' | 'NEW' | 'IN_PROGRESS' | 'RESOLVED';

const TAB_OPTIONS: ReadonlyArray<{ key: TicketTabKey; label: string }> = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'NEW', label: 'Chờ tiếp nhận' },
  { key: 'IN_PROGRESS', label: 'Đang xử lý' },
  { key: 'RESOLVED', label: 'Đã giải quyết' },
];

const PRIORITY_FILTER_OPTIONS = [
  { value: 'ALL', label: 'Mọi ưu tiên' },
  ...Object.entries(PRIORITY_METADATA).map(([value, meta]) => ({
    value,
    label: meta.label,
  })),
];

const ASSET_CONDITION_BADGE: Record<
  AssetCondition,
  { label: string; tone: 'success' | 'info' | 'warning' | 'danger' }
> = {
  NEW: { label: 'Mới', tone: 'info' },
  GOOD: { label: 'Tốt', tone: 'success' },
  FAIR: { label: 'Khá', tone: 'warning' },
  POOR: { label: 'Kém', tone: 'danger' },
  DAMAGED: { label: 'Hư hỏng', tone: 'danger' },
};

const ASSET_STATUS_FALLBACK: Record<AssetStatus, string> = {
  AVAILABLE: 'Khả dụng',
  ASSIGNED: 'Đang dùng',
  UNDER_MAINTENANCE: 'Bảo trì',
  RETIRED: 'Ngừng dùng',
  DISPOSED: 'Thanh lý',
  LOST: 'Báo mất',
};

const quickActions = [
  {
    title: 'Tạo yêu cầu',
    description: 'Gửi yêu cầu hỗ trợ IT mới.',
    path: '/requester/tickets/new',
    icon: <PlusOutlined />,
    className: 'requester-action-create',
  },
  {
    title: 'Yêu cầu của tôi',
    description: 'Theo dõi và quản lý các Ticket.',
    path: '/requester/tickets',
    icon: <FileTextOutlined />,
    className: 'requester-action-tickets',
  },
  {
    title: 'Tài sản của tôi',
    description: 'Xem các thiết bị được cấp phát.',
    path: '/requester/assets',
    icon: <LaptopOutlined />,
    className: 'requester-action-assets',
  },
];

function getDeviceIcon(asset: AssetRecord) {
  const hint = `${asset.category.name} ${asset.name}`.toLocaleLowerCase('vi-VN');
  if (hint.includes('màn hình') || hint.includes('monitor') || hint.includes('desktop') || hint.includes('pc')) {
    return <DesktopOutlined />;
  }
  if (hint.includes('in') || hint.includes('printer') || hint.includes('scan')) {
    return <PrinterOutlined />;
  }
  if (hint.includes('điện thoại') || hint.includes('phone') || hint.includes('tablet')) {
    return <MobileOutlined />;
  }
  if (hint.includes('mạng') || hint.includes('wifi') || hint.includes('router') || hint.includes('switch')) {
    return <WifiOutlined />;
  }
  if (hint.includes('ổ cứng') || hint.includes('storage') || hint.includes('server')) {
    return <HddOutlined />;
  }
  return <LaptopOutlined />;
}

function formatWarrantyMonth(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${month}/${year}`;
}

function normalizeSearch(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase('vi-VN')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

export default function RequesterHomePage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [counts, setCounts] = useState<TicketCounts>({
    total: 0,
    new: 0,
    inProgress: 0,
    resolved: 0,
  });
  const [loading, setLoading] = useState(true);
  const [assetsLoading, setAssetsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [assetsError, setAssetsError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [activeTab, setActiveTab] = useState<TicketTabKey>('ALL');
  const [searchText, setSearchText] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | TicketPriority>('ALL');

  useEffect(() => {
    let active = true;

    Promise.all([
      getTickets({ scope: 'requested', limit: 100 }),
      getRequesterTicketCount({ scope: 'requested' }),
      getRequesterTicketCount({ status: 'NEW' }),
      getRequesterTicketCount({ status: 'IN_PROGRESS' }),
      getRequesterTicketCount({ status: 'RESOLVED' }),
    ])
      .then(([recent, total, newlyCreated, inProgress, resolved]) => {
        if (!active) return;
        setTickets(recent);
        setCounts({ total, new: newlyCreated, inProgress, resolved });
        setError(null);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Không tải được dữ liệu yêu cầu.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    getMyAssignedAssets()
      .then((assigned) => {
        if (!active) return;
        setAssets(assigned);
        setAssetsError(null);
      })
      .catch((cause: unknown) => {
        if (active) {
          setAssetsError(cause instanceof Error ? cause.message : 'Không tải được tài sản được cấp.');
        }
      })
      .finally(() => {
        if (active) setAssetsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [retry, user?.id]);

  const monthlyCount = useMemo(() => {
    if (counts.total > tickets.length) return null;
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    return tickets.filter((ticket) => {
      const created = new Date(ticket.createdAt);
      return created.getMonth() === currentMonth && created.getFullYear() === currentYear;
    }).length;
  }, [counts.total, tickets]);

  const filteredTickets = useMemo(() => {
    const query = normalizeSearch(searchText);
    return tickets
      .filter((ticket) => {
        if (activeTab !== 'ALL' && ticket.status !== activeTab) return false;
        if (priorityFilter !== 'ALL' && ticket.priority !== priorityFilter) return false;
        if (!query) return true;
        const haystack = normalizeSearch(
          `${ticket.code} ${ticket.title} ${ticket.category.name} ${ticket.assignee?.fullName ?? ''}`,
        );
        return haystack.includes(query);
      })
      .slice(0, 6);
  }, [tickets, activeTab, priorityFilter, searchText]);

  const ticketColumns: ColumnsType<TicketRecord> = [
    {
      title: 'MÃ YÊU CẦU',
      dataIndex: 'code',
      width: 132,
      render: (code: string, ticket) => (
        <Link
          to={`/requester/tickets/${encodeURIComponent(ticket.id)}`}
          className="requester-table-code"
          onClick={(event) => event.stopPropagation()}
        >
          {code}
        </Link>
      ),
    },
    {
      title: 'TIÊU ĐỀ SỰ CỐ',
      dataIndex: 'title',
      ellipsis: true,
      render: (title: string) => (
        <Tooltip title={title}>
          <span className="requester-home-ticket-title">{title}</span>
        </Tooltip>
      ),
    },
    {
      title: 'DANH MỤC',
      dataIndex: ['category', 'name'],
      width: 134,
      responsive: ['md'],
      render: (categoryName: string) => (
        <span className="requester-table-category" title={categoryName}>
          {categoryName}
        </span>
      ),
    },
    {
      title: 'ƯU TIÊN',
      dataIndex: 'priority',
      width: 108,
      responsive: ['sm'],
      render: (priority: TicketPriority) => (
        <Tag color={PRIORITY_METADATA[priority].color} className="requester-table-tag">
          {PRIORITY_METADATA[priority].label}
        </Tag>
      ),
    },
    {
      title: 'TRẠNG THÁI',
      dataIndex: 'status',
      width: 114,
      render: (status: TicketStatus) => (
        <Tag color={STATUS_METADATA[status].color} className="requester-table-tag">
          {STATUS_METADATA[status].label}
        </Tag>
      ),
    },
    {
      title: 'NGƯỜI XỬ LÝ',
      dataIndex: 'assignee',
      width: 136,
      responsive: ['lg'],
      render: (_: unknown, ticket) =>
        ticket.assignee ? (
          <span className="requester-assignee-cell">
            <span className="requester-assignee-badge" aria-hidden="true">
              IT
            </span>
            <span className="requester-assignee-name" title={ticket.assignee.fullName}>
              {ticket.assignee.fullName}
            </span>
          </span>
        ) : (
          <span className="requester-assignee-unassigned">Chưa phân công</span>
        ),
    },
    {
      title: '',
      key: 'action',
      width: 40,
      align: 'center',
      render: (_: unknown, ticket) => (
        <Button
          type="text"
          size="small"
          className="requester-table-action-btn"
          icon={<EyeOutlined />}
          aria-label={`Xem chi tiết yêu cầu ${ticket.code}`}
          onClick={(event) => {
            event.stopPropagation();
            navigate(`/requester/tickets/${encodeURIComponent(ticket.id)}`);
          }}
        />
      ),
    },
  ];

  const statCards: Array<{
    key: string;
    title: string;
    value: number;
    path: string;
    icon: React.ReactNode;
    className: string;
    badgeText?: string;
    badgeTone?: 'blue' | 'live';
    supportingText: string;
    supportingTone?: 'positive' | 'neutral';
  }> = [
    {
      key: 'TOTAL',
      title: 'Tổng yêu cầu của tôi',
      value: counts.total,
      path: '/requester/tickets',
      icon: <AppstoreOutlined />,
      className: 'requester-stat-total',
      badgeText: 'Tất cả',
      badgeTone: 'blue',
      supportingText:
        monthlyCount !== null
          ? monthlyCount > 0
            ? `↑ +${monthlyCount} trong tháng này`
            : 'Chưa có yêu cầu mới tháng này'
          : 'Tất cả trạng thái',
      supportingTone: monthlyCount !== null && monthlyCount > 0 ? 'positive' : 'neutral',
    },
    {
      key: 'NEW',
      title: 'Chờ tiếp nhận',
      value: counts.new,
      path: '/requester/tickets?status=NEW',
      icon: <ClockCircleOutlined />,
      className: 'requester-stat-new',
      supportingText: 'Đang chờ điều phối',
      supportingTone: 'neutral',
    },
    {
      key: 'IN_PROGRESS',
      title: 'Đang xử lý',
      value: counts.inProgress,
      path: '/requester/tickets?status=IN_PROGRESS',
      icon: <SyncOutlined />,
      className: 'requester-stat-progress',
      badgeText: counts.inProgress > 0 ? '• Live' : undefined,
      badgeTone: 'live',
      supportingText: 'Kỹ thuật viên đang hỗ trợ',
      supportingTone: 'neutral',
    },
    {
      key: 'RESOLVED',
      title: 'Đã giải quyết',
      value: counts.resolved,
      path: '/requester/tickets?status=RESOLVED',
      icon: <CheckCircleOutlined />,
      className: 'requester-stat-resolved',
      supportingText: 'Đã hoàn tất xử lý',
      supportingTone: 'neutral',
    },
  ];

  const displayedAssets = assets.slice(0, 5);

  return (
    <div className="requester-page requester-dashboard">
      <header className="requester-welcome-banner">
        <div className="requester-welcome-wave" aria-hidden="true" />
        <img
          src={welcomeBannerIllustration}
          alt=""
          aria-hidden="true"
          className="requester-welcome-illustration"
        />
        <div className="requester-welcome-copy">
          <Typography.Title level={2}>
            Xin chào, {user?.fullName ?? 'bạn'} 👋
          </Typography.Title>
          <Typography.Text className="requester-welcome-subtitle">
            Theo dõi tiến độ xử lý yêu cầu hỗ trợ IT, trạng thái SLA và quản lý thiết bị được cấp phát.
          </Typography.Text>
        </div>
      </header>

      <section aria-label="Truy cập nhanh" className="requester-quick-grid">
        {quickActions.map((action) => (
          <Link key={action.path} to={action.path} className={`requester-quick-action ${action.className}`}>
            <span className="requester-quick-action-icon" aria-hidden="true">
              {action.icon}
            </span>
            <span className="requester-quick-action-copy">
              <strong>{action.title}</strong>
              <small>{action.description}</small>
            </span>
            <RightOutlined className="requester-quick-action-arrow" aria-hidden="true" />
          </Link>
        ))}
      </section>

      <section aria-labelledby="requester-ticket-stats">
        <div className="requester-dashboard-section-heading">
          <Typography.Title id="requester-ticket-stats" level={4}>
            Tổng quan yêu cầu
          </Typography.Title>
        </div>
        <div className="requester-stats-grid">
          {statCards.map((stat) => (
            <button
              key={stat.key}
              type="button"
              className={`requester-stat-card ${stat.className}`}
              onClick={() => navigate(stat.path)}
              aria-label={`${stat.title}: ${loading ? 'đang tải' : error ? 'không tải được' : stat.value}. Mở danh sách yêu cầu.`}
            >
              <span className="requester-stat-icon" aria-hidden="true">
                {stat.icon}
              </span>
              <span className="requester-stat-main">
                <span className="requester-stat-row-top">
                  <span className="requester-stat-title">{stat.title}</span>
                  {stat.badgeText && (
                    <span
                      className={`requester-stat-pill${
                        stat.badgeTone === 'live' ? ' is-live' : ' is-blue'
                      }`}
                    >
                      {stat.badgeText}
                    </span>
                  )}
                </span>
                <span className="requester-stat-row-bottom">
                  <strong className="requester-stat-value">
                    {loading ? <Spin size="small" /> : error ? '—' : stat.value}
                  </strong>
                  <span
                    className={`requester-stat-support${
                      stat.supportingTone === 'positive' ? ' is-positive' : ''
                    }`}
                  >
                    {stat.supportingText}
                  </span>
                </span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <div className="requester-main-columns">
        <section
          aria-labelledby="requester-recent-tickets"
          className="requester-panel-card requester-tickets-panel"
        >
          <div className="requester-panel-header">
            <div className="requester-panel-heading">
              <div className="requester-panel-title-row">
                <Typography.Title id="requester-recent-tickets" level={4}>
                  Yêu cầu hỗ trợ gần đây
                </Typography.Title>
                <span className="requester-count-pill">
                  {loading ? '…' : counts.total}
                </span>
              </div>
              <Typography.Text className="requester-panel-subtitle">
                Nhấp vào từng dòng để xem chi tiết tiến độ và trao đổi với kỹ thuật viên
              </Typography.Text>
            </div>
            <div className="requester-panel-controls">
              <Input
                allowClear
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                prefix={<SearchOutlined />}
                placeholder="Lọc mã, tiêu đề, danh mục..."
                aria-label="Lọc yêu cầu gần đây"
                className="requester-panel-search"
              />
              <Select
                value={priorityFilter}
                onChange={(value) => setPriorityFilter(value)}
                options={PRIORITY_FILTER_OPTIONS}
                aria-label="Lọc mức ưu tiên"
                className="requester-panel-select"
              />
            </div>
          </div>

          <div className="requester-tabs-bar" role="tablist" aria-label="Lọc theo trạng thái">
            {TAB_OPTIONS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                className={`requester-tab-btn${activeTab === tab.key ? ' is-active' : ''}`}
                onClick={() => setActiveTab(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="requester-table-wrap">
            {error && (
              <Alert
                showIcon
                type="error"
                title="Không tải được yêu cầu"
                description={error}
                action={
                  <Button
                    onClick={() => {
                      setLoading(true);
                      setAssetsLoading(true);
                      setRetry((value) => value + 1);
                    }}
                  >
                    Thử lại
                  </Button>
                }
              />
            )}
            {loading ? (
              <div className="requester-loading">
                <Spin />
              </div>
            ) : !error && filteredTickets.length === 0 ? (
              <div className="requester-empty-state">
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={
                    tickets.length === 0
                      ? 'Bạn chưa có yêu cầu hỗ trợ nào.'
                      : 'Không có yêu cầu nào khớp bộ lọc hiện tại.'
                  }
                >
                  {tickets.length === 0 && (
                    <Button type="primary" onClick={() => navigate('/requester/tickets/new')}>
                      Tạo yêu cầu đầu tiên
                    </Button>
                  )}
                </Empty>
              </div>
            ) : !error ? (
              <Table<TicketRecord>
                className="requester-home-ticket-table"
                rowKey="id"
                columns={ticketColumns}
                dataSource={filteredTickets}
                pagination={false}
                scroll={{ x: 640 }}
                size="small"
                onRow={(ticket) => ({
                  onClick: () => navigate(`/requester/tickets/${encodeURIComponent(ticket.id)}`),
                  className: 'requester-clickable-row',
                })}
              />
            ) : null}
          </div>

          <div className="requester-panel-footer">
            <span className="requester-sync-note">
              <InfoCircleOutlined aria-hidden="true" />
              <span>Hiển thị dữ liệu đồng bộ theo thời gian thực</span>
            </span>
            <Link to="/requester/tickets" className="requester-view-all-link">
              Xem tất cả yêu cầu <ArrowRightOutlined aria-hidden="true" />
            </Link>
          </div>
        </section>

        <aside
          aria-labelledby="requester-assigned-assets"
          className="requester-panel-card requester-assets-panel"
        >
          <div className="requester-assets-header">
            <Typography.Title id="requester-assigned-assets" level={4}>
              Tài sản được cấp phát
            </Typography.Title>
            <Link to="/requester/assets" className="requester-assets-all-link">
              Tất cả ({assetsLoading ? '…' : assets.length})
            </Link>
          </div>

          <div className="requester-assets-list">
            {assetsError ? (
              <Alert
                showIcon
                type="error"
                title="Không tải được tài sản"
                description={assetsError}
              />
            ) : assetsLoading ? (
              <div className="requester-loading">
                <Spin />
              </div>
            ) : displayedAssets.length === 0 ? (
              <div className="requester-empty-state">
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="Chưa có thiết bị được cấp phát."
                />
              </div>
            ) : (
              displayedAssets.map((asset) => {
                const spec = [asset.brand, asset.model].filter(Boolean).join(' ');
                const warranty = formatWarrantyMonth(asset.warrantyExpiration);
                const metaLine = warranty
                  ? `Bảo hành: ${warranty}`
                  : asset.location
                    ? `Vị trí: ${asset.location}`
                    : asset.category.name || 'Thiết bị cấp phát';
                const conditionBadge = asset.condition
                  ? ASSET_CONDITION_BADGE[asset.condition]
                  : { label: ASSET_STATUS_FALLBACK[asset.status], tone: 'info' as const };

                return (
                  <Link
                    key={asset.id}
                    to={`/requester/assets?asset=${encodeURIComponent(asset.id)}`}
                    className="requester-asset-item"
                  >
                    <span className="requester-asset-icon" aria-hidden="true">
                      {getDeviceIcon(asset)}
                    </span>
                    <span className="requester-asset-body">
                      <strong className="requester-asset-name" title={asset.name}>
                        {asset.name}
                      </strong>
                      <span className="requester-asset-spec" title={`${asset.code}${spec ? ` · ${spec}` : ''}`}>
                        {asset.code}
                        {spec ? ` · ${spec}` : ''}
                      </span>
                      <span className="requester-asset-meta" title={metaLine}>
                        {metaLine}
                      </span>
                    </span>
                    <span className="requester-asset-right">
                      <span className={`requester-condition-badge is-${conditionBadge.tone}`}>
                        {conditionBadge.label}
                      </span>
                      <RightOutlined className="requester-asset-chevron" aria-hidden="true" />
                    </span>
                  </Link>
                );
              })
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
