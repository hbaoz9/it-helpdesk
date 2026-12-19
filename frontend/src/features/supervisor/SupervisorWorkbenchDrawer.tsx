import { assetStatusLabels } from '../assets/assetStatusLabels';
import { useEffect, useMemo, useState } from 'react';
import { HardwareSnapshot } from '../assets/HardwareSnapshot';
import {
  Alert,
  Button,
  Card,
  Col,
  Descriptions,
  Drawer,
  Empty,
  Input,
  Popconfirm,
  Row,
  Select,
  Space,
  Spin,
  Tag,
  Timeline,
  Typography,
  message,
} from 'antd';
import {
  assignTicket,
  getCategories,
  getSupervisorTicketAuditLogs,
  getSupervisorTicketEvents,
  getTicket,
  getTicketSla,
  overrideTicketPriority,
  rejectTicket,
  triageTicket,
} from '../../shared/api/tickets';
import type {
  AdminAuditLogRecord,
  Category,
  ImpactLevel,
  SupervisorTechnicianSummary,
  TicketActivity,
  TicketPriority,
  TicketRecord,
  TicketSlaSnapshot,
  UrgencyLevel,
} from '../../shared/api/types';
import { ApiError } from '../../shared/api/client';
import TicketPriorityTag from '../../shared/components/tickets/TicketPriorityTag';
import TicketStatusTag from '../../shared/components/tickets/TicketStatusTag';
import { assessmentLevelLabels, PRIORITY_METADATA } from '../../shared/components/tickets/ticketMetadata';
import TicketRemoteSupportPanel from '../remote-support/TicketRemoteSupportPanel';
import {
  SLA_STATUS_META,
  formatAuditJsonSummary,
  formatDateTimeVi,
  getAuditActionMeta,
  isCompletedTicketStatus,
} from './supervisorSla';

const IMPACT_OPTIONS: { value: ImpactLevel; label: string }[] = [
  { value: 'LOW', label: 'LOW – Cá nhân (Thấp)' },
  { value: 'MEDIUM', label: 'MEDIUM – Nhóm / Phòng ban (Trung bình)' },
  { value: 'HIGH', label: 'HIGH – Nhiều phòng ban / Toàn công ty (Cao)' },
];

const URGENCY_OPTIONS: { value: UrgencyLevel; label: string }[] = [
  { value: 'LOW', label: 'LOW – Có thể chờ (Thấp)' },
  { value: 'MEDIUM', label: 'MEDIUM – Cần hỗ trợ sớm (Trung bình)' },
  { value: 'HIGH', label: 'HIGH – Cần hỗ trợ ngay (Khẩn cấp)' },
];

const PRIORITY_OPTIONS: { value: TicketPriority; label: string }[] = (
  Object.entries(PRIORITY_METADATA) as [
    TicketPriority,
    { label: string; color: string },
  ][]
).map(([value, meta]) => ({
  value,
  label: meta.label,
}));

function calculateMatrixPriority(
  impact: ImpactLevel,
  urgency: UrgencyLevel,
): TicketPriority {
  const matrix: Record<ImpactLevel, Record<UrgencyLevel, TicketPriority>> = {
    LOW: { LOW: 'P4', MEDIUM: 'P4', HIGH: 'P3' },
    MEDIUM: { LOW: 'P4', MEDIUM: 'P3', HIGH: 'P2' },
    HIGH: { LOW: 'P3', MEDIUM: 'P2', HIGH: 'P1' },
  };
  return matrix[impact][urgency];
}

interface SupervisorWorkbenchDrawerProps {
  ticketId: string | null;
  technicians: SupervisorTechnicianSummary[];
  onClose: () => void;
  onUpdated: () => void;
}

export default function SupervisorWorkbenchDrawer({
  ticketId,
  technicians,
  onClose,
  onUpdated,
}: SupervisorWorkbenchDrawerProps) {
  const [ticket, setTicket] = useState<TicketRecord | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [events, setEvents] = useState<TicketActivity[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogRecord[]>([]);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [sla, setSla] = useState<TicketSlaSnapshot | null>(null);
  const [slaError, setSlaError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Triage form states
  const [triageCategoryId, setTriageCategoryId] = useState<string>('');
  const [triageImpact, setTriageImpact] = useState<ImpactLevel>('MEDIUM');
  const [triageUrgency, setTriageUrgency] = useState<UrgencyLevel>('MEDIUM');
  const [triageReason, setTriageReason] = useState('');

  // Assign / Reassign states
  const [selectedAssigneeId, setSelectedAssigneeId] = useState<string>('');
  const [assignReason, setAssignReason] = useState('');

  // Priority Override states
  const [overridePriorityValue, setOverridePriorityValue] =
    useState<TicketPriority>('P3');
  const [overrideReason, setOverrideReason] = useState('');

  // Reject states
  const [rejectReason, setRejectReason] = useState('');

  const [messageApi, contextHolder] = message.useMessage();

  useEffect(() => {
    let active = true;
    getCategories()
      .then((list) => {
        if (!active) return;
        setCategories(list);
        setCategoryError(null);
      })
      .catch((cause: unknown) => {
        if (active) {
          setCategoryError(
            cause instanceof Error
              ? cause.message
              : 'Không tải được danh sách danh mục sự cố.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!ticketId) {
      return;
    }

    let active = true;

    Promise.all([
      getTicket(ticketId),
      getSupervisorTicketEvents(ticketId),
      getSupervisorTicketAuditLogs(ticketId)
        .then((logs) => ({ logs, err: null as string | null }))
        .catch((cause: unknown) => ({
          logs: [] as AdminAuditLogRecord[],
          err:
            cause instanceof Error
              ? cause.message
              : 'Không tải được nhật ký Audit.',
        })),
      getTicketSla(ticketId)
        .then((snapshot) => ({ snapshot, err: null as string | null }))
        .catch((cause: unknown) => {
          if (
            cause instanceof ApiError &&
            cause.status === 503 &&
            cause.message.includes('SLA snapshot unavailable')
          ) {
            return { snapshot: null, err: null };
          }
          return {
            snapshot: null,
            err:
              cause instanceof Error
                ? cause.message
                : 'Không tải được thông tin SLA.',
          };
        }),
    ])
      .then(([loadedTicket, loadedEvents, loadedAudit, loadedSla]) => {
        if (!active) return;
        setTicket(loadedTicket);
        setEvents(loadedEvents);
        setAuditLogs(loadedAudit.logs);
        setAuditError(loadedAudit.err);
        setSla(loadedSla.snapshot);
        setSlaError(loadedSla.err);
        setError(null);
        setTriageCategoryId(loadedTicket.category.id);
        setTriageImpact(loadedTicket.impact);
        setTriageUrgency(loadedTicket.urgency);
        setTriageReason('');
        setSelectedAssigneeId(loadedTicket.assignee?.id ?? '');
        setAssignReason('');
        setOverridePriorityValue(loadedTicket.priority);
        setOverrideReason('');
        setRejectReason('');
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : 'Không thể tải thông tin chi tiết Ticket.',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [ticketId, refreshTick]);

  const isLoadingTicket =
    Boolean(ticketId) && (loading || (ticket?.id !== ticketId && !error));

  const computedTriagePriority = useMemo(
    () => calculateMatrixPriority(triageImpact, triageUrgency),
    [triageImpact, triageUrgency],
  );

  const categorySelectOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const cat of categories) {
      map.set(cat.id, cat.name);
    }
    if (ticket && !map.has(ticket.category.id)) {
      map.set(ticket.category.id, ticket.category.name);
    }
    return Array.from(map.entries()).map(([value, label]) => ({
      value,
      label,
    }));
  }, [categories, ticket]);

  async function executeSupervisorAction(
    runner: () => Promise<TicketRecord>,
    successMessage: string,
  ) {
    setBusy(true);
    setError(null);
    try {
      await runner();
      messageApi.success(successMessage);
      setRefreshTick((v) => v + 1);
      onUpdated();
    } catch (cause: unknown) {
      const msg =
        cause instanceof Error ? cause.message : 'Thao tác không thành công.';
      setError(msg);
      messageApi.error(msg);
      setRefreshTick((v) => v + 1);
      onUpdated();
    } finally {
      setBusy(false);
    }
  }

  const canTriage = ticket?.status === 'NEW';
  const canAssign =
    ticket !== null &&
    ['TRIAGED', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_REQUESTER'].includes(
      ticket.status,
    );
  const canReject =
    ticket !== null &&
    (ticket.status === 'NEW' || ticket.status === 'TRIAGED');
  const canOverridePriority =
    ticket !== null &&
    ticket.status !== 'CLOSED' &&
    ticket.status !== 'REJECTED';
  const isSameAssigneeSelected =
    Boolean(ticket?.assignee?.id) &&
    selectedAssigneeId === ticket?.assignee?.id;
  const isCompletedTicket = ticket !== null && isCompletedTicketStatus(ticket.status);

  return (
    <Drawer
      title={
        ticket
          ? `Điều phối Ticket: ${ticket.code} (v${ticket.version})`
          : 'Chi tiết & Điều phối Ticket'
      }
      size="min(740px, 100vw)"
      styles={{ title: { minWidth: 0, overflowWrap: 'anywhere' } }}
      open={Boolean(ticketId)}
      onClose={onClose}
    >
      {contextHolder}
      {isLoadingTicket ? (
        <div style={{ textAlign: 'center', padding: 48 }}>
          <Spin size="large" tip="Đang tải chi tiết Ticket..." />
        </div>
      ) : error && !ticket ? (
        <Alert
          type="error"
          showIcon
          message="Không tải được Ticket"
          description={error}
          action={
            <Button
              size="small"
              onClick={() => {
                setLoading(true);
                setRefreshTick((v) => v + 1);
              }}
            >
              Thử lại
            </Button>
          }
        />
      ) : ticket ? (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          {error && (
            <Alert
              type="error"
              showIcon
              closable
              message="Lỗi thao tác"
              description={error}
            />
          )}

          {/* Tóm tắt thông tin Ticket */}
          <Card
            size="small"
            title={ticket.title}
            extra={
              <Space wrap>
                <TicketPriorityTag priority={ticket.priority} />
                <TicketStatusTag status={ticket.status} />
              </Space>
            }
          >
            <Typography.Paragraph
              style={{
                marginTop: 0,
                marginBottom: 12,
                whiteSpace: 'pre-wrap',
              }}
            >
              <strong>Mô tả sự cố:</strong> {ticket.description}
            </Typography.Paragraph>
            <Descriptions column={{ xs: 1, sm: 2 }} size="small" bordered>
              <Descriptions.Item label="Mã Ticket">
                <strong>{ticket.code}</strong>
              </Descriptions.Item>
              <Descriptions.Item label="Danh mục">
                {ticket.category.name}
              </Descriptions.Item>
              <Descriptions.Item label="Người gửi">
                {ticket.requester.fullName}
              </Descriptions.Item>
              <Descriptions.Item label="Người phụ trách">
                {ticket.assignee?.fullName ?? (
                  <Typography.Text type="secondary">
                    Chưa phân công
                  </Typography.Text>
                )}
              </Descriptions.Item>
              <Descriptions.Item label="Ảnh hưởng × Khẩn cấp">
                <Tag>{assessmentLevelLabels[ticket.impact]}</Tag> × <Tag>{assessmentLevelLabels[ticket.urgency]}</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Thời điểm tạo">
                {formatDateTimeVi(ticket.createdAt)}
              </Descriptions.Item>
              {ticket.resolvedAt && (
                <Descriptions.Item label="Thời điểm giải quyết">
                  {formatDateTimeVi(ticket.resolvedAt)}
                </Descriptions.Item>
              )}
              {ticket.closedAt && (
                <Descriptions.Item label="Thời điểm đóng">
                  {formatDateTimeVi(ticket.closedAt)}
                </Descriptions.Item>
              )}
            </Descriptions>

            {ticket.asset && (<>
              <Descriptions
                title="Tài sản liên quan"
                style={{ marginTop: 16 }}
                column={{ xs: 1, sm: 2 }}
                size="small"
                bordered
              >
                <Descriptions.Item label="Tài sản">
                  {ticket.asset.assetTag} · {ticket.asset.name}
                </Descriptions.Item>
                <Descriptions.Item label="Danh mục">
                  {ticket.asset.category.name}
                </Descriptions.Item>
                <Descriptions.Item label="Vị trí">
                  {ticket.asset.location || '—'}
                </Descriptions.Item>
                <Descriptions.Item label="Trạng thái">
                  {assetStatusLabels[ticket.asset.status]}
                </Descriptions.Item>
                {(ticket.asset.manufacturer || ticket.asset.model) && <Descriptions.Item label="Hãng / Model (IT)">
                  {[ticket.asset.manufacturer, ticket.asset.model].filter(Boolean).join(' / ')}
                </Descriptions.Item>}
              </Descriptions>
              <HardwareSnapshot snapshot={ticket.asset.hardware ?? null} />
            </>)}

          </Card>

          {/* Giám sát SLA 24/7 */}
          {slaError ? (
            <Alert
              type="warning"
              showIcon
              message="Không thể tải thông tin SLA"
              description={slaError}
            />
          ) : sla ? (
            <Card
              size="small"
              title="Giám sát thời hạn SLA 24/7"
              extra={
                isCompletedTicket && sla.overallStatus === 'BREACHED' ? (
                  <Tag color="volcano">Đã xong · Quá hạn lịch sử</Tag>
                ) : (
                  <Tag color={SLA_STATUS_META[sla.overallStatus].color}>
                    {SLA_STATUS_META[sla.overallStatus].label}
                  </Tag>
                )
              }
            >
              {ticket.status === 'REJECTED' ? (
                <Alert
                  type="info"
                  showIcon
                  style={{ marginBottom: 12 }}
                  message="Ticket đã bị từ chối nên được loại trừ khỏi thống kê SLA."
                />
              ) : isCompletedTicket ? (
                <Alert
                  type={sla.overallStatus === 'BREACHED' ? 'warning' : 'success'}
                  showIcon
                  style={{ marginBottom: 12 }}
                  message={
                    sla.overallStatus === 'BREACHED'
                      ? 'Ticket đã hoàn tất nhưng từng vượt hạn SLA trong quá trình xử lý.'
                      : 'Ticket đã hoàn tất đúng cam kết SLA.'
                  }
                  description="Ticket đã giải quyết hoặc đã đóng sẽ không bị tính vào cảnh báo quá hạn / sắp quá hạn đang mở trên Dashboard."
                />
              ) : (
                <Alert
                  type={
                    sla.overallStatus === 'BREACHED'
                      ? 'error'
                      : sla.overallStatus === 'AT_RISK'
                        ? 'warning'
                        : 'info'
                  }
                  showIcon
                  style={{ marginBottom: 12 }}
                  message={`Hạn SLA chốt khi tạo Ticket theo chính sách ${sla.policyPriority ?? 'không xác định'} (revision ${sla.policyRevision}). Priority hiện tại: ${sla.priority}.`}
                  description={`Mục tiêu phản hồi ${sla.responseTargetMinutes} phút, giải quyết ${sla.resolutionTargetMinutes} phút. Phân loại hoặc điều chỉnh Priority sau đó không đổi hai deadline bên dưới.`}
                />
              )}
              <Descriptions column={{ xs: 1, sm: 2 }} size="small" bordered>
                <Descriptions.Item label="Hạn phản hồi đầu tiên">
                  <div>{formatDateTimeVi(sla.responseDueAt)}</div>
                  <Space size={6} style={{ marginTop: 4 }} wrap>
                    <Tag color={SLA_STATUS_META[sla.responseStatus].color}>
                      {SLA_STATUS_META[sla.responseStatus].label}
                    </Tag>
                    {sla.firstResponseAt && (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        Phản hồi lúc: {formatDateTimeVi(sla.firstResponseAt)}
                      </Typography.Text>
                    )}
                  </Space>
                </Descriptions.Item>
                <Descriptions.Item label="Hạn giải quyết">
                  <div>{formatDateTimeVi(sla.resolutionDueAt)}</div>
                  <Space size={6} style={{ marginTop: 4 }} wrap>
                    <Tag color={SLA_STATUS_META[sla.resolutionStatus].color}>
                      {SLA_STATUS_META[sla.resolutionStatus].label}
                    </Tag>
                    {sla.resolvedAt && (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        Giải quyết lúc: {formatDateTimeVi(sla.resolvedAt)}
                      </Typography.Text>
                    )}
                  </Space>
                </Descriptions.Item>
              </Descriptions>
            </Card>
          ) : (
            <Alert
              type="warning"
              showIcon
              message="Chưa có dữ liệu SLA hợp lệ cho Ticket này"
              description="Ticket cũ hoặc chưa có bản ghi SLA snapshot hợp lệ; hệ thống đánh dấu là 'Chưa có dữ liệu SLA' và không ước tính sai deadline."
            />
          )}

          {/* Giám sát phiên hỗ trợ từ xa */}
          <TicketRemoteSupportPanel
            ticketId={ticket.id}
            ticketStatus={ticket.status}
            mode="supervisor"
            onActivityLogged={() => setRefreshTick((v) => v + 1)}
          />

          {/* Bước 1: Phân loại Ticket (Triage: NEW -> TRIAGED) */}
          {canTriage && (
            <Card
              size="small"
              title="1. Phân loại Ticket mới (Triage: NEW → TRIAGED)"
            >
              <Space direction="vertical" size={12} style={{ width: '100%' }}>
                {categoryError && (
                  <Alert
                    type="warning"
                    showIcon
                    message="Không tải được toàn bộ danh mục"
                    description={`${categoryError} Đang giữ nguyên danh mục hiện tại của Ticket.`}
                  />
                )}
                <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                  Theo quy tắc BR-01, Ticket ở trạng thái <strong>NEW</strong>{' '}
                  phải được kiểm tra danh mục, mức độ ảnh hưởng và khẩn cấp để
                  xác định Priority trước khi phân công kỹ thuật viên.
                </Typography.Text>

                <Row gutter={[12, 12]}>
                  <Col xs={24}>
                    <Typography.Text strong>Danh mục sự cố</Typography.Text>
                    <Select
                      style={{ width: '100%', marginTop: 4 }}
                      value={triageCategoryId}
                      options={categorySelectOptions}
                      onChange={setTriageCategoryId}
                    />
                  </Col>
                  <Col xs={24} sm={12}>
                    <Typography.Text strong>
                      Mức ảnh hưởng (Impact)
                    </Typography.Text>
                    <Select
                      style={{ width: '100%', marginTop: 4 }}
                      value={triageImpact}
                      options={IMPACT_OPTIONS}
                      onChange={setTriageImpact}
                    />
                  </Col>
                  <Col xs={24} sm={12}>
                    <Typography.Text strong>
                      Tính khẩn cấp (Urgency)
                    </Typography.Text>
                    <Select
                      style={{ width: '100%', marginTop: 4 }}
                      value={triageUrgency}
                      options={URGENCY_OPTIONS}
                      onChange={setTriageUrgency}
                    />
                  </Col>
                </Row>

                <div>
                  <Typography.Text>
                    Mức ưu tiên theo ma trận 3×3:{' '}
                  </Typography.Text>
                  <TicketPriorityTag priority={computedTriagePriority} />
                </div>

                <Input
                  value={triageReason}
                  onChange={(e) => setTriageReason(e.target.value)}
                  placeholder="Ghi chú phân loại (tùy chọn)..."
                  maxLength={500}
                />

                <Button
                  type="primary"
                  loading={busy}
                  onClick={() =>
                    void executeSupervisorAction(
                      () =>
                        triageTicket(ticket.id, {
                          version: ticket.version,
                          categoryId: triageCategoryId || undefined,
                          impact: triageImpact,
                          urgency: triageUrgency,
                          reason: triageReason.trim() || undefined,
                        }),
                      `Đã phân loại Ticket ${ticket.code} sang trạng thái TRIAGED (${computedTriagePriority}) và ghi nhận Audit.`,
                    )
                  }
                >
                  Xác nhận phân loại (NEW → TRIAGED)
                </Button>
              </Space>
            </Card>
          )}

          {/* Nhắc nhở BR-01 nếu Ticket đang ở trạng thái NEW */}
          {ticket.status === 'NEW' && (
            <Alert
              type="info"
              showIcon
              message="Quy tắc BR-01: Hoàn tất bước Phân loại (Triage) ở trên để mở khóa chức năng Phân công Kỹ thuật viên."
            />
          )}

          {/* Bước 2: Phân công / Phân công lại Kỹ thuật viên */}
          {canAssign && (
            <Card
              size="small"
              title={
                ticket.assignee
                  ? `2. Phân công lại Kỹ thuật viên (Hiện tại: ${ticket.assignee.fullName})`
                  : '2. Phân công Kỹ thuật viên (TRIAGED → ASSIGNED)'
              }
            >
              <Space direction="vertical" size={12} style={{ width: '100%' }}>
                {technicians.length === 0 && (
                  <Alert
                    type="warning"
                    showIcon
                    message="Chưa có kỹ thuật viên đang hoạt động để phân công."
                  />
                )}
                <div>
                  <Typography.Text strong>
                    Chọn Kỹ thuật viên phụ trách
                  </Typography.Text>
                  <Select
                    style={{ width: '100%', marginTop: 4 }}
                    placeholder="Chọn Kỹ thuật viên..."
                    value={selectedAssigneeId || undefined}
                    onChange={setSelectedAssigneeId}
                    options={technicians.map((tech) => {
                      const isRequester = tech.id === ticket.requester.id;
                      const isCurrent = tech.id === ticket.assignee?.id;
                      return {
                        value: tech.id,
                        disabled: isRequester,
                        label: `${tech.fullName} (${tech.email}) — Đang xử lý: ${tech.activeAssignedCount} Ticket${
                          isCurrent ? ' [Đang phụ trách]' : ''
                        }${isRequester ? ' [Người tạo Ticket]' : ''}`,
                      };
                    })}
                  />
                </div>

                <Input
                  value={assignReason}
                  onChange={(e) => setAssignReason(e.target.value)}
                  placeholder={
                    ticket.assignee
                      ? 'Nhập lý do phân công lại / điều chuyển kỹ thuật viên...'
                      : 'Ghi chú phân công (tùy chọn)...'
                  }
                  maxLength={500}
                />

                {isSameAssigneeSelected && (
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    Kỹ thuật viên này hiện đang phụ trách Ticket. Hãy chọn kỹ thuật viên khác để điều chuyển.
                  </Typography.Text>
                )}

                <Button
                  type="primary"
                  loading={busy}
                  disabled={!selectedAssigneeId || isSameAssigneeSelected}
                  onClick={() =>
                    void executeSupervisorAction(
                      () =>
                        assignTicket(ticket.id, {
                          version: ticket.version,
                          assigneeId: selectedAssigneeId,
                          reason: assignReason.trim() || undefined,
                        }),
                      ticket.assignee
                        ? `Đã phân công lại Ticket ${ticket.code}, gửi thông báo và ghi Audit Log.`
                        : `Đã phân công Ticket ${ticket.code} sang trạng thái ASSIGNED, gửi thông báo cho Technician và ghi Audit Log.`,
                    )
                  }
                >
                  {ticket.assignee
                    ? 'Lưu phân công lại (Reassign)'
                    : 'Xác nhận phân công (TRIAGED → ASSIGNED)'}
                </Button>
              </Space>
            </Card>
          )}

          {/* Bước 3: Điều chỉnh Priority có lý do và Audit (BR-02) */}
          {canOverridePriority && (
            <Card
              size="small"
              title="3. Điều chỉnh mức độ ưu tiên (Override Priority – BR-02)"
            >
              <Space direction="vertical" size={10} style={{ width: '100%' }}>
                <Typography.Text type="secondary">
                  Đổi Priority cập nhật mức ưu tiên xử lý, gửi thông báo cho người phụ trách &amp; người gửi và lưu Audit Log. Deadline SLA đã chốt khi tạo Ticket được giữ nguyên.
                </Typography.Text>
                <Select
                  style={{ width: '100%' }}
                  value={overridePriorityValue}
                  options={PRIORITY_OPTIONS}
                  onChange={setOverridePriorityValue}
                />
                <Input.TextArea
                  rows={2}
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="Nhập lý do điều chỉnh Priority (bắt buộc tối thiểu 3 ký tự, được lưu vào Audit Log)..."
                  maxLength={1000}
                />
                <Button
                  loading={busy}
                  disabled={
                    overrideReason.trim().length < 3 ||
                    overridePriorityValue === ticket.priority
                  }
                  onClick={() =>
                    void executeSupervisorAction(
                      () =>
                        overrideTicketPriority(ticket.id, {
                          version: ticket.version,
                          priority: overridePriorityValue,
                          reason: overrideReason.trim(),
                        }),
                      `Đã cập nhật Priority sang ${overridePriorityValue}, gửi thông báo và ghi nhận Audit Log.`,
                    )
                  }
                >
                  Cập nhật Priority &amp; Ghi Audit
                </Button>
              </Space>
            </Card>
          )}

          {/* Bước 4: Từ chối Ticket không hợp lệ (NEW / TRIAGED -> REJECTED) */}
          {canReject && (
            <Card
              size="small"
              title="4. Từ chối Ticket không hợp lệ (NEW / TRIAGED → REJECTED)"
            >
              <Space direction="vertical" size={10} style={{ width: '100%' }}>
                <Input.TextArea
                  rows={2}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Nhập lý do từ chối yêu cầu (bắt buộc tối thiểu 3 ký tự)..."
                  maxLength={1000}
                />
                <Popconfirm
                  title="Xác nhận từ chối Ticket này?"
                  description="Ticket sẽ chuyển sang trạng thái REJECTED, gửi thông báo cho người gửi và lưu Audit Log."
                  okText="Từ chối Ticket"
                  cancelText="Hủy"
                  onConfirm={() =>
                    void executeSupervisorAction(
                      () =>
                        rejectTicket(
                          ticket.id,
                          ticket.version,
                          rejectReason.trim(),
                        ),
                      `Đã từ chối Ticket ${ticket.code} và ghi nhận Audit Log.`,
                    )
                  }
                >
                  <Button
                    danger
                    loading={busy}
                    disabled={rejectReason.trim().length < 3}
                  >
                    Từ chối Ticket (Reject)
                  </Button>
                </Popconfirm>
              </Space>
            </Card>
          )}

          {/* Nhật ký Audit chính thức (Audit Logs) */}
          <Card size="small" title={`Nhật ký thay đổi (${auditLogs.length})`}>
            {auditError ? (
              <Alert
                type="warning"
                showIcon
                message="Không tải được nhật ký Audit"
                description={auditError}
              />
            ) : auditLogs.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="Chưa có bản ghi Audit nào cho Ticket này"
              />
            ) : (
              <Timeline
                items={auditLogs.map((log) => {
                  const meta = getAuditActionMeta(log.action);
                  const beforeSummary = formatAuditJsonSummary(log.beforeJson);
                  const afterSummary = formatAuditJsonSummary(log.afterJson);
                  return {
                    key: log.id,
                    content: (
                      <div>
                        <Space wrap size={6}>
                          <Tag color={meta.color}>{meta.label}</Tag>
                          {log.actor && <Tag>{log.actor.fullName}</Tag>}
                        </Space>
                        <div>
                          <Typography.Text
                            type="secondary"
                            style={{ fontSize: 12 }}
                          >
                            {formatDateTimeVi(log.createdAt)}
                          </Typography.Text>
                        </div>
                        {(beforeSummary || afterSummary) && (
                          <div style={{ fontSize: 12, marginTop: 4 }}>
                            {beforeSummary && (
                              <div>
                                <Typography.Text type="secondary">
                                  Trước:
                                </Typography.Text>{' '}
                                {beforeSummary}
                              </div>
                            )}
                            {afterSummary && (
                              <div>
                                <Typography.Text type="secondary">
                                  Sau:
                                </Typography.Text>{' '}
                                {afterSummary}
                              </div>
                            )}
                          </div>
                        )}
                        {log.reason && (
                          <Typography.Paragraph
                            style={{ marginTop: 4, marginBottom: 0, fontSize: 13 }}
                          >
                            <strong>Lý do:</strong> {log.reason}
                          </Typography.Paragraph>
                        )}
                      </div>
                    ),
                  };
                })}
              />
            )}
          </Card>

          {/* Lịch sử hoạt động Ticket */}
          <Card size="small" title="Lịch sử điều phối">
            {events.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="Chưa có sự kiện nào được ghi nhận"
              />
            ) : (
              <Timeline
                items={[
                  {
                    key: 'created',
                    content: (
                      <div>
                        <strong>Tạo yêu cầu mới (NEW)</strong> ·{' '}
                        {ticket.requester.fullName}
                        <div>
                          <Typography.Text
                            type="secondary"
                            style={{ fontSize: 12 }}
                          >
                            {formatDateTimeVi(ticket.createdAt)}
                          </Typography.Text>
                        </div>
                      </div>
                    ),
                  },
                  ...events.map((ev) => ({
                    key: ev.id,
                    content: (
                      <div>
                        <Space wrap size={6}>
                          <strong>
                            {ev.type === 'STATUS'
                              ? `${ev.fromStatus ?? ''} → ${ev.toStatus ?? ''}`
                              : 'Bình luận'}
                          </strong>
                          {ev.actor && <Tag>{ev.actor.fullName}</Tag>}
                          {ev.visibility === 'INTERNAL' && (
                            <Tag color="purple">INTERNAL</Tag>
                          )}
                        </Space>
                        <div>
                          <Typography.Text
                            type="secondary"
                            style={{ fontSize: 12 }}
                          >
                            {formatDateTimeVi(ev.createdAt)}
                          </Typography.Text>
                        </div>
                        {ev.content && (
                          <Typography.Paragraph
                            style={{ marginTop: 4, marginBottom: 0 }}
                          >
                            {ev.content}
                          </Typography.Paragraph>
                        )}
                      </div>
                    ),
                  })),
                ]}
              />
            )}
          </Card>
        </Space>
      ) : null}
    </Drawer>
  );
}
