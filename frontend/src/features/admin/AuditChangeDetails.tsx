import type { AdminAuditLogRecord } from '../../shared/api/types';
import { describeAuditChanges } from './auditPresentation';

export default function AuditChangeDetails({ record }: { record: AdminAuditLogRecord }) {
  const changes = describeAuditChanges(record.action, record.beforeJson, record.afterJson);
  return <div className="adm-audit-changes">
    {record.reason && <div><strong>Lý do:</strong> {record.reason}</div>}
    {changes.length > 0 && (
      <ul>{changes.map((change) => (
        <li key={change.label}><strong>{change.label}:</strong>{' '}
          {change.before === null ? (change.after || '—') : <>{change.before || '—'} → {change.after || '—'}</>}
        </li>
      ))}</ul>
    )}
    {(record.beforeJson !== null || record.afterJson !== null) && (
      <details open={changes.length === 0}>
        <summary>Xem dữ liệu JSON gốc</summary>
        {record.beforeJson !== null && <><strong>Trước</strong><pre>{record.beforeJson}</pre></>}
        {record.afterJson !== null && <><strong>Sau</strong><pre>{record.afterJson}</pre></>}
      </details>
    )}
  </div>;
}
