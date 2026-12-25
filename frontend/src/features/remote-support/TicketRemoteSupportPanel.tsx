import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Empty,
  Flex,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Spin,
  Tag,
  Typography,
  message,
} from 'antd';
import { DesktopOutlined, ReloadOutlined } from '@ant-design/icons';
import {
  cancelRemoteSession,
  completeRemoteSession,
  createMyDevice,
  flagTicketRemoteSupport,
  getTicketRemoteSupportContext,
  requestRemoteSession,
  startRemoteSession,
  verifyRemoteDevice,
} from '../../shared/api/remoteSupport';
import type {
  RemoteSupportSessionRecord,
  TicketRemoteSupportContext,
  TicketStatus,
} from '../../shared/api/types';
import WebLiveRemoteConsole from './WebLiveRemoteConsole';
import { getRemoteSessionTransitionBlockReason } from './remoteTicketStatus';
import './TicketRemoteSupportPanel.css';

interface Props {
  ticketId: string;
  ticketStatus: TicketStatus;
  mode: 'requester' | 'technician' | 'supervisor';
  onActivityLogged?: () => void;
}

const statusLabel: Record<string, string> = {
  REQUESTED: 'Chờ chấp thuận',
  APPROVED: 'Đang kết nối',
  IN_PROGRESS: 'Đang hỗ trợ',
  COMPLETED: 'Đã hoàn tất',
  REJECTED: 'Đã từ chối',
  CANCELLED: 'Đã hủy hoặc hết hạn',
};

export default function TicketRemoteSupportPanel({
  ticketId,
  ticketStatus,
  mode,
  onActivityLogged,
}: Props) {
  const [context, setContext] = useState<TicketRemoteSupportContext | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deviceId, setDeviceId] = useState<string>();
  const [deviceModalOpen, setDeviceModalOpen] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);
  const [finishSummary, setFinishSummary] = useState('');
  const [verifyId, setVerifyId] = useState<string | null>(null);
  const [verifyReason, setVerifyReason] = useState('');
  const [revokeDeviceId, setRevokeDeviceId] = useState<string | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [supervisorCancelOpen, setSupervisorCancelOpen] = useState(false);
  const [supervisorCancelReason, setSupervisorCancelReason] = useState('');
  const [form] = Form.useForm<{ label: string; osName?: string }>();
  const [messageApi, holder] = message.useMessage();

  const refresh = useCallback(
    async (initial = false) => {
      try {
        const next = await getTicketRemoteSupportContext(ticketId);
        setContext(next);
        setDeviceId(
          (current) =>
            current ?? next.preferredDeviceId ?? next.requesterDevices[0]?.id,
        );
        setError(null);
      } catch (cause) {
        if (initial)
          setError(
            cause instanceof Error
              ? cause.message
              : 'Không thể tải hỗ trợ từ xa.',
          );
      } finally {
        if (initial) setLoading(false);
      }
    },
    [ticketId],
  );

  useEffect(() => {
    const initial = setTimeout(() => void refresh(true), 0);
    const interval = setInterval(() => void refresh(), 5000);
    return () => {
      clearTimeout(initial);
      clearInterval(interval);
    };
  }, [refresh]);

  async function act(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await action();
      messageApi.success(success);
      onActivityLogged?.();
      return true;
    } catch (cause) {
      messageApi.error(
        cause instanceof Error ? cause.message : 'Thao tác không thành công.',
      );
      return false;
    } finally {
      await refresh();
      setBusy(false);
    }
  }

  if (loading)
    return (
      <Card title="Hỗ trợ từ xa" style={{ marginTop: 16 }}>
        <Spin />
      </Card>
    );
  if (error || !context)
    return (
      <Card title="Hỗ trợ từ xa" style={{ marginTop: 16 }}>
        <Alert
          type="error"
          showIcon
          message={error ?? 'Không thể tải dữ liệu'}
          action={<Button onClick={() => void refresh(true)}>Thử lại</Button>}
        />
      </Card>
    );

  const active: RemoteSupportSessionRecord | undefined = context.sessions.find(
    (session) =>
      ['REQUESTED', 'APPROVED', 'IN_PROGRESS'].includes(session.status),
  );
  const verified = context.requesterDevices.filter(
    (device) => device.active && device.verificationStatus === 'VERIFIED',
  );
  const selectedVerifiedDeviceId = verified.some(
    (device) => device.id === deviceId,
  )
    ? deviceId
    : verified[0]?.id;
  const canSetPreferredDevice = [
    'NEW',
    'TRIAGED',
    'ASSIGNED',
    'IN_PROGRESS',
    'WAITING_REQUESTER',
  ].includes(ticketStatus);
  const transitionBlockReason = getRemoteSessionTransitionBlockReason(context.ticketStatus);
  const canShare = active?.status === 'IN_PROGRESS';

  return (
    <Card
      title={
        <Space>
          <DesktopOutlined />
          Hỗ trợ từ xa{' '}
          <Tag color={active ? 'processing' : 'default'}>
            {active ? statusLabel[active.status] : 'Chưa kết nối'}
          </Tag>
        </Space>
      }
      extra={
        <Button
          size="small"
          icon={<ReloadOutlined />}
          onClick={() => void refresh(true)}
        >
          Làm mới
        </Button>
      }
      style={{ marginTop: 16 }}
    >
      {holder}
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        <Typography.Text type="secondary">
          Ticket {context.ticketCode} ·{' '}
          {active?.deviceLabel ??
            context.preferredDevice?.label ??
            'Chưa chọn thiết bị'}
        </Typography.Text>
        {!context.remoteConfig.enabled && (
          <Alert type="warning" showIcon message="Hỗ trợ từ xa đang tạm tắt." />
        )}
        {context.remoteConfig.enabled && (
          <Alert
            type="info"
            showIcon
            message="Người yêu cầu cần mở SmartDesk Remote Agent trên máy được hỗ trợ"
            description="Chấp thuận phiên, chia sẻ màn hình và cho phép điều khiển chuột/bàn phím là ba lựa chọn riêng. Kỹ thuật viên chỉ điều khiển khi người yêu cầu tự bật quyền trong Agent; tắt quyền hoặc dừng chia sẻ sẽ khóa lệnh."
          />
        )}

        {mode === 'requester' && (
          <>
            <Flex wrap gap="small" className="ticket-remote-device-controls">
              <Button onClick={() => setDeviceModalOpen(true)}>
                Đăng ký thiết bị
              </Button>
              {!active && canSetPreferredDevice && verified.length > 0 && (
                <>
                  <Select
                    classNames={{ popup: { root: 'ticket-remote-device-options' } }}
                    virtual={false}
                    value={selectedVerifiedDeviceId}
                    onChange={setDeviceId}
                    options={verified.map((device) => ({
                        value: device.id,
                        label: `${device.label} · Đã xác minh`,
                      }))}
                  />
                  <Button
                    disabled={!selectedVerifiedDeviceId || busy}
                    onClick={() =>
                      void act(
                        () =>
                          flagTicketRemoteSupport(ticketId, {
                            remoteSupportRequested: true,
                            preferredDeviceId: selectedVerifiedDeviceId,
                          }),
                        'Đã ghi nhận thiết bị cần hỗ trợ.',
                      )
                    }
                  >
                    Chọn thiết bị
                  </Button>
                </>
              )}
            </Flex>
            {context.requesterDevices.length === 0 && (
              <Empty description="Chưa có thiết bị. Đăng ký thiết bị để bắt đầu hỗ trợ từ xa." />
            )}
            {context.requesterDevices.length > 0 && verified.length === 0 && (
              <Alert
                type="info"
                showIcon
                message="Chưa có thiết bị đủ điều kiện"
                description="Thiết bị cần đang hoạt động và được Supervisor hoặc Administrator xác minh trước khi chọn để hỗ trợ."
              />
            )}
            {active?.status === 'REQUESTED' && (
              <Alert
                type="warning"
                showIcon
                message={`${active.technician.fullName} đề nghị hỗ trợ thiết bị ${active.deviceLabel}`}
                description="Mở SmartDesk Remote Agent trên máy này để tự chấp thuận hoặc từ chối yêu cầu."
              />
            )}
            {active &&
              (active.status === 'APPROVED' ||
                active.status === 'IN_PROGRESS') && (
                <Alert
                  type="info"
                  showIcon
                  message="Phiên đã được chấp thuận"
                  description="Chia sẻ màn hình và quyền điều khiển chỉ bật từ SmartDesk Remote Agent trên máy này. Bạn có thể tắt từng quyền hoặc dừng chia sẻ bất cứ lúc nào."
                />
              )}
          </>
        )}

        {mode === 'technician' && !active && transitionBlockReason && (
          <Alert type="info" showIcon message={transitionBlockReason} />
        )}
        {mode === 'technician' && !active && !transitionBlockReason && (
          <Flex wrap gap="small" className="ticket-remote-device-controls">
            <Select
              classNames={{ popup: { root: 'ticket-remote-device-options' } }}
              virtual={false}
              placeholder="Chọn thiết bị đã xác minh"
              value={selectedVerifiedDeviceId}
              onChange={setDeviceId}
              options={verified.map((device) => ({
                value: device.id,
                label: device.label,
              }))}
            />
            <Button
              type="primary"
              disabled={
                !selectedVerifiedDeviceId ||
                busy ||
                !context.remoteConfig.enabled
              }
              onClick={() =>
                void act(
                  () =>
                    requestRemoteSession(ticketId, {
                      deviceId: selectedVerifiedDeviceId!,
                    }),
                  'Đã gửi yêu cầu hỗ trợ.',
                )
              }
            >
              Gửi yêu cầu hỗ trợ
            </Button>
          </Flex>
        )}
        {mode === 'technician' && !active && verified.length === 0 && (
          <Alert
            type="info"
            showIcon
            message="Chưa có thiết bị được xác minh. Nhờ Supervisor hoặc Administrator kiểm tra thiết bị với người yêu cầu."
          />
        )}
        {mode === 'technician' && active?.status === 'APPROVED' && (
          <Space direction="vertical" size="small" style={{ width: '100%' }}>
            <Alert
              type="success"
              showIcon
              message="Người yêu cầu đã chấp thuận phiên hỗ trợ trên SmartDesk Remote Agent."
              description={transitionBlockReason ?? 'Bấm Bắt đầu phiên để mở bảng kết nối trực tiếp.'}
            />
            <Button
              type="primary"
              disabled={Boolean(transitionBlockReason)}
              loading={busy}
              onClick={() =>
                void act(
                  () => startRemoteSession(active.id),
                  'Đã bắt đầu phiên hỗ trợ.',
                )
              }
            >
              Bắt đầu phiên
            </Button>
          </Space>
        )}
        {active?.status === 'REQUESTED' && mode !== 'requester' && (
          <Alert
            type="info"
            showIcon
            message="Đang chờ người yêu cầu chấp thuận."
          />
        )}
        {canShare && mode === 'technician' && (
          <WebLiveRemoteConsole
            key={active.id}
            sessionId={active.id}
            mode={mode}
            deviceLabel={active.deviceLabel}
            onEnd={() => {
              if (mode === 'technician' && active.status === 'IN_PROGRESS')
                setFinishOpen(true);
              else
                void act(
                  () =>
                    cancelRemoteSession(
                      active.id,
                      'Kết thúc theo yêu cầu của người tham gia',
                    ),
                  'Đã hủy phiên hỗ trợ.',
                );
            }}
          />
        )}
        {active && (!canShare || mode === 'supervisor') && (
          <Space wrap>
            {mode === 'supervisor' ? (
              <Button
                danger
                disabled={busy}
                onClick={() => {
                  setSupervisorCancelReason('');
                  setSupervisorCancelOpen(true);
                }}
              >
                Hủy phiên
              </Button>
            ) : (
              <Popconfirm
                title="Hủy phiên hỗ trợ từ xa đang mở?"
                description="Phiên sẽ chuyển sang trạng thái Đã hủy và ghi vào lịch sử Ticket."
                okText="Hủy phiên"
                cancelText="Đóng"
                okButtonProps={{ danger: true }}
                onConfirm={() =>
                  void act(
                    () =>
                      cancelRemoteSession(
                        active.id,
                        'Kết thúc theo yêu cầu của người tham gia',
                      ),
                    'Đã hủy phiên hỗ trợ.',
                  )
                }
              >
                <Button danger disabled={busy}>
                  Hủy phiên
                </Button>
              </Popconfirm>
            )}
          </Space>
        )}
        {!active && context.sessions[0] && (
          <Alert
            type="info"
            showIcon
            message={`Phiên gần nhất: ${statusLabel[context.sessions[0].status]}`}
          />
        )}
        {mode === 'supervisor' &&
          context.requesterDevices
            .filter(
              (device) =>
                device.active &&
                (device.verificationStatus === 'PENDING' ||
                  device.verificationStatus === 'REVOKED'),
            )
            .map((device) => (
              <Space key={device.id} wrap>
                <Typography.Text>
                  {device.label} ·{' '}
                  {device.verificationStatus === 'REVOKED'
                    ? 'Đã thu hồi'
                    : 'Chưa xác minh'}
                </Typography.Text>
                <Button onClick={() => setVerifyId(device.id)}>
                  Xác minh trực tiếp
                </Button>
              </Space>
            ))}
        {mode === 'supervisor' &&
          context.requesterDevices
            .filter((device) => device.verificationStatus === 'VERIFIED')
            .map((device) => (
              <Space key={device.id} wrap>
                <Typography.Text>
                  {device.label} · Đã xác minh
                </Typography.Text>
                <Button
                  size="small"
                  danger
                  onClick={() => {
                    setRevokeReason('');
                    setRevokeDeviceId(device.id);
                  }}
                >
                  Thu hồi xác minh
                </Button>
              </Space>
            ))}
      </Space>

      <Modal
        title="Đăng ký thiết bị cần hỗ trợ"
        open={deviceModalOpen}
        onCancel={() => setDeviceModalOpen(false)}
        footer={null}
        destroyOnHidden
      >
        <Alert
          style={{ marginBottom: 16 }}
          type="info"
          showIcon
          message="Tự đăng ký không chứng minh quyền sở hữu hoặc đã cài Remote Agent. Thiết bị cần được xác minh riêng."
        />
        <Form
          form={form}
          layout="vertical"
          onFinish={(values) =>
            void act(() => createMyDevice(values), 'Đã đăng ký thiết bị.').then(
              (ok) => {
                if (ok) {
                  setDeviceModalOpen(false);
                  form.resetFields();
                }
              },
            )
          }
        >
          <Form.Item
            name="label"
            label="Tên thiết bị"
            rules={[{ required: true, min: 2, max: 120 }]}
          >
            <Input placeholder="Ví dụ: Laptop làm việc" />
          </Form.Item>
          <Form.Item name="osName" label="Hệ điều hành">
            <Input placeholder="Windows 11" />
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={busy}>
            Đăng ký
          </Button>
        </Form>
      </Modal>
      <Modal
        title={
          active?.status === 'IN_PROGRESS'
            ? 'Hoàn tất phiên hỗ trợ'
            : 'Kết thúc phiên'
        }
        open={finishOpen}
        onCancel={() => setFinishOpen(false)}
        okText={active?.status === 'IN_PROGRESS' ? 'Hoàn tất' : 'Hủy phiên'}
        okButtonProps={{
          disabled:
            active?.status === 'IN_PROGRESS' && finishSummary.trim().length < 3,
          loading: busy,
        }}
        onOk={() => {
          if (!active) return;
          void act(
            () =>
              active.status === 'IN_PROGRESS'
                ? completeRemoteSession(active.id, finishSummary)
                : cancelRemoteSession(
                    active.id,
                    'Kết thúc theo yêu cầu của người tham gia',
                  ),
            'Đã kết thúc phiên hỗ trợ.',
          ).then((ok) => {
            if (ok) {
              setFinishOpen(false);
              setFinishSummary('');
            }
          });
        }}
      >
        {active?.status === 'IN_PROGRESS' ? (
          <Input.TextArea
            rows={4}
            value={finishSummary}
            onChange={(event) => setFinishSummary(event.target.value)}
            placeholder="Tóm tắt kết quả xử lý để đồng bộ vào Ticket"
          />
        ) : (
          <Typography.Text>Phiên sẽ được hủy trên máy chủ.</Typography.Text>
        )}
      </Modal>
      <Modal
        title="Xác minh thiết bị trực tiếp"
        open={Boolean(verifyId)}
        onCancel={() => setVerifyId(null)}
        okText="Xác minh"
        okButtonProps={{
          disabled: verifyReason.trim().length < 20,
          loading: busy,
        }}
        onOk={() => {
          if (!verifyId) return;
          void act(
            () =>
              verifyRemoteDevice(verifyId, {
                verificationStatus: 'VERIFIED',
                verificationMethod: 'IN_PERSON',
                reason: verifyReason,
              }),
            'Đã xác minh thiết bị.',
          ).then((ok) => {
            if (ok) {
              setVerifyId(null);
              setVerifyReason('');
            }
          });
        }}
      >
        <Alert
          type="warning"
          showIcon
          message="Chỉ xác minh sau khi đối chiếu người sử dụng và thiết bị trực tiếp. Việc này không xác nhận Remote Agent đã cài đặt."
        />
        <Input.TextArea
          style={{ marginTop: 12 }}
          rows={3}
          value={verifyReason}
          onChange={(event) => setVerifyReason(event.target.value)}
          placeholder="Ghi bằng chứng đối chiếu trực tiếp (ít nhất 20 ký tự)"
        />
      </Modal>
      <Modal
        title="Hủy phiên hỗ trợ từ xa (Supervisor)"
        open={supervisorCancelOpen}
        onCancel={() => setSupervisorCancelOpen(false)}
        okText="Xác nhận hủy"
        cancelText="Đóng"
        okButtonProps={{
          danger: true,
          disabled: supervisorCancelReason.trim().length < 3,
          loading: busy,
        }}
        onOk={() => {
          if (!active) return;
          void act(
            () => cancelRemoteSession(active.id, supervisorCancelReason.trim()),
            'Đã hủy phiên hỗ trợ.',
          ).then((ok) => {
            if (ok) {
              setSupervisorCancelOpen(false);
              setSupervisorCancelReason('');
            }
          });
        }}
      >
        <Input.TextArea
          rows={3}
          value={supervisorCancelReason}
          onChange={(event) => setSupervisorCancelReason(event.target.value)}
          placeholder="Nhập lý do hủy phiên để ghi nhận Audit Log (tối thiểu 3 ký tự)"
        />
      </Modal>
      <Modal
        title="Thu hồi xác minh thiết bị"
        open={Boolean(revokeDeviceId)}
        onCancel={() => setRevokeDeviceId(null)}
        okText="Thu hồi xác minh"
        cancelText="Hủy"
        okButtonProps={{
          danger: true,
          disabled: revokeReason.trim().length < 5,
          loading: busy,
        }}
        onOk={() => {
          if (!revokeDeviceId) return;
          void act(
            () =>
              verifyRemoteDevice(revokeDeviceId, {
                verificationStatus: 'REVOKED',
                reason: revokeReason.trim(),
              }),
            'Đã thu hồi xác minh thiết bị và hủy các phiên đang mở.',
          ).then((ok) => {
            if (ok) {
              setRevokeDeviceId(null);
              setRevokeReason('');
            }
          });
        }}
      >
        <Alert
          type="error"
          showIcon
          message="Thu hồi xác minh sẽ chuyển thiết bị sang REVOKED, hủy ngay mọi phiên hỗ trợ đang mở trên thiết bị này và ghi vào Audit Log."
        />
        <Input.TextArea
          style={{ marginTop: 12 }}
          rows={3}
          value={revokeReason}
          onChange={(event) => setRevokeReason(event.target.value)}
          placeholder="Ghi lý do thu hồi xác minh (tối thiểu 5 ký tự)"
        />
      </Modal>
    </Card>
  );
}
