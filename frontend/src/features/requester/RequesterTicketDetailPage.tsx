import { assetStatusLabels } from '../assets/assetStatusLabels';
import { assessmentLevelLabels } from '../../shared/components/tickets/ticketMetadata';
import { useEffect, useState } from 'react';
import { Button, Card, Col, Descriptions, Result, Row, Spin, Tag, Typography } from 'antd';
import { ArrowLeftOutlined } from '@ant-design/icons';
import { useNavigate, useParams } from 'react-router-dom';
import { getRequesterTicket, getTicketSla } from '../../shared/api/tickets';
import type { AssetCondition, TicketRecord, TicketSlaSnapshot } from '../../shared/api/types';
import { useAuth } from '../../shared/auth/useAuth';
import TicketSlaOverview from '../../shared/components/tickets/TicketSlaOverview';
import { resolveTicketSlaDisplay } from '../../shared/components/tickets/slaPresentation';
import { PRIORITY_METADATA, STATUS_METADATA } from './ticketMetadata';
import RequesterTicketJourney from './RequesterTicketJourney';
import TicketRemoteSupportPanel from '../remote-support/TicketRemoteSupportPanel';
import { HardwareSnapshot } from '../assets/HardwareSnapshot';

const assetConditions: Record<AssetCondition, string> = {
  NEW: 'Mới', GOOD: 'Tốt', FAIR: 'Khá', POOR: 'Kém', DAMAGED: 'Hư hỏng',
};

export default function RequesterTicketDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [ticket, setTicket] = useState<TicketRecord | null>(null);
  const [sla, setSla] = useState<TicketSlaSnapshot | null>(null);
  const [slaError, setSlaError] = useState<string | null>(null);
  const [slaLoading, setSlaLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!id) return;
    let active = true;
    getRequesterTicket(id).then((result) => {
      if (active) { setTicket(result); setError(null); }
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Không tải được yêu cầu.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    void getTicketSla(id).then((snapshot) => {
      if (active) { setSla(snapshot); setSlaError(null); }
    }).catch((cause: unknown) => {
      if (active) {
        setSla(null);
        setSlaError(cause instanceof Error ? cause.message : 'Không tải được thời hạn SLA.');
      }
    }).finally(() => {
      if (active) setSlaLoading(false);
    });
    return () => { active = false; };
  }, [id, retry]);

  if (loading) return <div className="requester-loading"><Spin size="large" /></div>;
  if (error) return <Result status="warning" title="Không tải được yêu cầu" subTitle={error} extra={<><Button onClick={() => { setLoading(true); setRetry((value) => value + 1); }}>Thử lại</Button><Button onClick={() => navigate('/requester/tickets')}>Về danh sách</Button></>} />;
  if (!ticket) return <Result status="404" title="Không tìm thấy yêu cầu" extra={<Button onClick={() => navigate('/requester/tickets')}>Về danh sách</Button>} />;
  if (ticket.requester.id !== user?.id) return <Result status="403" title="Không có quyền xem yêu cầu này" extra={<Button onClick={() => navigate('/requester/tickets')}>Về danh sách</Button>} />;

  const status = STATUS_METADATA[ticket.status];
  const priority = PRIORITY_METADATA[ticket.priority];
  const effectiveSla = sla ?? ticket.sla ?? null;
  const slaDisplay = resolveTicketSlaDisplay(ticket.status, effectiveSla, {
    resolvedAt: ticket.resolvedAt,
    closedAt: ticket.closedAt,
  });
  const asset = ticket.asset;
  const assetModel = [asset?.manufacturer, asset?.model].filter(Boolean).join(' / ');
  return <div className="requester-page requester-ticket-detail">
    <div className="requester-heading">
      <div>
        <Typography.Text type="secondary">{ticket.code}</Typography.Text>
        <Typography.Title level={2}>{ticket.title}</Typography.Title>
      </div>
      <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/requester/tickets')}>Quay lại danh sách</Button>
    </div>
    <Row gutter={[20, 20]}>
      <Col xs={24} lg={15}>
        <Card className="requester-card" title="Thông tin sự cố" extra={<Tag color={priority.color}>{priority.label}</Tag>}>
          <Typography.Paragraph className="requester-description">{ticket.description}</Typography.Paragraph>
          <Descriptions bordered column={{ xs: 1, sm: 1, md: 2 }} size="small">
            <Descriptions.Item label="Danh mục">{ticket.category.name}</Descriptions.Item>
            <Descriptions.Item label="Người gửi">{ticket.requester.fullName}</Descriptions.Item>
            <Descriptions.Item label="Người xử lý">{ticket.assignee?.fullName ?? 'Chưa phân công'}</Descriptions.Item>
            <Descriptions.Item label="Mức ảnh hưởng">{assessmentLevelLabels[ticket.impact]}</Descriptions.Item>
            <Descriptions.Item label="Tính khẩn cấp">{assessmentLevelLabels[ticket.urgency]}</Descriptions.Item>
            <Descriptions.Item label="Ngày tạo">{new Date(ticket.createdAt).toLocaleString('vi-VN')}</Descriptions.Item>
            {asset && <>
              <Descriptions.Item label="Tài sản liên quan">{asset.assetTag} · {asset.name}</Descriptions.Item>
              <Descriptions.Item label="Danh mục tài sản">{asset.category.name}</Descriptions.Item>
              {assetModel && <Descriptions.Item label="Hãng / Model (IT)">{assetModel}</Descriptions.Item>}
              {asset.location && <Descriptions.Item label="Vị trí tài sản">{asset.location}</Descriptions.Item>}
              <Descriptions.Item label="Trạng thái tài sản">{assetStatusLabels[asset.status]}</Descriptions.Item>
              {asset.condition && <Descriptions.Item label="Tình trạng tài sản">{assetConditions[asset.condition]}</Descriptions.Item>}
            </>}
            {!asset && ticket.assetId && <Descriptions.Item label="Tài sản liên quan">
              Tài sản đã liên kết không còn trong phạm vi xem của bạn.
            </Descriptions.Item>}
          </Descriptions>
          {asset && <HardwareSnapshot snapshot={asset.hardware ?? null} />}
        </Card>
        {ticket.resolutionNote && (ticket.status === 'RESOLVED' || ticket.status === 'CLOSED') && <Card className="requester-card" title="Nội dung giải pháp">
          <Typography.Paragraph className="requester-description">{ticket.resolutionNote}</Typography.Paragraph>
        </Card>}
      </Col>
      <Col xs={24} lg={9}>
        <Card className="requester-card" title="Tiến độ hiện tại" style={{ marginBottom: 20 }}>
          <Typography.Paragraph><strong>Trạng thái:</strong> <Tag color={status.color}>{status.label}</Tag></Typography.Paragraph>
          <Typography.Paragraph type="secondary">{status.description}</Typography.Paragraph>
          <Typography.Text type="secondary">Cập nhật gần nhất: {new Date(ticket.updatedAt).toLocaleString('vi-VN')}</Typography.Text>
        </Card>
        <Card
          className="requester-card"
          title="Cam kết thời hạn SLA"
          extra={effectiveSla ? <Tag color={slaDisplay.badge.color}>{slaDisplay.badge.label}</Tag> : null}
        >
          <TicketSlaOverview
            ticketStatus={ticket.status}
            sla={effectiveSla}
            slaError={effectiveSla ? null : slaError}
            loading={slaLoading && !effectiveSla}
            resolvedAt={ticket.resolvedAt}
            closedAt={ticket.closedAt}
            stacked
          />
        </Card>
      </Col>
    </Row>
    <TicketRemoteSupportPanel
      ticketId={ticket.id}
      ticketStatus={ticket.status}
      mode="requester"
      onActivityLogged={() => setRetry((value) => value + 1)}
    />
    <RequesterTicketJourney ticket={ticket} onUpdated={() => setRetry((value) => value + 1)} />
  </div>;
}
