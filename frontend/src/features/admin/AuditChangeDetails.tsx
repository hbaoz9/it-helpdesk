import type { AdminAuditLogRecord } from '../../shared/api/types';
import { isAssetDeviceAction } from '../assets/assetDeviceActivity';
import { assetDeviceEndReason, describeAuditChanges, isAssetAuditId } from './auditPresentation';

export default function AuditChangeDetails({ record }: { record: AdminAuditLogRecord }) {
  const deviceEvent = isAssetDeviceAction(record.action);
  const deviceLink = deviceEvent && record.entityType === 'ASSET_DEVICE_LINK';
  const changes = deviceEvent && !deviceLink ? [] : describeAuditChanges(record.action, record.beforeJson, record.afterJson);
  let reason = record.reason;
  if (deviceEvent) {
    reason = deviceLink && record.action === 'ASSET_DEVICE_LINK_ENDED' ? assetDeviceEndReason(reason) : null;
  }
  return <div className="adm-audit-changes">
    {deviceLink && isAssetAuditId(record.entityId) && <div><strong>Mã liên kết:</strong> {record.entityId}</div>}
    {reason && <div><strong>Lý do:</strong> {reason}</div>}
    {deviceEvent && changes.length === 0 && <div>Không có chi tiết thay đổi để diễn giải.</div>}
    {changes.length > 0 && (
      <ul>{changes.map((change) => (
        <li key={change.label}><strong>{change.label}:</strong>{' '}
          {change.before === null ? (change.after || '—') : <>{change.before || '—'} → {change.after || '—'}</>}
        </li>
      ))}</ul>
    )}
    {(record.beforeJson !== null || record.afterJson !== null) && (
      <details open={!deviceEvent && changes.length === 0}>
        <summary>Xem dữ liệu JSON gốc</summary>
        {record.beforeJson !== null && <><strong>Trước</strong><pre>{record.beforeJson}</pre></>}
        {record.afterJson !== null && <><strong>Sau</strong><pre>{record.afterJson}</pre></>}
      </details>
    )}
  </div>;
}
