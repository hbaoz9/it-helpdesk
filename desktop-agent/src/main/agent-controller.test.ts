import type { Session } from 'electron';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentRemoteSession, AgentUser, LiveSessionState } from '../shared/contracts.js';
import { AgentApiClient, AgentApiError } from './agent-api.js';
import { AgentController } from './agent-controller.js';
import {
  RemoteInputExecutor,
  type NativeInputPort,
} from './remote-input-executor.js';

const user: AgentUser = {
  id: 'requester-1',
  email: 'requester@helpdesk.local',
  fullName: 'Requester',
  roles: ['REQUESTER'],
};

function getInputUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

class NoOpInputPort implements NativeInputPort {
  async move(): Promise<void> {}
  async click(): Promise<void> {}
  async scroll(): Promise<void> {}
  async pressKey(): Promise<void> {}
  async releaseKey(): Promise<void> {}
  async typeText(): Promise<void> {}
}

describe('AgentController login cleanup', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('cleans up on a terminal signaling conflict and cannot enable control from a late grant', async () => {
    vi.useFakeTimers();
    const active = { id: 'session-1', deviceId: 'device-1', status: 'IN_PROGRESS' } as AgentRemoteSession;
    const streaming = { sessionId: active.id, streaming: true, remoteControlEnabled: false } as LiveSessionState;
    vi.spyOn(AgentApiClient.prototype, 'login').mockResolvedValue(user);
    vi.spyOn(AgentApiClient.prototype, 'logout').mockResolvedValue();
    vi.spyOn(AgentApiClient.prototype, 'listDevices').mockResolvedValue([
      { id: active.deviceId, label: 'Device', osName: null, active: true, verificationStatus: 'VERIFIED' },
    ]);
    vi.spyOn(AgentApiClient.prototype, 'listSessions')
      .mockImplementation(async (status) => status === 'IN_PROGRESS' ? [active] : []);
    const earlierPoll = Promise.withResolvers<LiveSessionState>();
    const getLiveState = vi.spyOn(AgentApiClient.prototype, 'getLiveState')
      .mockReturnValueOnce(earlierPoll.promise).mockResolvedValue(streaming);
    const grant = Promise.withResolvers<LiveSessionState>();
    vi.spyOn(AgentApiClient.prototype, 'updateLiveSettings')
      .mockImplementation(async (_, payload) => payload.remoteControlEnabled ? grant.promise : streaming);
    const exchange = vi.spyOn(AgentApiClient.prototype, 'exchangeSignal');
    const executor = new RemoteInputExecutor(new NoOpInputPort());
    const enable = vi.spyOn(executor, 'enable');
    const stop = vi.fn();
    const controller = new AgentController({} as Session, executor, () => {}, stop);
    await controller.login({ apiBaseUrl: 'http://localhost:3000', email: user.email, password: 'fixture' });
    try {
      await controller.refresh();
      await vi.advanceTimersByTimeAsync(0);
      expect(getLiveState).toHaveBeenCalledOnce();
      await controller.prepareScreenShare('source', { x: 0, y: 0, width: 1280, height: 720, scaleFactor: 1 });
      earlierPoll.resolve({ ...streaming, streaming: false });
      await vi.advanceTimersByTimeAsync(0);
      expect(controller.canCaptureScreen()).toBe(true);
      await controller.confirmScreenShare();
      const granting = controller.setRemoteControl(true);
      exchange.mockRejectedValueOnce(new AgentApiError('Unauthorized', 403));
      await expect(controller.exchangeSignal(active.id, {})).rejects.toThrow('Unauthorized');
      expect(controller.getSnapshot().localScreenSharing).toBe(true);
      exchange.mockRejectedValueOnce(new AgentApiError(
        'Live web remote session is only available when status is APPROVED or IN_PROGRESS (current: CANCELLED)', 409,
      ));
      await expect(controller.exchangeSignal(active.id, {})).rejects.toThrow('CANCELLED');
      grant.resolve({ ...streaming, remoteControlEnabled: true });
      await granting;
      expect(enable).not.toHaveBeenCalled();
      expect(exchange.mock.calls[1]?.[2]?.aborted).toBe(true);
      expect(stop).toHaveBeenCalledWith('Phiên hỗ trợ đã kết thúc.');
      expect(controller.getSnapshot()).toMatchObject({
        activeSession: null, live: null, localScreenSharing: false, localRemoteControl: false, error: null,
      });
    } finally {
      await controller.logout();
    }
  });

  it('distinguishes an unsigned session and an owned unverified device without calling inventory', async () => {
    const cookieSession = { cookies: { get: vi.fn(async () => []), set: vi.fn(), remove: vi.fn() } } as unknown as Session;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(getInputUrl(input)).pathname;
      if (path.endsWith('/auth/login')) {
        return Response.json({ user }, { headers: { 'set-cookie': 'it_helpdesk_session=fixture; Path=/api/v1' } });
      }
      if (path.endsWith('/auth/me')) return Response.json({ user });
      if (path.endsWith('/remote-support/devices/my')) return Response.json({ devices: [
        { id: 'verified', label: 'Verified', osName: null, active: true, verificationStatus: 'VERIFIED' },
        { id: 'pending', label: 'Pending', osName: null, active: true, verificationStatus: 'PENDING' },
      ] });
      return Response.json({ sessions: [] });
    });
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AgentController(cookieSession, new RemoteInputExecutor(new NoOpInputPort()), () => {}, () => {});
    expect(() => controller.prepareInventory('verified', false)).toThrow('SESSION_EXPIRED');
    try {
      await controller.login({ apiBaseUrl: 'http://localhost:3000/api/v1', email: user.email, password: 'fixture' });
      expect(() => controller.prepareInventory('pending', false)).toThrow('DEVICE_UNVERIFIED');
      expect(() => controller.prepareInventory('other', false)).toThrow('DEVICE_UNAVAILABLE');
      expect(fetchMock.mock.calls.some(([input]) => getInputUrl(input).includes('/inventory/'))).toBe(false);
    } finally {
      await controller.logout();
    }
  });

  it('clears the authenticated session and leaves the Agent logged out when devices cannot load', async () => {
    let cookieValue: string | null = null;
    const cookieRemove = vi.fn(async () => {
      cookieValue = null;
    });
    const cookieSession = {
      cookies: {
        get: vi.fn(async () =>
          cookieValue
            ? [{ name: 'it_helpdesk_session', value: cookieValue }]
            : [],
        ),
        set: vi.fn(async (cookie: { value: string }) => {
          cookieValue = cookie.value;
        }),
        remove: cookieRemove,
      },
    } as unknown as Session;

    const fetchMock = vi.fn(
      async (input: RequestInfo | URL): Promise<Response> => {
        const path = new URL(getInputUrl(input)).pathname;
        if (path.endsWith('/auth/login')) {
          return new Response(JSON.stringify({ user }), {
            headers: {
              'content-type': 'application/json',
              'set-cookie':
                'it_helpdesk_session=session-token; Path=/api/v1; HttpOnly; SameSite=Lax',
            },
          });
        }
        if (path.endsWith('/auth/me')) {
          return new Response(JSON.stringify({ user }), {
            headers: { 'content-type': 'application/json' },
          });
        }
        if (path.endsWith('/remote-support/devices/my')) {
          return new Response(JSON.stringify({ message: 'Unavailable' }), {
            status: 503,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ success: true }), {
          headers: { 'content-type': 'application/json' },
        });
      },
    );
    vi.stubGlobal('fetch', fetchMock);

    const controller = new AgentController(
      cookieSession,
      new RemoteInputExecutor(new NoOpInputPort()),
      () => {},
      () => {},
    );

    await expect(
      controller.login({
        apiBaseUrl: 'http://localhost:3000/api/v1',
        email: user.email,
        password: 'password',
      }),
    ).rejects.toThrow('Unavailable');

    expect(controller.getSnapshot().user).toBeNull();
    expect(cookieRemove).toHaveBeenCalledOnce();
    expect(
      fetchMock.mock.calls.some(([input]) =>
        getInputUrl(input).endsWith('/auth/logout'),
      ),
    ).toBe(true);
  });

  it('cancels an active Backend session before logout even when screen sharing was not started', async () => {
    let cookieValue: string | null = null;
    const cookieSession = {
      cookies: {
        get: vi.fn(async () =>
          cookieValue ? [{ name: 'it_helpdesk_session', value: cookieValue }] : [],
        ),
        set: vi.fn(async (cookie: { value: string }) => {
          cookieValue = cookie.value;
        }),
        remove: vi.fn(async () => {
          cookieValue = null;
        }),
      },
    } as unknown as Session;
    const device = {
      id: 'device-1',
      label: 'Laptop 01',
      osName: 'Windows 11 Pro',
      verificationStatus: 'VERIFIED',
      active: true,
    } as const;
    const session = {
      id: 'session-1',
      ticketId: 'ticket-1',
      ticketCode: 'SD-001',
      ticketTitle: 'Không thể đăng nhập',
      deviceId: device.id,
      deviceLabel: device.label,
      deviceOsName: device.osName,
      status: 'IN_PROGRESS',
      requestNote: null,
      requestedAt: new Date().toISOString(),
      approvalExpiresAt: null,
      requester: { id: user.id, fullName: user.fullName },
      technician: { id: 'tech-1', fullName: 'Technician' },
    } as const;
    const fetchMock = vi.fn(async (input: RequestInfo | URL): Promise<Response> => {
      const url = new URL(getInputUrl(input));
      if (url.pathname.endsWith('/auth/login')) {
        return new Response(JSON.stringify({ user }), { headers: { 'set-cookie': 'it_helpdesk_session=session-token' } });
      }
      if (url.pathname.endsWith('/auth/me')) return new Response(JSON.stringify({ user }));
      if (url.pathname.endsWith('/remote-support/devices/my')) return new Response(JSON.stringify({ devices: [device] }));
      if (url.pathname.endsWith('/remote-support/sessions') && url.searchParams.get('status') === 'IN_PROGRESS') {
        return new Response(JSON.stringify({ sessions: [session] }));
      }
      if (url.pathname.endsWith('/remote-support/sessions/session-1/cancel')) {
        return new Response(JSON.stringify({ session: { ...session, status: 'CANCELLED' } }));
      }
      return new Response(JSON.stringify({ success: true }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const controller = new AgentController(
      cookieSession,
      new RemoteInputExecutor(new NoOpInputPort()),
      () => {},
      () => {},
    );
    await controller.login({ apiBaseUrl: 'http://localhost:3000/api/v1', email: user.email, password: 'password' });
    await controller.refresh();
    await controller.logout();

    const cancelCall = fetchMock.mock.calls.find(([input]) => getInputUrl(input).endsWith('/remote-support/sessions/session-1/cancel'));
    expect(cancelCall).toBeDefined();
    expect(JSON.parse(String(cancelCall?.[1]?.body))).toMatchObject({ reason: 'Requester logged out of SmartDesk Remote Agent' });
  });
});
