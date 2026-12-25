import type { Session } from 'electron';
import { InventoryOperationError } from '../shared/inventory-errors.js';
import type {
  AgentDevice,
  AgentRemoteSession,
  AgentUser,
  LiveInputPayload,
  LiveSessionState,
  WebRtcSignal,
  WebRtcSignalPayload,
} from '../shared/contracts.js';

const SESSION_COOKIE = 'it_helpdesk_session';

function isPrivateIpv4(hostname: string): boolean {
  const octets = hostname.split('.').map(Number);
  if (
    octets.length !== 4 ||
    octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
  ) {
    return false;
  }

  const firstOctet = octets[0];
  const secondOctet = octets[1];
  return (
    firstOctet === 10 ||
    (firstOctet === 172 &&
      secondOctet !== undefined &&
      secondOctet >= 16 &&
      secondOctet <= 31) ||
    (firstOctet === 192 && secondOctet === 168)
  );
}

export class AgentApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'AgentApiError';
  }
}

export function isTerminalSessionError(error: unknown): boolean {
  return error instanceof AgentApiError && error.status === 409 && (
    error.code === 'REMOTE_SESSION_ENDED' ||
    /^Live web remote session is only available when status is APPROVED or IN_PROGRESS \(current: (CANCELLED|ENDED|REJECTED|COMPLETED)\)$/.test(error.message) ||
    /^Cannot cancel a session that is already (CANCELLED|ENDED|REJECTED|COMPLETED)$/.test(error.message)
  );
}

export class AgentConnectionError extends Error {}

const connectionErrorCodes = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH',
  'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET',
]);

function isConnectionFailure(error: unknown): boolean {
  const cause = error instanceof Error ? error.cause : null;
  return typeof cause === 'object' && cause !== null && 'code' in cause &&
    typeof cause.code === 'string' && connectionErrorCodes.has(cause.code);
}

import type { InventoryReceipt, InventorySubmission, InventoryTarget } from '../shared/hardware.js';

interface SessionListResult {
  sessions: AgentRemoteSession[];
}

interface LoginResult {
  user: AgentUser;
}

export function normalizeApiBaseUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error('Nhập địa chỉ Backend hợp lệ, ví dụ http://localhost:3000.');
  }

  const isLoopback =
    url.hostname === 'localhost' ||
    url.hostname === '127.0.0.1' ||
    url.hostname === '::1' ||
    url.hostname === '[::1]';
  const isInsecureLanAllowed =
    process.env.SMARTDESK_ALLOW_INSECURE_LAN === 'true' &&
    isPrivateIpv4(url.hostname);
  if (
    (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && (isLoopback || isInsecureLanAllowed))) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      'Chỉ dùng HTTPS; HTTP chỉ dùng được với localhost hoặc IP riêng khi bật SMARTDESK_ALLOW_INSECURE_LAN=true.',
    );
  }

  let path = url.pathname.replace(/\/+$/, '');
  if (!path.endsWith('/api/v1')) path = `${path}/api/v1`;
  url.pathname = path;
  return url.toString().replace(/\/+$/, '');
}

export class AgentApiClient {
  readonly baseUrl: string;

  constructor(
    baseUrl: string,
    private readonly cookieSession: Session,
  ) {
    this.baseUrl = normalizeApiBaseUrl(baseUrl);
  }

  async login(email: string, password: string): Promise<AgentUser> {
    const result = await this.request<LoginResult>(
      '/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ email, password, remember: false }),
      },
      8_000,
      true,
    );
    try {
      const authenticated = await this.currentUser();
      if (authenticated.id !== result.user.id) {
        throw new Error('Tài khoản đăng nhập không khớp với phiên máy chủ.');
      }
      return authenticated;
    } catch (error) {
      await this.clearSessionCookie();
      throw error;
    }
  }

  async currentUser(): Promise<AgentUser> {
    const result = await this.request<{ user: AgentUser }>('/auth/me');
    return result.user;
  }

  async logout(): Promise<void> {
    try {
      await this.request<{ success: boolean }>('/auth/logout', {
        method: 'POST',
      });
    } finally {
      await this.clearSessionCookie();
    }
  }

  async listDevices(): Promise<AgentDevice[]> {
    const result = await this.request<{ devices: AgentDevice[] }>(
      '/remote-support/devices/my',
    );
    return result.devices;
  }

  private requireInventoryTransport() {
    const url = new URL(this.baseUrl);
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
      throw new InventoryOperationError('HTTPS_REQUIRED');
    }
  }

  async inventoryTarget(deviceId: string, signal: AbortSignal): Promise<InventoryTarget> {
    this.requireInventoryTransport();
    const target = await this.request<Partial<InventoryTarget> | null>(
      `/inventory/devices/${encodeURIComponent(deviceId)}/target`, { signal, redirect: 'error' },
    );
    if (!target || typeof target.linkId !== 'string' || !target.linkId ||
        typeof target.assetTag !== 'string' || typeof target.assetName !== 'string' ||
        typeof target.revision !== 'number' || !Number.isSafeInteger(target.revision) || target.revision < 0 ||
        (target.lastSyncedAt !== null && typeof target.lastSyncedAt !== 'string')) {
      throw new InventoryOperationError('INVALID_RESPONSE');
    }
    return {
      linkId: target.linkId,
      assetTag: target.assetTag,
      assetName: target.assetName,
      revision: target.revision,
      lastSyncedAt: target.lastSyncedAt,
    };
  }

  submitInventory(deviceId: string, payload: InventorySubmission, signal: AbortSignal): Promise<InventoryReceipt> {
    this.requireInventoryTransport();
    return this.request(`/inventory/devices/${encodeURIComponent(deviceId)}/snapshot`, {
      method: 'POST', body: JSON.stringify(payload), signal, redirect: 'error',
    });
  }

  async listSessions(
    status: 'REQUESTED' | 'APPROVED' | 'IN_PROGRESS',
  ): Promise<AgentRemoteSession[]> {
    const query = new URLSearchParams({ status, limit: '100' });
    const result = await this.request<SessionListResult>(
      `/remote-support/sessions?${query.toString()}`,
    );
    return result.sessions;
  }

  async approveSession(sessionId: string): Promise<AgentRemoteSession> {
    const result = await this.request<{ session: AgentRemoteSession }>(
      `/remote-support/sessions/${encodeURIComponent(sessionId)}/approve`,
      { method: 'POST' },
    );
    return result.session;
  }

  async rejectSession(sessionId: string, reason: string): Promise<void> {
    await this.request<{ session: AgentRemoteSession }>(
      `/remote-support/sessions/${encodeURIComponent(sessionId)}/reject`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    );
  }

  async cancelSession(sessionId: string, reason: string): Promise<void> {
    await this.request<{ session: AgentRemoteSession }>(
      `/remote-support/sessions/${encodeURIComponent(sessionId)}/cancel`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    );
  }

  async getLiveState(
    sessionId: string,
    consumeInputs: boolean,
    signal?: AbortSignal,
  ): Promise<LiveSessionState> {
    const query = consumeInputs ? '?consumeInputs=true&includeFrame=false' : '?includeFrame=false';
    const result = await this.request<{ live: LiveSessionState }>(
      `/remote-support/sessions/${encodeURIComponent(sessionId)}/live${query}`,
      { signal },
      2_500,
    );
    return result.live;
  }

  async updateLiveSettings(
    sessionId: string,
    payload: { streaming?: boolean; remoteControlEnabled?: boolean },
    signal?: AbortSignal,
  ): Promise<LiveSessionState> {
    const result = await this.request<{ live: LiveSessionState }>(
      `/remote-support/sessions/${encodeURIComponent(sessionId)}/live-settings`,
      { method: 'PATCH', body: JSON.stringify(payload), signal },
      4_000,
    );
    return result.live;
  }

  async exchangeSignal(
    sessionId: string,
    payload: WebRtcSignalPayload,
    signal?: AbortSignal,
  ): Promise<WebRtcSignal> {
    const result = await this.request<{ webrtc: WebRtcSignal }>(
      `/remote-support/sessions/${encodeURIComponent(sessionId)}/webrtc-signal`,
      { method: 'POST', body: JSON.stringify(payload), signal },
    );
    return result.webrtc;
  }

  async pushFrame(
    sessionId: string,
    payload: { frameDataUrl: string; width: number; height: number },
    signal?: AbortSignal,
  ): Promise<void> {
    await this.request<{ ok: true; frameUpdatedAt: number }>(
      `/remote-support/sessions/${encodeURIComponent(sessionId)}/live-frame`,
      { method: 'POST', body: JSON.stringify(payload), signal },
      4_000,
    );
  }

  async sendInput(
    sessionId: string,
    payload: LiveInputPayload,
  ): Promise<void> {
    await this.request<{ event: { id: string } }>(
      `/remote-support/sessions/${encodeURIComponent(sessionId)}/live-input`,
      { method: 'POST', body: JSON.stringify(payload) },
      4_000,
    );
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    timeoutMs = 8_000,
    captureSessionCookie = false,
  ): Promise<T> {
    const headers = new Headers(init.headers);
    if (init.body !== undefined && !headers.has('content-type')) {
      headers.set('content-type', 'application/json');
    }

    const cookies = await this.cookieSession.cookies.get({
      url: `${this.baseUrl}/`,
      name: SESSION_COOKIE,
    });
    if (cookies.length > 0) {
      headers.set(
        'cookie',
        cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join('; '),
      );
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    let body: unknown;
    try {
      response = await fetch(new URL(path.replace(/^\//, ''), `${this.baseUrl}/`), {
        ...init,
        headers,
        signal: init.signal ? AbortSignal.any([controller.signal, init.signal]) : controller.signal,
      });
      body = await response.json().catch((error: unknown) => {
        if (controller.signal.aborted || init.signal?.aborted) throw error;
        return null;
      });
    } catch (error) {
      if (init.signal?.aborted) init.signal.throwIfAborted();
      if (controller.signal.aborted) {
        const TimeoutError = init.signal ? AgentConnectionError : Error;
        throw new TimeoutError('Backend không phản hồi đúng thời hạn.');
      }
      const message = error instanceof Error ? error.message : 'Không kết nối được Backend.';
      if (init.signal && isConnectionFailure(error)) throw new AgentConnectionError(message);
      throw new Error(message);
    } finally {
      clearTimeout(timeout);
    }

    if (captureSessionCookie && response.ok) {
      await this.storeSessionCookie(response.headers.get('set-cookie'));
    }

    if (!response.ok) {
      const message =
        body &&
        typeof body === 'object' &&
        'message' in body &&
        typeof body.message === 'string'
          ? body.message
          : `Backend trả về lỗi HTTP ${response.status}.`;
      const code = body && typeof body === 'object' && 'code' in body &&
        typeof body.code === 'string' ? body.code : undefined;
      throw new AgentApiError(message, response.status, code);
    }
    return body as T;
  }

  private async storeSessionCookie(setCookie: string | null): Promise<void> {
    if (!setCookie) {
      throw new Error('Backend không trả về cookie đăng nhập SmartDesk.');
    }

    const cookiePair = setCookie.split(';', 1)[0];
    const separator = cookiePair?.indexOf('=') ?? -1;
    if (
      !cookiePair ||
      separator < 1 ||
      cookiePair.slice(0, separator) !== SESSION_COOKIE
    ) {
      throw new Error('Backend trả về cookie đăng nhập không hợp lệ.');
    }

    const base = new URL(this.baseUrl);
    const maxAge = setCookie.match(/(?:^|;)\s*Max-Age=(\d+)/i)?.[1];
    await this.cookieSession.cookies.set({
      url: base.origin,
      name: SESSION_COOKIE,
      value: cookiePair.slice(separator + 1),
      path: '/api/v1',
      httpOnly: true,
      secure: base.protocol === 'https:',
      sameSite: 'lax',
      ...(maxAge
        ? { expirationDate: Date.now() / 1000 + Number(maxAge) }
        : {}),
    });
  }

  private async clearSessionCookie(): Promise<void> {
    const origin = new URL(this.baseUrl).origin;
    await this.cookieSession.cookies.remove(
      `${origin}/api/v1/`,
      SESSION_COOKIE,
    );
  }
}
