import type { Session } from 'electron';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentUser } from '../shared/contracts.js';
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
