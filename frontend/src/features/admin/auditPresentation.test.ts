import { describe, expect, it } from 'vitest';
import { assetDeviceEndReason, auditActionLabel, auditEntityLabel, describeAuditChanges } from './auditPresentation';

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

  it('labels the three asset device actions and the actual link entity', () => {
    expect(auditActionLabel('ASSET_DEVICE_LINK_CONFIRMED')).toBe('Liên kết thiết bị với tài sản');
    expect(auditActionLabel('ASSET_DEVICE_LINK_ENDED')).toBe('Hủy liên kết thiết bị');
    expect(auditActionLabel('ASSET_HARDWARE_SYNCED')).toBe('Đồng bộ cấu hình phần cứng');
    expect(auditEntityLabel('ASSET_DEVICE_LINK')).toBe('Liên kết thiết bị với tài sản');
    expect(assetDeviceEndReason('ASSET_RETURNED')).toBe('Tài sản đã được thu hồi');
    expect(assetDeviceEndReason('unrecognized')).toBeNull();
  });

  it('does not infer an asset or previous revision from a sync or expose snapshot fields', () => {
    expect(describeAuditChanges('ASSET_HARDWARE_SYNCED', null,
      '{"revision":2,"consentVersion":1,"hostname":"private","cpuModel":"private","assetId":"other"}'))
      .toEqual([
        { label: 'Bản đồng bộ', before: null, after: '2' },
        { label: 'Phiên bản đồng ý', before: null, after: '1' },
      ]);
    expect(describeAuditChanges('ASSET_HARDWARE_SYNCED', null, '{"revision":"2","consentVersion":0}')).toEqual([]);
  });

  it('uses actual link identifiers and end times, with an empty summary for malformed data', () => {
    const assetId = '10000000-0000-4000-8000-000000000001';
    const userDeviceId = '10000000-0000-4000-8000-000000000002';
    const endedAt = '2026-12-19T04:30:00.000Z';
    const json = JSON.stringify({ assetId, userDeviceId, endedAt, assignmentId: 'private' });
    expect(describeAuditChanges('ASSET_DEVICE_LINK_CONFIRMED', null, json)).toEqual([
      { label: 'Mã định danh tài sản', before: null, after: assetId },
      { label: 'Mã định danh thiết bị', before: null, after: userDeviceId },
    ]);
    expect(describeAuditChanges('ASSET_DEVICE_LINK_ENDED', null, json).at(-1))
      .toEqual({ label: 'Thời điểm hủy liên kết', before: null, after: new Date(endedAt).toLocaleString('vi-VN') });
    expect(describeAuditChanges('ASSET_DEVICE_LINK_ENDED', null, '{"assetId":"invalid","endedAt":"unknown"}')).toEqual([]);
    expect(describeAuditChanges('ASSET_DEVICE_LINK_CONFIRMED', null, '{bad')).toEqual([]);
  });
});
