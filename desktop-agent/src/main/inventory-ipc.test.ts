import type { Session } from 'electron';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentApiClient, AgentApiError, AgentConnectionError } from './agent-api.js';
import { inventoryIpcResult } from './inventory-ipc.js';
import { InventoryOperationError, inventoryFailureMessage } from '../shared/inventory-errors.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('inventory IPC failures', () => {
  it.each([
    [new AgentApiError('Thiết bị chưa có liên kết tài sản hợp lệ.', 409), 'ASSET_NOT_LINKED'],
    [new AgentApiError('Liên kết tài sản đã thay đổi hoặc không còn hiệu lực.', 409), 'LINK_CHANGED'],
    [new AgentApiError('Đã có cấu hình mới. Hãy đọc lại.', 409), 'PREVIEW_INVALID'],
    [new AgentApiError('Unauthorized', 401), 'SESSION_EXPIRED'],
    [new AgentApiError('Forbidden', 403), 'UNKNOWN'],
    [new AgentApiError('Different conflict', 409), 'UNKNOWN'],
    [new InventoryOperationError('DEVICE_UNVERIFIED'), 'DEVICE_UNVERIFIED'],
    [new AgentConnectionError('Connection evidence'), 'CONNECTION'],
  ])('serializes only the supported code for %s', async (error, code) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await inventoryIpcResult('prepare', () => Promise.reject(error))).toEqual({ ok: false, code });
  });

  it('keeps technical messages out of the UI and diagnostics', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await inventoryIpcResult('prepare', () => { throw new DOMException('detail', 'AbortError'); }))
      .toEqual({ ok: false, code: 'CANCELLED' });
    expect(warn).not.toHaveBeenCalled();
    expect(await inventoryIpcResult('submit', () => { throw new AgentApiError('private payload', 500); }))
      .toEqual({ ok: false, code: 'UNKNOWN' });
    expect(warn).toHaveBeenCalledWith('[inventory]', { operation: 'submit', code: 'UNKNOWN', status: 500 });
    expect(inventoryFailureMessage(new Error('ASSET_NOT_LINKED'), 'prepare')).toContain('nhờ quản trị viên');
    expect(inventoryFailureMessage(new Error("Error invoking remote method 'agent:inventory-prepare': raw stack"), 'prepare'))
      .toBe('Không thể đọc cấu hình thiết bị. Hãy thử lại; nếu lỗi tiếp diễn, liên hệ bộ phận IT.');
    expect(inventoryFailureMessage(new Error('CANCELLED'), 'prepare')).toBeNull();
    expect(await inventoryIpcResult('prepare', () => ({ id: 'preview' })))
      .toEqual({ ok: true, value: { id: 'preview' } });
  });

  it('distinguishes a transport failure from redirect and TLS errors without relaxing either check', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const cookieSession = { cookies: { get: vi.fn(async () => []) } } as unknown as Session;
    const api = new AgentApiClient('http://localhost:3000', cookieSession);
    const call = () => inventoryIpcResult('prepare', () => api.inventoryTarget('device', new AbortController().signal));
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }));
    expect(await call()).toEqual({ ok: false, code: 'CONNECTION' });
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed', { cause: { code: 'CERT_HAS_EXPIRED' } }));
    expect(await call()).toEqual({ ok: false, code: 'UNKNOWN' });
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed', { cause: new Error('unexpected redirect') }));
    expect(await call()).toEqual({ ok: false, code: 'UNKNOWN' });
    expect(fetchMock).toHaveBeenCalledWith(expect.any(URL), expect.objectContaining({ redirect: 'error' }));
  });
});
