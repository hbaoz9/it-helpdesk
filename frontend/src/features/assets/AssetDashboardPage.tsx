import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { ReloadOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Empty, Skeleton, Statistic, Tag, theme } from 'antd';
import { getAssetDashboard } from '../../shared/api/assets';
import type { AssetDashboardSummary } from '../../shared/api/types';
import { assetStatusLabels } from './assetStatusLabels';
import './AssetDashboardPage.css';

const numberText = new Intl.NumberFormat('vi-VN');
const warrantyDate = new Intl.DateTimeFormat('vi-VN', { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
const statusKeys = Object.keys(assetStatusLabels) as Array<keyof typeof assetStatusLabels>;

function StatusDistribution({ total, byStatus }: Pick<AssetDashboardSummary, 'total' | 'byStatus'>) {
  const { token } = theme.useToken();
  const colors = {
    AVAILABLE: token.colorSuccess,
    ASSIGNED: token.colorPrimary,
    UNDER_MAINTENANCE: token.colorWarning,
    RETIRED: token.colorTextSecondary,
    DISPOSED: token.colorTextQuaternary,
    LOST: token.colorError,
  };
  const entries = [
    ...statusKeys.map((key) => ({ key, label: assetStatusLabels[key], color: colors[key], count: byStatus[key] ?? 0 })),
    ...Object.entries(byStatus)
      .filter(([key]) => !Object.hasOwn(assetStatusLabels, key))
      .map(([key, count]) => ({ key, label: key, color: token.colorTextSecondary, count })),
  ].filter(({ count }) => count > 0);

  return <Card size="small" className="ao-status-card" title={<h2>Tài sản theo trạng thái</h2>}>
    <p className="ao-status-total"><strong>{numberText.format(total)}</strong> tài sản</p>
    {entries.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có dữ liệu theo trạng thái" /> : <>
      <div className="ao-status-bar" aria-hidden="true">
        {entries.map(({ key, count, color }) => <span key={key} style={{ flexGrow: count, backgroundColor: color }} />)}
      </div>
      <ul className="ao-status-legend" aria-label="Số lượng từng trạng thái">
        {entries.map(({ key, label, color, count }) => <li key={key}>
          <span className="ao-status-dot" style={{ backgroundColor: color }} aria-hidden="true" />
          <span>{label}</span>
          <strong className="ao-count">{numberText.format(count)}</strong>
        </li>)}
      </ul>
    </>}
  </Card>;
}

function CategoryDistribution({ categories }: { categories: AssetDashboardSummary['categoryCounts'] }) {
  const populated = categories.filter(({ count }) => count > 0).sort((a, b) => b.count - a.count);
  const empty = categories.filter(({ count }) => count === 0);
  const maxCount = populated[0]?.count ?? 1;

  return <Card size="small" className="ao-category-card" title={<h2>Tài sản theo danh mục</h2>}>
    {populated.length > 0 ? <ul className="ao-category-list">
      {populated.map(({ id, name, count }) => <li key={id}>
        <span>{name}</span><strong className="ao-count">{numberText.format(count)}</strong>
        <div className="ao-category-track" aria-hidden="true"><span style={{ width: `${count / maxCount * 100}%` }} /></div>
      </li>)}
    </ul> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có tài sản trong các danh mục" />}
    {empty.length > 0 && <details className="ao-zero-categories">
      <summary>{numberText.format(empty.length)} danh mục chưa có tài sản</summary>
      <ul className="ao-category-list">
        {empty.map(({ id, name, count }) => <li key={id}><span>{name}</span><span className="ao-count">{numberText.format(count)}</span></li>)}
      </ul>
    </details>}
  </Card>;
}

function WarrantyList({ warranty }: Pick<AssetDashboardSummary, 'warranty'>) {
  const { items, expiringWithin30Days } = warranty;
  return <Card size="small" className="ao-warranty-card" title={<h2>Bảo hành sắp hết hạn</h2>}>
    {items.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có tài sản sắp hết bảo hành" /> : <>
      <p className="ao-muted ao-warranty-summary">
        {numberText.format(expiringWithin30Days)} tài sản trong 30 ngày
        {expiringWithin30Days > items.length && ` · Hiển thị ${numberText.format(items.length)} tài sản gần hết hạn nhất`}
      </p>
      <ul className="ao-warranty-list" aria-label="Tài sản sắp hết bảo hành">
        {items.map((item) => {
          const date = new Date(item.warrantyExpires);
          return <li key={item.id}>
            <div className="ao-warranty-identity">
              <strong>{item.name}</strong>
              <span className="ao-muted">{item.assetTag} · {item.category.name}</span>
            </div>
            <div className="ao-warranty-date">
              {Number.isNaN(date.getTime()) ? 'Chưa có ngày hết hạn' : <>
                <span className="ao-muted">Hết hạn</span>
                <time dateTime={item.warrantyExpires}>{warrantyDate.format(date)}</time>
              </>}
            </div>
          </li>;
        })}
      </ul>
    </>}
  </Card>;
}

export function AssetDashboardContent({ data }: { data: AssetDashboardSummary }) {
  const { token } = theme.useToken();
  const metrics = [
    { label: 'Tổng tài sản', value: data.total },
    { label: 'Đang sử dụng', value: data.byStatus.ASSIGNED ?? 0 },
    { label: 'Khả dụng', value: data.byStatus.AVAILABLE ?? 0 },
    { label: 'Đang bảo trì', value: data.byStatus.UNDER_MAINTENANCE ?? 0 },
  ];
  const attention = [
    { label: 'Báo mất', value: data.attention.lostAssets, tone: 'error' },
    { label: 'Tình trạng kém / hỏng', value: data.attention.poorCondition + data.attention.damagedCondition, tone: 'warning' },
    { label: 'Bảo trì quá hạn', value: data.attention.overdueMaintenance, tone: 'error' },
    { label: 'Đã hết bảo hành', value: data.warranty.expired, tone: 'error' },
    { label: 'Bảo hành sắp hết hạn', value: data.warranty.expiringWithin30Days, tone: 'warning' },
  ];

  return <>
    <div className="ao-kpis" role="group" aria-label="Chỉ số chính">
      {metrics.map(({ label, value }, index) => <Card key={label} size="small" className={index === 0 ? 'ao-kpi-primary' : undefined}>
        <Statistic title={label} value={value} formatter={() => numberText.format(value)} />
      </Card>)}
    </div>
    <Card size="small" title={<h2>Cần chú ý</h2>}>
      <ul className="ao-attention">
        {attention.map(({ label, value, tone }) => <li key={label}>
          <span>{label}</span>
          <Tag className="ao-count" color={value > 0 ? tone : undefined}>{numberText.format(value)}</Tag>
        </li>)}
      </ul>
    </Card>
    <div className="ao-breakdown" style={{ '--ao-chart-fill': token.colorPrimary, '--ao-chart-track': token.colorFillSecondary } as CSSProperties}>
      <StatusDistribution total={data.total} byStatus={data.byStatus} />
      <WarrantyList warranty={data.warranty} />
      <CategoryDistribution categories={data.categoryCounts} />
    </div>
  </>;
}

export default function AssetDashboardPage() {
  const [data, setData] = useState<AssetDashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await getAssetDashboard());
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : 'Vui lòng thử lại.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void load();
    });
    return () => { cancelled = true; };
  }, [load]);

  return <div className="asset-overview">
    <header className="ao-header">
      <h1 className="iw-card-title">Tổng quan tài sản CNTT</h1>
      <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void load()}>Làm mới</Button>
    </header>
    {error && <Alert type="error" showIcon title="Không tải được dữ liệu tài sản"
      description={data ? 'Đang hiển thị dữ liệu lần tải thành công gần nhất.' : error}
      action={<Button size="small" onClick={() => void load()}>Thử lại</Button>}
    />}
    {loading && !data && <Card size="small" role="status">
      <p className="ao-loading-label">Đang tải tổng quan tài sản…</p>
      <Skeleton active title={false} paragraph={{ rows: 3 }} />
    </Card>}
    {data && <AssetDashboardContent data={data} />}
  </div>;
}
