import { useEffect, useState } from 'react';
import { ClockCircleOutlined, WarningOutlined } from '@ant-design/icons';
import { Alert, Descriptions, Space, Spin, Tag, Typography } from 'antd';
import { apiRequest } from '../../shared/api/client';
import type { HardwareSnapshotRecord } from '../../shared/api/types';
import { getHardwareAttention } from './hardwareAttention';

const missing = 'Không có dữ liệu';

function formatSize(value: string | null) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return missing;
  const amount = Number(value) / 1024 ** 3;
  if (!Number.isFinite(amount)) return missing;
  if (amount > 0 && amount < 0.005) return '<0,01 GiB';
  return `${amount.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} GiB`;
}

export function HardwareSnapshot({ snapshot, showHostname = false, attention = null }: {
  snapshot: HardwareSnapshotRecord | null;
  showHostname?: boolean;
  attention?: ReturnType<typeof getHardwareAttention>;
}) {
  return <section style={{ marginTop: 16 }}>
    <Typography.Title level={5}>Thông tin Agent ghi nhận</Typography.Title>
    {!snapshot ? <Typography.Text type="secondary">Chưa có cấu hình đã đồng bộ trong phạm vi này.</Typography.Text> :
      <Descriptions bordered column={1} size="small">
        <Descriptions.Item label="Đồng bộ gần nhất">
          <Space wrap>
            {new Date(snapshot.receivedAt).toLocaleString('vi-VN')}
            {attention === 'stale' && <Tag color="gold" icon={<ClockCircleOutlined />}>Dữ liệu đã cũ</Tag>}
          </Space>
        </Descriptions.Item>
        {showHostname && Object.hasOwn(snapshot, 'hostname') && <Descriptions.Item label="Tên máy">{snapshot.hostname ?? missing}</Descriptions.Item>}
        <Descriptions.Item label="Hệ điều hành">{snapshot.osName ?? missing}</Descriptions.Item>
        <Descriptions.Item label="Phiên bản hệ điều hành">{snapshot.osVersion ?? missing}</Descriptions.Item>
        <Descriptions.Item label="CPU">{snapshot.cpuModel ?? missing}</Descriptions.Item>
        <Descriptions.Item label="Bộ xử lý logic">{snapshot.logicalCpus ?? missing}</Descriptions.Item>
        <Descriptions.Item label="RAM">{formatSize(snapshot.ramBytes)}</Descriptions.Item>
        <Descriptions.Item label="Dung lượng phân vùng Windows">{formatSize(snapshot.capacityBytes)}</Descriptions.Item>
        <Descriptions.Item label="Còn trống trên phân vùng Windows">
          <Space wrap>
            {formatSize(snapshot.freeBytes)}
            {attention === 'low-disk' && <Tag color="orange" icon={<WarningOutlined />}>Ổ Windows sắp đầy</Tag>}
          </Space>
        </Descriptions.Item>
        <Descriptions.Item label="Nhà sản xuất">{snapshot.manufacturer ?? missing}</Descriptions.Item>
        <Descriptions.Item label="Model">{snapshot.model ?? missing}</Descriptions.Item>
      </Descriptions>}
  </section>;
}

export function AssetHardwarePanel({ assetId }: { assetId: string }) {
  const [result, setResult] = useState<{
    id: string;
    snapshot: HardwareSnapshotRecord | null;
    attention?: ReturnType<typeof getHardwareAttention>;
    error?: string;
  }>();
  useEffect(() => {
    const request = new AbortController();
    void apiRequest<{ snapshot: HardwareSnapshotRecord | null }>(
      `/inventory/assets/${encodeURIComponent(assetId)}/snapshot`, { signal: request.signal },
    ).then(({ snapshot }) => {
      if (!request.signal.aborted) {
        setResult({ id: assetId, snapshot, attention: getHardwareAttention(snapshot, Date.now()) });
      }
    }).catch((error: unknown) => {
      if (!request.signal.aborted) setResult({ id: assetId, snapshot: null,
        error: error instanceof Error ? error.message : 'Vui lòng thử lại.' });
    });
    return () => request.abort();
  }, [assetId]);
  if (result?.id !== assetId) return <Spin size="small" aria-label="Đang tải cấu hình phần cứng" />;
  if (result.error) return <Alert type="warning" showIcon title="Không tải được cấu hình Agent" description={result.error} />;
  return <HardwareSnapshot snapshot={result.snapshot} showHostname attention={result.attention} />;
}
