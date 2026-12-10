import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import type {
  Profile,
  Tokens,
} from '../api/auth-api';

const STATE_KEY = 'aso-session-state';
const TAB_KEY = 'aso-tab-session-version';

const fetchMock = vi.fn<typeof fetch>();

type SessionModule =
  typeof import('../auth/session-manager');

let session: SessionModule;

let storageListeners:
  EventListenerOrEventListenerObject[];

const profile: Profile = {
  id: 'security-test-user',
  email: 'security@example.com',
  firstName: 'Security',
  lastName: 'Tester',
  timezone: 'Europe/Budapest',
  emailVerified: true,
};

const tokens: Tokens = {
  accessToken: 'security-test-token',
  tokenType: 'Bearer',
  expiresIn: 900,
};

function respond(
  body: unknown,
  status = 200,
) {
  fetchMock.mockResolvedValueOnce(
    new Response(
      status === 204
        ? null
        : JSON.stringify(body),
      {
        status,
        headers: {
          'Content-Type': 'application/json',
        },
      },
    ),
  );
}

function state() {
  return JSON.parse(
    localStorage.getItem(STATE_KEY) ??
      '{"version":"initial","blocked":false}',
  ) as {
    version: string;
    blocked: boolean;
  };
}

function externalChange(
  version: string,
  blocked = false,
) {
  localStorage.setItem(
    STATE_KEY,
    JSON.stringify({
      version,
      blocked,
    }),
  );

  window.dispatchEvent(
    new StorageEvent('storage', {
      key: STATE_KEY,
    }),
  );
}

async function login() {
  respond(tokens);
  respond(profile);

  await session.login(
    profile.email,
    'TestPassword2026!',
  );
}

class MockBroadcastChannel {
  postMessage = vi.fn();
  addEventListener = vi.fn();
  removeEventListener = vi.fn();
  close = vi.fn();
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

  vi.stubGlobal(
    'navigator',
    Object.create(window.navigator, {
      locks: {
        configurable: true,
        value: {
          request: vi.fn(
            async (
              _name: string,
              callback: () => Promise<unknown>,
            ) => callback(),
          ),
        },
      },
    }),
  );

  storageListeners = [];

  const originalAdd =
    window.addEventListener.bind(window);

  vi.spyOn(
    window,
    'addEventListener',
  ).mockImplementation(
    (type, listener, options) => {
      if (type === 'storage') {
        storageListeners.push(listener);
      }

      originalAdd(
        type,
        listener,
        options,
      );
    },
  );

  session = await import(
    '../auth/session-manager'
  );
});

afterEach(() => {
  for (const listener of storageListeners) {
    window.removeEventListener(
      'storage',
      listener,
    );
  }

  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Advanced session security', () => {
  it('FEIT016 - never automatically adopts a different account', async () => {
    await login();

    fetchMock.mockClear();

    externalChange('different-account');

    expect(
      session.getSnapshot().profile,
    ).toBeNull();

    expect(
      session.isCurrentSession(),
    ).toBe(false);

    expect(
      sessionStorage.getItem(TAB_KEY),
    ).toBe('blocked');

    expect(fetchMock)
      .not.toHaveBeenCalled();
  });

  it('FEIT017 - rejects restoration in an invalidated tab', async () => {
    await login();

    externalChange('different-account');

    fetchMock.mockClear();

    await expect(
      session.restore(),
    ).rejects.toMatchObject({
      status: 401,
    });

    expect(fetchMock)
      .not.toHaveBeenCalled();
  });

  it('FEIT018 - rejects restoration when a persisted tab version is outdated', async () => {
    localStorage.setItem(
      STATE_KEY,
      JSON.stringify({
        version: 'new-version',
        blocked: false,
      }),
    );

    sessionStorage.setItem(
      TAB_KEY,
      'old-version',
    );

    await expect(
      session.restore(),
    ).rejects.toMatchObject({
      status: 401,
    });

    expect(fetchMock)
      .not.toHaveBeenCalled();
  });

  it('FEIT019 - blocks automatic restoration after an ambiguous login failure', async () => {
    await login();

    respond({}, 503);

    await expect(
      session.login(
        'another@example.com',
        'TestPassword2026!',
      ),
    ).rejects.toMatchObject({
      status: 503,
    });

    expect(state().blocked).toBe(true);

    expect(
      session.getSnapshot().profile,
    ).toBeNull();

    fetchMock.mockClear();

    await expect(
      session.restore(),
    ).rejects.toMatchObject({
      status: 401,
    });

    expect(fetchMock)
      .not.toHaveBeenCalled();
  });

  it('FEIT020 - preserves an existing session after a rate-limited login', async () => {
    await login();

    const previousState = state();

    respond({}, 429);

    await expect(
      session.login(
        profile.email,
        'TestPassword2026!',
      ),
    ).rejects.toMatchObject({
      status: 429,
    });

    expect(state()).toEqual(
      previousState,
    );

    expect(
      session.isCurrentSession(),
    ).toBe(true);
  });

  it('FEIT021 - blocks refresh retries after a network failure', async () => {
    fetchMock.mockRejectedValueOnce(
      new TypeError('Network unavailable'),
    );

    await expect(
      session.restore(),
    ).rejects.toThrow(
      'Network unavailable',
    );

    expect(state().blocked).toBe(true);

    await expect(
      session.restore(),
    ).rejects.toMatchObject({
      status: 401,
    });

    expect(fetchMock)
      .toHaveBeenCalledTimes(1);
  });

  it('FEIT022 - rejects malformed authentication tokens', async () => {
    respond({
      ...tokens,
      accessToken: '',
    });

    await expect(
      session.restore(),
    ).rejects.toThrow(
      'Invalid authentication response.',
    );

    expect(state().blocked).toBe(true);

    expect(
      session.getSnapshot().profile,
    ).toBeNull();
  });

  it('FEIT023 - rejects a queued restoration after a session change', async () => {
    const restoration = session.restore();

    externalChange('new-account-version');

    await expect(
      restoration,
    ).rejects.toMatchObject({
      status: 401,
    });

    expect(fetchMock)
      .not.toHaveBeenCalled();

    expect(state()).toEqual({
      version: 'new-account-version',
      blocked: false,
    });
  });

  it('FEIT024 - does not let a stale tab log out a newer account', async () => {
    await login();

    externalChange('new-account-version');

    fetchMock.mockClear();

    await session.logout();

    expect(fetchMock)
      .not.toHaveBeenCalled();

    expect(state()).toEqual({
      version: 'new-account-version',
      blocked: false,
    });
  });

  it('FEIT025 - allows explicit login after tab invalidation', async () => {
    await login();

    externalChange('different-account');

    await login();

    expect(state().blocked).toBe(false);

    expect(
      sessionStorage.getItem(TAB_KEY),
    ).toBe(state().version);

    expect(
      session.getSnapshot().profile,
    ).toEqual(profile);

    expect(
      session.isCurrentSession(),
    ).toBe(true);
  });
});