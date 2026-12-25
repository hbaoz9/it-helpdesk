import { InventoryOperationError, type InventoryFailureCode, type InventoryIpcResult } from '../shared/inventory-errors.js';
import { AgentApiError, AgentConnectionError } from './agent-api.js';

export async function inventoryIpcResult<T>(operation: 'prepare' | 'submit', run: () => T | Promise<T>): Promise<InventoryIpcResult<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    const code = inventoryFailureCode(error);
    if (code !== 'CANCELLED') {
      // Never log the original message, stack, payload or connection details.
      console.warn('[inventory]', { operation, code, status: error instanceof AgentApiError ? error.status : undefined });
    }
    return { ok: false, code };
  }
}

export function inventoryFailureCode(error: unknown): InventoryFailureCode {
  if (error instanceof InventoryOperationError) return error.code;
  if (error instanceof AgentConnectionError) return 'CONNECTION';
  if (error instanceof Error && error.name === 'AbortError') return 'CANCELLED';
  if (!(error instanceof AgentApiError)) return 'UNKNOWN';
  if (error.status === 401) return 'SESSION_EXPIRED';
  if (error.status === 403 && error.message === 'Inventory requires HTTPS outside loopback.') return 'HTTPS_REQUIRED';
  if (error.status === 404 && error.message === 'Không tìm thấy thiết bị.') return 'DEVICE_UNAVAILABLE';
  if (error.status !== 409) return 'UNKNOWN';
  // This API supplies status and message, but no domain-specific error code.
  switch (error.message) {
    case 'Thiết bị chưa có liên kết tài sản hợp lệ.': return 'ASSET_NOT_LINKED';
    case 'Liên kết tài sản đã thay đổi hoặc không còn hiệu lực.':
    case 'Liên kết tài sản đã thay đổi.': return 'LINK_CHANGED';
    case 'Đã có cấu hình mới. Hãy đọc lại.': return 'PREVIEW_INVALID';
    default: return 'UNKNOWN';
  }
}
