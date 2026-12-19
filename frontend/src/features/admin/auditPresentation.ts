import { assetDeviceActionLabels, isAssetDeviceAction } from '../assets/assetDeviceActivity';

const actions: Record<string, string> = {
  ...assetDeviceActionLabels,
  USER_CREATED: 'Cấp tài khoản', USER_UPDATED: 'Cập nhật tài khoản',
  CATEGORY_CREATED: 'Tạo danh mục', CATEGORY_UPDATED: 'Cập nhật danh mục',
  SLA_POLICY_UPDATED: 'Điều chỉnh chính sách SLA', ADMIN_DEVICE_UPDATED: 'Cập nhật thiết bị',
  DEVICE_REGISTERED: 'Đăng ký thiết bị', DEVICE_UPDATED: 'Cập nhật hồ sơ thiết bị',
  DEVICE_VERIFICATION_UPDATED: 'Cập nhật xác minh thiết bị',
  REMOTE_SESSION_REQUESTED: 'Đề nghị hỗ trợ từ xa', REMOTE_SESSION_APPROVED: 'Chấp thuận hỗ trợ từ xa',
  REMOTE_SESSION_REJECTED: 'Từ chối hỗ trợ từ xa', REMOTE_SESSION_STARTED: 'Bắt đầu hỗ trợ từ xa',
  REMOTE_SESSION_COMPLETED: 'Hoàn thành hỗ trợ từ xa', REMOTE_SESSION_CANCELLED: 'Hủy phiên hỗ trợ',
  REMOTE_SESSION_EXPIRED: 'Phiên hỗ trợ hết hạn',
};

const entities: Record<string, string> = {
  ASSET_DEVICE_LINK: 'Liên kết thiết bị với tài sản',
  USER: 'Tài khoản', CATEGORY: 'Danh mục', SLA_POLICY: 'Chính sách SLA',
  USER_DEVICE: 'Thiết bị hỗ trợ', REMOTE_SUPPORT_SESSION: 'Phiên hỗ trợ từ xa', TICKET: 'Yêu cầu',
};

const userFields = ['fullName', 'email', 'active', 'roles'];
const categoryFields = ['name', 'active'];

const supported: Record<string, string[]> = {
  USER_CREATED: userFields,
  USER_UPDATED: [...userFields, 'passwordChanged', 'cancelledRemoteSessions'],
  CATEGORY_CREATED: categoryFields,
  CATEGORY_UPDATED: categoryFields,
  SLA_POLICY_UPDATED: ['priority', 'responseMinutes', 'resolutionMinutes', 'revision'],
  ADMIN_DEVICE_UPDATED: ['label', 'active', 'verificationStatus', 'verificationMethod', 'observedInPerson', 'cancelledActiveSessions'],
  ASSET_DEVICE_LINK_CONFIRMED: ['assetId', 'userDeviceId'],
  ASSET_DEVICE_LINK_ENDED: ['assetId', 'userDeviceId', 'endedAt'],
  ASSET_HARDWARE_SYNCED: ['revision', 'consentVersion'],
};

const labels: Record<string, string> = {
  fullName: 'Họ và tên', email: 'Email', active: 'Hoạt động', roles: 'Vai trò',
  passwordChanged: 'Đã đổi mật khẩu', cancelledRemoteSessions: 'Phiên hỗ trợ đã thu hồi',
  name: 'Tên danh mục', priority: 'Ưu tiên', responseMinutes: 'Mục tiêu phản hồi (phút)',
  resolutionMinutes: 'Mục tiêu giải quyết (phút)', revision: 'Phiên bản chính sách',
  label: 'Tên thiết bị', verificationStatus: 'Xác minh', verificationMethod: 'Cách xác minh',
  observedInPerson: 'Đã kiểm tra trực tiếp', cancelledActiveSessions: 'Phiên đang mở đã hủy',
};

const enumLabels: Record<string, string> = {
  REQUESTER: 'Người yêu cầu', TECHNICIAN: 'Kỹ thuật viên', SUPERVISOR: 'Điều phối viên', ADMIN: 'Quản trị viên',
  PENDING: 'Chờ xác minh', VERIFIED: 'Đã xác minh', REVOKED: 'Đã thu hồi', IN_PERSON: 'Đối chiếu trực tiếp',
};

const deviceEventFields: Record<string, string> = {
  assetId: 'Mã định danh tài sản',
  userDeviceId: 'Mã định danh thiết bị',
  endedAt: 'Thời điểm hủy liên kết',
  revision: 'Bản đồng bộ',
  consentVersion: 'Phiên bản đồng ý',
};

const endReasons: Record<string, string> = {
  MANUAL: 'Hủy liên kết thủ công',
  ASSET_RETURNED: 'Tài sản đã được thu hồi',
  DEVICE_DISABLED: 'Thiết bị đã bị vô hiệu hóa',
  VERIFICATION_LOST: 'Thiết bị không còn được xác minh',
  DEVICE_ELIGIBILITY_CHANGED: 'Điều kiện liên kết của thiết bị đã thay đổi',
};

export function assetDeviceEndReason(reason: string | null) {
  return reason && Object.hasOwn(endReasons, reason) ? endReasons[reason] : null;
}

export function isAssetAuditId(value: unknown): value is string {
  return typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value);
}

function formatDeviceEventField(field: string, value: unknown): string | null {
  if (field === 'assetId' || field === 'userDeviceId') return isAssetAuditId(value) ? value : null;
  if (field === 'endedAt') {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toLocaleString('vi-VN');
  }
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? String(value) : null;
}

export function auditActionLabel(action: string) { return Object.hasOwn(actions, action) ? actions[action] : action; }
export function auditEntityLabel(entity: string) { return Object.hasOwn(entities, entity) ? entities[entity] : entity; }

function readRecord(json: string | null): Record<string, unknown> | null {
  if (json === null) return {};
  try {
    const value: unknown = JSON.parse(json);
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function format(field: string, value: unknown): string | null {
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') {
    return ['verificationStatus', 'verificationMethod'].includes(field) && Object.hasOwn(enumLabels, value)
      ? enumLabels[value] : value;
  }
  if (field === 'roles' && Array.isArray(value) && value.every((role) => typeof role === 'string')) {
    return [...value].sort().map((role) => Object.hasOwn(enumLabels, role) ? enumLabels[role] : role).join(', ');
  }
  return null;
}

export function describeAuditChanges(action: string, beforeJson: string | null, afterJson: string | null) {
  if (!Object.hasOwn(supported, action)) return [];
  const before = readRecord(beforeJson);
  const after = readRecord(afterJson);
  if (!before || !after) return [];

  if (isAssetDeviceAction(action)) {
    return supported[action].flatMap((field) => {
      const value = formatDeviceEventField(field, after[field]);
      return value === null ? [] : [{ label: deviceEventFields[field], before: null, after: value }];
    });
  }

  return supported[action].flatMap((field) => {
    const previous = format(field, before[field]);
    const next = format(field, after[field]);
    return previous === next ? [] : [{ label: labels[field], before: previous, after: next }];
  });
}
