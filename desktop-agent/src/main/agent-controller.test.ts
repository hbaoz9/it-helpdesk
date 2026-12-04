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
});
