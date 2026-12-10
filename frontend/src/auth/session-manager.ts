import { authApi, ApiError } from '../api/auth-api';
import type { Profile, Tokens } from '../api/auth-api';

const LOCK_NAME = 'aso-auth-session';
const CHANNEL_NAME = 'aso-auth-events';
const STATE_KEY = 'aso-session-state';
const TAB_KEY = 'aso-tab-session-version';

interface SessionState {
  version: string;
  blocked: boolean;
}

interface SessionSnapshot {
  profile: Profile | null;
  loading: boolean;
}

let token: Tokens | null = null;
let expires = 0;
let localVersion: string | null = null;
let pending: Promise<Profile> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let generation = 0;

let snapshot: SessionSnapshot = {
  profile: null,
  loading: true,
};

const listeners = new Set<() => void>();

const channel =
  typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel(CHANNEL_NAME)
    : null;

function readState(): SessionState {
  const raw = localStorage.getItem(STATE_KEY);

  if (!raw) {
    return {
      version: 'initial',
      blocked: false,
    };
  }

  const state = JSON.parse(raw) as SessionState;

  if (
    !state ||
    typeof state.version !== 'string' ||
    !state.version ||
    typeof state.blocked !== 'boolean'
  ) {
    throw new Error(
      'Invalid session coordination state.',
    );
  }

  return state;
}

function updateSnapshot(
  profile: Profile | null,
  loading = false,
) {
  snapshot = { profile, loading };

  listeners.forEach(listener => listener());
}

function clear(loading = false) {
  generation += 1;
  token = null;
  expires = 0;
  localVersion = null;

  updateSnapshot(null, loading);
}

function invalidateTab() {
  clear();

  sessionStorage.setItem(
    TAB_KEY,
    'blocked',
  );
}

function publish(blocked: boolean): SessionState {
  const state: SessionState = {
    version: crypto.randomUUID(),
    blocked,
  };

  localStorage.setItem(
    STATE_KEY,
    JSON.stringify(state),
  );

  channel?.postMessage({
    type: 'session-changed',
  });

  return state;
}

function exclusive<T>(
  work: () => Promise<T>,
): Promise<T> {
  const run = () =>
    navigator.locks
      ? navigator.locks.request(
          LOCK_NAME,
          work,
        )
      : Promise.reject(
          new Error(
            'This browser does not support secure session coordination.',
          ),
        );

  const result = queue.then(run, run);

  queue = result.catch(() => undefined);

  return result;
}

function matches(version: string): boolean {
  const state = readState();

  return (
    !state.blocked &&
    state.version === version
  );
}

function assertCurrent(
  version: string,
  expectedGeneration: number,
) {
  if (
    generation !== expectedGeneration ||
    !matches(version)
  ) {
    throw new ApiError(401);
  }
}

function store(
  value: Tokens,
  version: string,
) {
  if (
    !value ||
    typeof value.accessToken !== 'string' ||
    !value.accessToken ||
    value.tokenType !== 'Bearer' ||
    !Number.isFinite(value.expiresIn) ||
    value.expiresIn <= 0 ||
    value.expiresIn > 900
  ) {
    throw new Error(
      'Invalid authentication response.',
    );
  }

  token = value;
  expires =
    Date.now() + value.expiresIn * 1000;

  localVersion = version;
}

function blockCurrent(version: string) {
  invalidateTab();

  if (matches(version)) {
    publish(true);
  }
}

async function fresh(
  version: string,
  expectedGeneration: number,
): Promise<string> {
  assertCurrent(
    version,
    expectedGeneration,
  );

  if (localVersion !== version) {
    token = null;
    expires = 0;
  }

  if (
    !token ||
    Date.now() >= expires - 30000
  ) {
    try {
      const refreshed =
        await authApi.refresh();

      assertCurrent(
        version,
        expectedGeneration,
      );

      store(refreshed, version);
    } catch (error) {
      // A failed refresh may already have
      // consumed the previous refresh token.
      blockCurrent(version);

      throw error;
    }
  }

  assertCurrent(
    version,
    expectedGeneration,
  );

  return token!.accessToken;
}

export function getSnapshot(): SessionSnapshot {
  return snapshot;
}

export function subscribe(
  listener: () => void,
) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

export function restore(): Promise<Profile> {
  if (pending) {
    return pending;
  }

  let version: string;

  const expectedGeneration = generation;

  try {
    const state = readState();

    const tabVersion =
      sessionStorage.getItem(TAB_KEY);

    if (
      state.blocked ||
      tabVersion === 'blocked' ||
      (
        tabVersion !== null &&
        tabVersion !== state.version
      )
    ) {
      throw new ApiError(401);
    }

    version = state.version;

    sessionStorage.setItem(
      TAB_KEY,
      version,
    );
  } catch (error) {
    invalidateTab();

    return Promise.reject(error);
  }

  pending = exclusive(async () => {
    assertCurrent(
      version,
      expectedGeneration,
    );

    const accessToken = await fresh(
      version,
      expectedGeneration,
    );

    const profile =
      await authApi.me(accessToken);

    assertCurrent(
      version,
      expectedGeneration,
    );

    updateSnapshot(profile);

    return profile;
  })
    .catch(error => {
      if (
        generation === expectedGeneration
      ) {
        invalidateTab();
      }

      throw error;
    })
    .finally(() => {
      pending = null;
    });

  return pending;
}

function synchronize() {
  try {
    const state = readState();

    const tabVersion =
      sessionStorage.getItem(TAB_KEY);

    if (
      state.blocked ||
      (
        tabVersion !== null &&
        tabVersion !== state.version
      ) ||
      (
        localVersion !== null &&
        localVersion !== state.version
      )
    ) {
      invalidateTab();
    }

    // Never automatically adopt a different
    // account after a session change.
  } catch {
    clear();
  }
}

channel?.addEventListener(
  'message',
  synchronize,
);

window.addEventListener(
  'storage',
  event => {
    if (
      event.key === STATE_KEY ||
      event.key === null
    ) {
      synchronize();
    }
  },
);

function knownLoginRejection(
  error: unknown,
): boolean {
  return (
    error instanceof ApiError &&
    [400, 401, 403, 429].includes(
      error.status,
    )
  );
}

export function login(
  email: string,
  password: string,
) {
  return exclusive(async () => {
    let tokens: Tokens;

    try {
      tokens = await authApi.login(
        email,
        password,
      );
    } catch (error) {
      if (!knownLoginRejection(error)) {
        // Network errors, timeouts and server
        // failures may leave an unknown cookie.
        invalidateTab();
        publish(true);
      }

      throw error;
    }

    clear(true);

    try {
      const state = publish(false);

      sessionStorage.setItem(
        TAB_KEY,
        state.version,
      );

      const expectedGeneration =
        generation;

      store(tokens, state.version);

      const profile = await authApi.me(
        tokens.accessToken,
      );

      assertCurrent(
        state.version,
        expectedGeneration,
      );

      updateSnapshot(profile);

      return profile;
    } catch (error) {
      invalidateTab();
      publish(true);

      throw error;
    }
  });
}

export function logout() {
  const requestedVersion = localVersion;

  return exclusive(async () => {
    const state = readState();

    if (
      requestedVersion === null ||
      requestedVersion !== state.version ||
      state.blocked
    ) {
      invalidateTab();

      return;
    }

    const expectedGeneration =
      generation;

    try {
      const accessToken = await fresh(
        state.version,
        expectedGeneration,
      );

      await authApi.logout(accessToken);
    } catch (error) {
      if (
        !(
          error instanceof ApiError &&
          error.status === 401
        )
      ) {
        throw error;
      }
    } finally {
      blockCurrent(state.version);
    }
  });
}

export function isCurrentSession(): boolean {
  try {
    const state = readState();

    return (
      token !== null &&
      !state.blocked &&
      localVersion === state.version &&
      sessionStorage.getItem(TAB_KEY) ===
        state.version &&
      Date.now() < expires
    );
  } catch {
    return false;
  }
}

export function checkSession(): void {
  synchronize();

  if (!snapshot.profile) {
    return;
  }

  void restore().catch(
    () => undefined,
  );
}