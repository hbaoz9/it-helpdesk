import { useEffect, useState } from 'react';
import { Alert, Button, Descriptions, Popconfirm, Select, Space, Spin, Tag } from 'antd';
import {
  confirmAssetDeviceLink,
  endAssetDeviceLink,
  getAssetDeviceLink,
  type AssetDeviceLinkView,
} from '../../shared/api/assets';

const endReasonText = {
  MANUAL: 'Đã hủy liên kết',
  ASSET_RETURNED: 'Tài sản đã thu hồi hoặc không còn thuộc lần bàn giao',
  DEVICE_DISABLED: 'Hồ sơ thiết bị đã bị vô hiệu hóa',
  VERIFICATION_LOST: 'Hồ sơ thiết bị không còn được xác minh',
  DEVICE_ELIGIBILITY_CHANGED: 'Thiết bị từng mất điều kiện sau khi xác nhận liên kết',
};

export default function AssetDeviceLinkPanel({ assetId }: { assetId: string }) {
  const [data, setData] = useState<AssetDeviceLinkView | null>(null);
  const [selected, setSelected] = useState<string>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    getAssetDeviceLink(assetId, request.signal).then((view) => {
      if (!request.signal.aborted) setData(view);
    }).catch(() => {
      if (!request.signal.aborted) setError('Không tải được liên kết thiết bị.');
    }).finally(() => {
      if (!request.signal.aborted) setLoading(false);
    });
    return () => request.abort();
  }, [assetId, revision]);

  function refresh() {
    setLoading(true);
    setError(null);
    setSelected(undefined);
    setRevision((value) => value + 1);
  }

  async function save(change: () => Promise<unknown>) {
    setSaving(true);
    setError(null);
    try {
      await change();
      refresh();
    } catch {
      setError('Không cập nhật được liên kết. Hãy làm mới để kiểm tra bàn giao và trạng thái xác minh của thiết bị.');
    } finally {
      setSaving(false);
    }
  }

  const link = data?.link;
  const linked = link?.status === 'LINKED';
  const assignmentId = data?.assignmentId;
  return <Space orientation="vertical" size={12} style={{ width: '100%' }}>
    <Alert type="info" showIcon title="Liên kết chỉ phục vụ quản lý tài sản. Không xác minh thiết bị, không cấp quyền hỗ trợ từ xa." />
    <Button onClick={refresh} disabled={loading || saving}>Làm mới</Button>
    {error && <Alert type="error" showIcon title={error} />}
    {loading && <Spin />}
    {!loading && data && <>
      <Descriptions column={1} bordered size="small">
        <Descriptions.Item label="Trạng thái"><Tag color={linked ? 'green' : undefined}>
          {linked ? 'Đã liên kết' : link ? 'Liên kết đã kết thúc' : 'Chưa liên kết'}
        </Tag></Descriptions.Item>
        {link && <>
          <Descriptions.Item label="Hồ sơ UserDevice">{link.device.label}</Descriptions.Item>
          <Descriptions.Item label="Người xác nhận">{link.confirmedBy.fullName}</Descriptions.Item>
          <Descriptions.Item label="Xác nhận lúc">{new Date(link.confirmedAt).toLocaleString('vi-VN')}</Descriptions.Item>
          {link.endReason && <Descriptions.Item label="Lý do kết thúc">{endReasonText[link.endReason]}</Descriptions.Item>}
          {link.endedAt && <Descriptions.Item label="Ghi nhận kết thúc lúc">{new Date(link.endedAt).toLocaleString('vi-VN')}</Descriptions.Item>}
        </>}
      </Descriptions>
      {linked && link && <Popconfirm
        title="Hủy liên kết tài sản với hồ sơ thiết bị?"
        description="Không thay đổi xác minh thiết bị hoặc quyền hỗ trợ từ xa."
        okText="Hủy liên kết"
        cancelText="Quay lại"
        onConfirm={() => save(() => endAssetDeviceLink(assetId, link.id))}
      ><Button danger loading={saving}>Hủy liên kết</Button></Popconfirm>}
      {!linked && !assignmentId && <Alert type="info" title="Chỉ liên kết được khi tài sản có đúng một lần bàn giao đang hiệu lực." />}
      {!linked && assignmentId && data.candidates.length === 0 && <Alert type="info" title="Người nhận chưa có hồ sơ thiết bị đang hoạt động và đã xác minh." />}
      {!linked && assignmentId && data.candidates.length > 0 && <Space wrap>
        <Select
          aria-label="Chọn hồ sơ thiết bị"
          placeholder="Chọn hồ sơ thiết bị"
          showSearch={{ optionFilterProp: 'label' }}
          value={selected}
          onChange={setSelected}
          disabled={saving}
          style={{ minWidth: 230 }}
          options={data.candidates.map(({ id, label, osName }) => ({ value: id, label: osName ? `${label} · ${osName}` : label }))}
        />
        <Button type="primary" disabled={!selected} loading={saving} onClick={() => {
          if (selected) void save(() => confirmAssetDeviceLink(assetId, {
            assignmentId, userDeviceId: selected, expectedLinkId: link?.id ?? null,
          }));
        }}>Xác nhận liên kết</Button>
      </Space>}
    </>}
  </Space>;
}
