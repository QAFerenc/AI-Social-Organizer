import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import type { Profile, Tokens } from '../api/auth-api';

type SessionModule =
  typeof import('../auth/session-manager');

const STATE_KEY = 'aso-session-state';

const fetchMock = vi.fn<typeof fetch>();

let session: SessionModule;

let storageListeners:
  Array<EventListenerOrEventListenerObject> = [];

const profile: Profile = {
  id: 'test-user-id',
  email: 'tester@example.com',
  firstName: 'Test',
  lastName: 'User',
  timezone: 'Europe/Budapest',
  emailVerified: true,
};

const tokens: Tokens = {
  accessToken: 'test-access-token',
  tokenType: 'Bearer',
  expiresIn: 900,
};

const refreshedTokens: Tokens = {
  accessToken: 'refreshed-access-token',
  tokenType: 'Bearer',
  expiresIn: 900,
};

class MockBroadcastChannel {
readonly name: string;

constructor(name: string) {
  this.name = name;
}
  postMessage = vi.fn();

  addEventListener = vi.fn();

  removeEventListener = vi.fn();

  close = vi.fn();
}

function respond(body: unknown, status = 200) {
  fetchMock.mockResolvedValueOnce(
    new Response(
      status === 204 ? null : JSON.stringify(body),
      {
        status,
        headers: {
          'Content-Type': 'application/json',
        },
      },
    ),
  );
}

function requestPaths(): string[] {
  return fetchMock.mock.calls.map(
    call => new URL(String(call[0])).pathname,
  );
}

function authorizationAt(index: number) {
  return new Headers(
    fetchMock.mock.calls[index]?.[1]?.headers,
  ).get('Authorization');
}

function readSessionState() {
  const raw = localStorage.getItem(STATE_KEY);

  return raw
    ? JSON.parse(raw) as {
        version: string;
        blocked: boolean;
      }
    : null;
}

async function loginSuccessfully(
  currentTokens = tokens,
) {
  respond(currentTokens);
  respond(profile);

  return session.login(
    profile.email,
    'TestPassword2026!',
  );
}

beforeEach(async () => {
  vi.resetModules();

  localStorage.clear();
  sessionStorage.clear();

  fetchMock.mockReset();

  vi.stubGlobal('fetch', fetchMock);

  vi.stubGlobal(
    'BroadcastChannel',
    MockBroadcastChannel,
  );

  const locks = {
    request: vi.fn(
      async (
        _name: string,
        callback: () => Promise<unknown>,
      ) => callback(),
    ),
  };

  vi.stubGlobal(
    'navigator',
    Object.create(window.navigator, {
      locks: {
        configurable: true,
        value: locks,
      },
    }),
  );

  const originalAddEventListener =
    window.addEventListener.bind(window);

  storageListeners = [];

  vi.spyOn(
    window,
    'addEventListener',
  ).mockImplementation(
    (type, listener, options) => {
      if (type === 'storage') {
        storageListeners.push(listener);
      }

      originalAddEventListener(
        type,
        listener,
        options,
      );
    },
  );

  session = await import('../auth/session-manager');
});

afterEach(() => {
  for (const listener of storageListeners) {
    window.removeEventListener(
      'storage',
      listener,
    );
  }

  storageListeners = [];
});

describe('Authentication session integration', () => {
  it('FEIT001 - starts with a loading session', () => {
    expect(session.getSnapshot()).toEqual({
      profile: null,
      loading: true,
    });

    expect(session.isCurrentSession()).toBe(false);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('FEIT002 - restores a session using refresh and profile endpoints', async () => {
    respond(tokens);
    respond(profile);

    await expect(
      session.restore(),
    ).resolves.toEqual(profile);

    expect(requestPaths()).toEqual([
      '/auth/refresh',
      '/auth/me',
    ]);

    expect(authorizationAt(1)).toBe(
      `Bearer ${tokens.accessToken}`,
    );

    expect(session.getSnapshot()).toEqual({
      profile,
      loading: false,
    });

    expect(session.isCurrentSession()).toBe(true);
  });

  it('FEIT003 - clears the loading state when restoration is rejected', async () => {
    respond({}, 401);

    await expect(
      session.restore(),
    ).rejects.toMatchObject({
      status: 401,
    });

    expect(session.getSnapshot()).toEqual({
      profile: null,
      loading: false,
    });

    expect(session.isCurrentSession()).toBe(false);
  });

  it('FEIT004 - does not restore an explicitly blocked session', async () => {
    localStorage.setItem(
      STATE_KEY,
      JSON.stringify({
        version: 'blocked-version',
        blocked: true,
      }),
    );

    await expect(
      session.restore(),
    ).rejects.toMatchObject({
      status: 401,
    });

    expect(fetchMock).not.toHaveBeenCalled();

    expect(session.getSnapshot().profile).toBeNull();
  });

  it('FEIT005 - deduplicates concurrent restoration requests', async () => {
    respond(tokens);
    respond(profile);

    const first = session.restore();
    const second = session.restore();
    const third = session.restore();

    expect(first).toBe(second);
    expect(second).toBe(third);

    await Promise.all([
      first,
      second,
      third,
    ]);

    expect(requestPaths()).toEqual([
      '/auth/refresh',
      '/auth/me',
    ]);
  });

  it('FEIT006 - logs in and retrieves the authenticated profile', async () => {
    await expect(
      loginSuccessfully(),
    ).resolves.toEqual(profile);

    expect(requestPaths()).toEqual([
      '/auth/login',
      '/auth/me',
    ]);

    expect(session.isCurrentSession()).toBe(true);

    expect(
      session.getSnapshot().profile,
    ).toEqual(profile);

    expect(readSessionState()).toMatchObject({
      version: expect.any(String),
      blocked: false,
    });
  });

  it('FEIT007 - rejects invalid login credentials', async () => {
    respond({}, 401);

    await expect(
      session.login(
        profile.email,
        'incorrect-password',
      ),
    ).rejects.toMatchObject({
      status: 401,
    });

    expect(requestPaths()).toEqual([
      '/auth/login',
    ]);

    expect(session.isCurrentSession()).toBe(false);
  });

  it('FEIT008 - preserves an existing session after rejected login', async () => {
    await loginSuccessfully();

    const previousState = readSessionState();

    respond({}, 401);

    await expect(
      session.login(
        'another@example.com',
        'incorrect-password',
      ),
    ).rejects.toMatchObject({
      status: 401,
    });

    expect(readSessionState()).toEqual(
      previousState,
    );

    expect(
      session.getSnapshot().profile,
    ).toEqual(profile);

    expect(session.isCurrentSession()).toBe(true);
  });

  it('FEIT009 - never persists authentication tokens in browser storage', async () => {
    await loginSuccessfully();

    const storedValues = [
      ...Array.from(
        { length: localStorage.length },
        (_, index) =>
          localStorage.getItem(
            localStorage.key(index)!,
          ),
      ),

      ...Array.from(
        { length: sessionStorage.length },
        (_, index) =>
          sessionStorage.getItem(
            sessionStorage.key(index)!,
          ),
      ),
    ].join(' ');

    expect(storedValues).not.toContain(
      tokens.accessToken,
    );

    expect(storedValues).not.toContain(
      'TestPassword2026!',
    );

    expect(storedValues).not.toContain(
      profile.email,
    );
  });

  it('FEIT010 - reuses a valid access token during restoration', async () => {
    await loginSuccessfully();

    fetchMock.mockClear();

    respond(profile);

    await session.restore();

    expect(requestPaths()).toEqual([
      '/auth/me',
    ]);

    expect(authorizationAt(0)).toBe(
      `Bearer ${tokens.accessToken}`,
    );
  });

  it('FEIT011 - refreshes an expired access token', async () => {
    await loginSuccessfully();

    const future = Date.now() + 901000;

    vi.spyOn(
      Date,
      'now',
    ).mockReturnValue(future);

    expect(session.isCurrentSession()).toBe(false);

    fetchMock.mockClear();

    respond(refreshedTokens);
    respond(profile);

    await session.restore();

    expect(requestPaths()).toEqual([
      '/auth/refresh',
      '/auth/me',
    ]);

    expect(authorizationAt(1)).toBe(
      `Bearer ${refreshedTokens.accessToken}`,
    );

    expect(session.isCurrentSession()).toBe(true);
  });

  it('FEIT012 - logs out and blocks subsequent restoration', async () => {
    await loginSuccessfully();

    fetchMock.mockClear();

    respond(undefined, 204);

    await session.logout();

    expect(requestPaths()).toEqual([
      '/auth/logout',
    ]);

    expect(authorizationAt(0)).toBe(
      `Bearer ${tokens.accessToken}`,
    );

    expect(session.getSnapshot()).toEqual({
      profile: null,
      loading: false,
    });

    expect(session.isCurrentSession()).toBe(false);

    expect(readSessionState()?.blocked).toBe(true);

    await expect(
      session.restore(),
    ).rejects.toMatchObject({
      status: 401,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('FEIT013 - clears local authentication after logout network failure', async () => {
    await loginSuccessfully();

    fetchMock.mockRejectedValueOnce(
      new TypeError('Network unavailable'),
    );

    await expect(
      session.logout(),
    ).rejects.toThrow('Network unavailable');

    expect(
      session.getSnapshot().profile,
    ).toBeNull();

    expect(session.isCurrentSession()).toBe(false);

    expect(readSessionState()?.blocked).toBe(true);
  });

  it('FEIT014 - responds to an external logout event', async () => {
    await loginSuccessfully();

    fetchMock.mockClear();

    localStorage.setItem(
      STATE_KEY,
      JSON.stringify({
        version: 'external-logout-version',
        blocked: true,
      }),
    );

    window.dispatchEvent(
      new StorageEvent('storage', {
        key: STATE_KEY,
      }),
    );

    expect(
      session.getSnapshot().profile,
    ).toBeNull();

    expect(session.isCurrentSession()).toBe(false);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('FEIT015 - notifies subscribers of authentication changes', async () => {
    const listener = vi.fn();

    const unsubscribe =
      session.subscribe(listener);

    await loginSuccessfully();

    expect(listener).toHaveBeenCalled();

    expect(
      session.getSnapshot().profile,
    ).toEqual(profile);

    listener.mockClear();

    unsubscribe();

    respond(undefined, 204);

    await session.logout();

    expect(listener).not.toHaveBeenCalled();

    expect(
      session.getSnapshot().profile,
    ).toBeNull();
  });
});
