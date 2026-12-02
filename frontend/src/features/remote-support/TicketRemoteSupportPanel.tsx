import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Empty,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Spin,
  Tag,
  Typography,
  message,
} from 'antd';
import { DesktopOutlined, ReloadOutlined } from '@ant-design/icons';
import {
  approveRemoteSession,
  cancelRemoteSession,
  completeRemoteSession,
  createMyDevice,
  flagTicketRemoteSupport,
  getTicketRemoteSupportContext,
  rejectRemoteSession,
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
  const openTicket = [
    'NEW',
    'TRIAGED',
    'ASSIGNED',
    'IN_PROGRESS',
    'WAITING_REQUESTER',
  ].includes(ticketStatus);
  const canShare =
    active?.status === 'APPROVED' || active?.status === 'IN_PROGRESS';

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
        <Alert
          type="info"
          showIcon
          message="Quyền hỗ trợ và quyền chia sẻ màn hình là hai bước riêng. Người yêu cầu có thể dừng chia sẻ bất kỳ lúc nào."
        />

        {mode === 'requester' && (
          <>
            <Space wrap>
              <Button onClick={() => setDeviceModalOpen(true)}>
                Đăng ký thiết bị
              </Button>
              {!active && openTicket && context.requesterDevices.length > 0 && (
                <>
                  <Select
                    style={{ minWidth: 220 }}
                    value={deviceId}
                    onChange={setDeviceId}
                    options={context.requesterDevices
                      .filter((device) => device.active)
                      .map((device) => ({
                        value: device.id,
                        label: `${device.label} · ${device.verificationStatus === 'VERIFIED' ? 'Đã xác minh' : 'Chưa xác minh'}`,
                      }))}
                  />
                  <Button
                    disabled={!deviceId || busy}
                    onClick={() =>
                      void act(
                        () =>
                          flagTicketRemoteSupport(ticketId, {
                            remoteSupportRequested: true,
                            preferredDeviceId: deviceId,
                          }),
                        'Đã ghi nhận thiết bị cần hỗ trợ.',
                      )
                    }
                  >
                    Chọn thiết bị
                  </Button>
                </>
              )}
            </Space>
            {context.requesterDevices.length === 0 && (
              <Empty description="Chưa có thiết bị. Đăng ký thiết bị để bắt đầu hỗ trợ từ xa." />
            )}
            {active?.status === 'REQUESTED' && (
              <Alert
                type="warning"
                showIcon
                message={`${active.technician.fullName} đề nghị hỗ trợ thiết bị ${active.deviceLabel}`}
                description={
                  <Space wrap>
                    <Button
                      type="primary"
                      disabled={busy}
                      onClick={() =>
                        void act(
                          () => approveRemoteSession(active.id),
                          'Đã chấp thuận phiên hỗ trợ. Bạn vẫn cần tự cấp quyền chia sẻ màn hình.',
                        )
                      }
                    >
                      Chấp thuận
                    </Button>
                    <Button
                      disabled={busy}
                      onClick={() =>
                        void act(
                          () => rejectRemoteSession(active.id),
                          'Đã từ chối phiên hỗ trợ.',
                        )
                      }
                    >
                      Từ chối
                    </Button>
                  </Space>
                }
              />
            )}
          </>
        )}

        {mode === 'technician' && !active && openTicket && (
          <Space wrap>
            <Select
              style={{ minWidth: 240 }}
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
          </Space>
        )}
        {mode === 'technician' && !active && verified.length === 0 && (
          <Alert
            type="info"
            showIcon
            message="Chưa có thiết bị được xác minh. Nhờ Supervisor hoặc Administrator kiểm tra thiết bị với người yêu cầu."
          />
        )}
        {mode === 'technician' && active?.status === 'APPROVED' && (
          <Button
            type="primary"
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
        )}
        {active?.status === 'REQUESTED' && mode !== 'requester' && (
          <Alert
            type="info"
            showIcon
            message="Đang chờ người yêu cầu chấp thuận."
          />
        )}
        {canShare && mode !== 'supervisor' && (
          <WebLiveRemoteConsole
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
            <Button
              danger
              disabled={busy}
              onClick={() =>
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
              Hủy phiên
            </Button>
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
                device.active && device.verificationStatus === 'PENDING',
            )
            .map((device) => (
              <Space key={device.id} wrap>
                <Typography.Text>
                  {device.label} · Chưa xác minh
                </Typography.Text>
                <Button onClick={() => setVerifyId(device.id)}>
                  Xác minh trực tiếp
                </Button>
              </Space>
            ))}
        <Typography.Text type="secondary">
          Chưa hỗ trợ điều khiển trực tiếp – cần SmartDesk Remote Agent.
        </Typography.Text>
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
    </Card>
  );
}
