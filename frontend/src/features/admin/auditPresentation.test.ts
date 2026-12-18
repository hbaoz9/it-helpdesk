import { describe, expect, it } from 'vitest';
import { auditActionLabel, auditEntityLabel, describeAuditChanges } from './auditPresentation';

describe('audit presentation', () => {
  it('shows only changed supported fields and never summarizes unrelated fields', () => {
    expect(describeAuditChanges('USER_UPDATED',
      '{"active":true,"roles":["ADMIN","REQUESTER"],"extra":"old"}',
      '{"active":false,"roles":["REQUESTER","ADMIN"],"passwordChanged":true,"extra":"new"}')).toEqual([
      { label: 'Hoạt động', before: 'Có', after: 'Không' },
      { label: 'Đã đổi mật khẩu', before: null, after: 'Có' },
    ]);
  });
  it('shows SLA targets without converting or truncating original values', () => {
    expect(describeAuditChanges('SLA_POLICY_UPDATED', '{"resolutionMinutes":120}', '{"resolutionMinutes":240}'))
      .toEqual([{ label: 'Mục tiêu giải quyết (phút)', before: '120', after: '240' }]);
  });
  it('leaves unsupported actions and malformed snapshots to the raw fallback', () => {
    expect(describeAuditChanges('OTHER', '{}', '{"active":true}')).toEqual([]);
    expect(describeAuditChanges('USER_UPDATED', 'broken', '{"active":true}')).toEqual([]);
    expect(auditActionLabel('OTHER')).toBe('OTHER');
    expect(auditEntityLabel('USER')).toBe('Tài khoản');
  });
});
