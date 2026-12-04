import type { Session } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentApiClient, normalizeApiBaseUrl } from './agent-api.js';

const authenticatedUser = {
  id: 'user-1',
  email: 'requester@helpdesk.local',
  fullName: 'Requester',
  roles: ['REQUESTER'],
};

function getInputUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

describe('AgentApiClient', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('normalizes the API base and only permits plain HTTP for loopback by default', () => {
    vi.stubEnv('SMARTDESK_ALLOW_INSECURE_LAN', 'false');
    expect(normalizeApiBaseUrl('http://localhost:3000')).toBe(
      'http://localhost:3000/api/v1',
    );
    expect(normalizeApiBaseUrl('https://support.example.com/api/v1/')).toBe(
      'https://support.example.com/api/v1',
    );
    expect(() => normalizeApiBaseUrl('http://support.example.com')).toThrow(
      'Chỉ dùng HTTPS',
    );
  });

  it('permits HTTP only for private IPv4 addresses with the explicit LAN test flag', () => {
    vi.stubEnv('SMARTDESK_ALLOW_INSECURE_LAN', 'true');

    expect(normalizeApiBaseUrl('http://192.168.1.25:3000')).toBe(
      'http://192.168.1.25:3000/api/v1',
    );
    expect(normalizeApiBaseUrl('http://10.0.0.12:3000')).toBe(
      'http://10.0.0.12:3000/api/v1',
    );
    expect(() => normalizeApiBaseUrl('http://8.8.8.8:3000')).toThrow(
      'Chỉ dùng HTTPS',
    );
  });

  it('stores the login cookie, sends it to protected endpoints, and clears it on logout', async () => {
    let cookieValue: string | null = null;
    const cookieGet = vi.fn(async () =>
      cookieValue
        ? [{ name: 'it_helpdesk_session', value: cookieValue }]
        : [],
    );
    const cookieSet = vi.fn(async (cookie: { value: string }) => {
      cookieValue = cookie.value;
    });
    const cookieRemove = vi.fn(async () => {
      cookieValue = null;
    });
    const cookieSession = {
      cookies: {
        get: cookieGet,
        set: cookieSet,
        remove: cookieRemove,
      },
    } as unknown as Session;

    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, _init?: RequestInit) => {
        const path = new URL(getInputUrl(input)).pathname;
        if (path.endsWith('/auth/login')) {
          return new Response(JSON.stringify({ user: authenticatedUser }), {
            headers: {
              'content-type': 'application/json',
              'set-cookie':
                'it_helpdesk_session=session-token; Path=/api/v1; HttpOnly; SameSite=Lax',
            },
          });
        }
        if (path.endsWith('/auth/me')) {
          return new Response(JSON.stringify({ user: authenticatedUser }), {
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ success: true }), {
          headers: { 'content-type': 'application/json' },
        });
      },
    );
    vi.stubGlobal('fetch', fetchMock);

    const client = new AgentApiClient('http://localhost:3000', cookieSession);
    await client.login(authenticatedUser.email, 'password');

    expect(cookieSet).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'it_helpdesk_session',
        value: 'session-token',
        httpOnly: true,
        path: '/api/v1',
      }),
    );
    const meRequest = fetchMock.mock.calls.find(([input]) =>
      getInputUrl(input).endsWith('/auth/me'),
    );
    expect(new Headers(meRequest?.[1]?.headers).get('cookie')).toBe(
      'it_helpdesk_session=session-token',
    );

    await client.logout();
    expect(cookieRemove).toHaveBeenCalledWith(
      'http://localhost:3000/api/v1/',
      'it_helpdesk_session',
    );
  });
});
