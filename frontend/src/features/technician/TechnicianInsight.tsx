import { assetStatusLabels } from '../assets/assetStatusLabels';
import { useEffect, useState } from 'react';
import { Alert, Button, Collapse, Descriptions, Space, Spin, Tag, Typography } from 'antd';
import { Link } from 'react-router-dom';
import { getTechnicianInsight, type TechnicianInsightData } from '../../shared/api/tickets';
import type { TicketRecord } from '../../shared/api/types';
import { STATUS_METADATA } from '../../shared/components/tickets/ticketMetadata';
import { getHardwareAttention, RECENT_INCIDENT_WARNING_THRESHOLD } from '../assets/hardwareAttention';
import { HardwareSnapshot } from '../assets/HardwareSnapshot';
import { insightChecklist } from './insightChecklist';

function InsightContent({ ticket }: { ticket: TicketRecord }) {
  const [state, setState] = useState<{ data: TechnicianInsightData; now: number } | 'error' | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void getTechnicianInsight(ticket.id, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ data, now: Date.now() });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState('error');
      });
    return () => controller.abort();
  }, [ticket.id, attempt]);

  const asset = ticket.asset;
  const snapshot = asset?.hardware ?? null;
  const data = state && state !== 'error' ? state.data : null;
  const alerts = data?.assetAttention;
  const hardwareAttention = state && state !== 'error' ? getHardwareAttention(snapshot, state.now) : null;

  function incidents(items: TechnicianInsightData['references'] | TechnicianInsightData['recent']) {
    if (!items.length) return <Typography.Text type="secondary">Không có sự cố phù hợp trong phạm vi của bạn.</Typography.Text>;
    return <ul style={{ paddingInlineStart: 20, overflowWrap: 'anywhere' }}>
      {items.map((item) => <li key={item.id}>
        <Link to={`/technician/tickets/${encodeURIComponent(item.id)}`}>{item.code} · {item.title}</Link>
        {' · '}{STATUS_METADATA[item.status].label}
        {' · '}{new Date(item.createdAt).toLocaleDateString('vi-VN')}
        {'match' in item && <> · {item.match === 'asset' ? 'Cùng tài sản' : 'Cùng danh mục'}</>}
      </li>)}
    </ul>;
  }

  return <Space orientation="vertical" size={8} style={{ width: '100%', minWidth: 0 }}>
    <section style={{ overflowWrap: 'anywhere' }}>
      <Typography.Title level={5}>Dữ liệu hệ thống</Typography.Title>
      {!asset ? <Typography.Text type="secondary">Ticket không có tài sản liên kết.</Typography.Text> : <>
        <Descriptions bordered column={1} size="small">
          <Descriptions.Item label="Tài sản">{asset.assetTag} · {asset.name}</Descriptions.Item>
          <Descriptions.Item label="Danh mục">{asset.category.name}</Descriptions.Item>
          <Descriptions.Item label="Vị trí">{asset.location || '—'}</Descriptions.Item>
          <Descriptions.Item label="Trạng thái">{assetStatusLabels[asset.status]}</Descriptions.Item>
          {(asset.manufacturer || asset.model) && <Descriptions.Item label="Hãng / Model (IT)">
            {[asset.manufacturer, asset.model].filter(Boolean).join(' / ')}
          </Descriptions.Item>}
        </Descriptions>
        {alerts && <Space wrap style={{ marginTop: 8 }}>
          {alerts.warranty === 'expiring' && <Tag color="gold">Sắp hết bảo hành</Tag>}
          {alerts.warranty === 'expired' && <Tag>Đã hết bảo hành</Tag>}
          {alerts.needsInspection && <Tag color="orange">Chờ kiểm tra tình trạng</Tag>}
          {alerts.recentCount >= RECENT_INCIDENT_WARNING_THRESHOLD && (
            <Tag color="orange">{alerts.recentCount} sự cố được giao trong 30 ngày</Tag>
          )}
        </Space>}
        <HardwareSnapshot snapshot={snapshot} attention={hardwareAttention} />
      </>}
    </section>
    {!state && <Spin size="small" aria-label="Đang tải dữ liệu Insight" />}
    {state === 'error' && <Alert type="warning" showIcon title="Không tải được lịch sử Insight"
      action={<Button size="small" onClick={() => { setState(null); setAttempt((value) => value + 1); }}>Thử lại</Button>} />}
    {data && <section>
      <Typography.Title level={5}>Sự cố gần đây của tài sản</Typography.Title>
      {incidents(data.recent)}
      <Typography.Title level={5}>Sự cố tham khảo</Typography.Title>
      <Typography.Text type="secondary">Trùng tài sản hoặc danh mục không có nghĩa là cùng nguyên nhân.</Typography.Text>
      {incidents(data.references)}
    </section>}
    <section>
      <Typography.Title level={5}>Hướng kiểm tra theo quy tắc</Typography.Title>
      <Typography.Text type="secondary">Dùng để kiểm tra ban đầu, không phải kết luận chẩn đoán.</Typography.Text>
      <ul style={{ paddingInlineStart: 20 }}>
        {insightChecklist(ticket.category.name).map((step) => <li key={step}>{step}</li>)}
      </ul>
    </section>
  </Space>;
}

export default function TechnicianInsight({ ticket }: { ticket: TicketRecord }) {
  return <Collapse style={{ marginBottom: 12 }} items={[{
    key: 'insight', label: 'Hỗ trợ kiểm tra (Insight)', children: <InsightContent key={ticket.id} ticket={ticket} />,
  }]} />;
}
