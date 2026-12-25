export const inventoryFailureMessages = {
  ASSET_NOT_LINKED: 'Thiết bị chưa có liên kết tài sản hợp lệ. Hãy nhờ quản trị viên liên kết thiết bị với tài sản đã cấp cho bạn, rồi đọc lại cấu hình.',
  LINK_CHANGED: 'Liên kết tài sản đã thay đổi hoặc không còn hiệu lực. Hãy kiểm tra lại liên kết với quản trị viên trước khi đồng bộ.',
  DEVICE_UNVERIFIED: 'Thiết bị chưa được xác minh. Hãy nhờ bộ phận IT xác minh thiết bị trước khi đọc cấu hình.',
  DEVICE_UNAVAILABLE: 'Thiết bị đang chọn không còn khả dụng. Hãy làm mới và chọn lại thiết bị.',
  SESSION_EXPIRED: 'Phiên đăng nhập không còn hiệu lực. Hãy đăng nhập lại SmartDesk.',
  CONNECTION: 'Không liên lạc được với SmartDesk. Hãy kiểm tra kết nối mạng và địa chỉ máy chủ rồi thử lại.',
  HTTPS_REQUIRED: 'Chỉ xem trên máy này. Để đồng bộ cấu hình, hãy kết nối SmartDesk bằng địa chỉ HTTPS.',
  INVALID_RESPONSE: 'Máy chủ chưa trả về thông tin liên kết tài sản hợp lệ. Hãy kiểm tra phiên bản SmartDesk hoặc liên hệ bộ phận IT.',
  PREVIEW_INVALID: 'Bản xem trước không còn hợp lệ. Hãy đọc lại cấu hình trước khi gửi.',
  CANCELLED: null,
} as const;

export type InventoryFailureCode = keyof typeof inventoryFailureMessages | 'UNKNOWN';

export type InventoryIpcResult<T> = { ok: true; value: T } | { ok: false; code: InventoryFailureCode };

export class InventoryOperationError extends Error {
  constructor(readonly code: InventoryFailureCode, message: string = code) {
    super(message);
  }
}

export function inventoryFailureMessage(error: unknown, operation: 'prepare' | 'submit'): string | null {
  // A sandboxed preload may only preserve Error.message across the bridge.
  const code = error instanceof Error ? error.message : '';
  if (Object.hasOwn(inventoryFailureMessages, code)) {
    return inventoryFailureMessages[code as keyof typeof inventoryFailureMessages];
  }
  return operation === 'prepare'
    ? 'Không thể đọc cấu hình thiết bị. Hãy thử lại; nếu lỗi tiếp diễn, liên hệ bộ phận IT.'
    : 'Không thể đồng bộ cấu hình thiết bị. Hãy thử lại; nếu lỗi tiếp diễn, liên hệ bộ phận IT.';
}
