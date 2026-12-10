import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { api, authApi, ApiError } from '../api/auth-api';

const fetchMock = vi.fn<typeof fetch>();

const registration = {
  email: 'tester@example.com',
  password: 'TestPassword2026!',
  firstName: 'Test',
  lastName: 'User',
  timezone: 'Europe/Budapest',
};

const tokens = {
  accessToken: 'test-access-token',
  tokenType: 'Bearer',
  expiresIn: 900,
};

const profile = {
  id: 'test-user-id',
  email: 'tester@example.com',
  firstName: 'Test',
  lastName: 'User',
  timezone: 'Europe/Budapest',
  emailVerified: true,
};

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

function lastRequest() {
  const call = fetchMock.mock.calls.at(-1);

  if (!call) {
    throw new Error('No HTTP request was recorded.');
  }

  return {
    url: String(call[0]),
    options: call[1],
    headers: new Headers(call[1]?.headers),
  };
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

describe('Authentication API client - request construction', () => {
  it('FEUT001 - sends GET requests by default', async () => {
    respond({ status: 'UP' });

    await api('/health');

    expect(lastRequest().options?.method).toBe('GET');
    expect(lastRequest().url).toMatch(/\/health$/);
  });

  it('FEUT002 - returns parsed JSON responses', async () => {
    respond({ status: 'UP' });

    await expect(api('/health')).resolves.toEqual({
      status: 'UP',
    });
  });

  it('FEUT003 - includes browser credentials', async () => {
    respond({});

    await api('/health');

    expect(lastRequest().options?.credentials).toBe(
      'include',
    );
  });

  it('FEUT004 - disables response caching', async () => {
    respond({});

    await api('/health');

    expect(lastRequest().options?.cache).toBe(
      'no-store',
    );
  });

  it('FEUT005 - rejects HTTP redirects', async () => {
    respond({});

    await api('/health');

    expect(lastRequest().options?.redirect).toBe(
      'error',
    );
  });

  it('FEUT006 - sends JSON request bodies', async () => {
    respond({});

    const body = { example: 'value' };

    await api('/example', 'POST', body);

    expect(lastRequest().options?.body).toBe(
      JSON.stringify(body),
    );

    expect(
      lastRequest().headers.get('Content-Type'),
    ).toBe('application/json');
  });

  it('FEUT007 - omits content type when no body exists', async () => {
    respond({});

    await api('/health');

    expect(
      lastRequest().headers.has('Content-Type'),
    ).toBe(false);

    expect(lastRequest().options?.body).toBeUndefined();
  });

  it('FEUT008 - sends Bearer authorization headers', async () => {
    respond(profile);

    await api(
      '/auth/me',
      'GET',
      undefined,
      tokens.accessToken,
    );

    expect(
      lastRequest().headers.get('Authorization'),
    ).toBe(`Bearer ${tokens.accessToken}`);
  });

  it('FEUT009 - omits authorization for public requests', async () => {
    respond({});

    await api('/health');

    expect(
      lastRequest().headers.has('Authorization'),
    ).toBe(false);
  });

  it('FEUT010 - handles empty HTTP 204 responses', async () => {
    respond(undefined, 204);

    await expect(
      api('/example', 'POST'),
    ).resolves.toBeUndefined();
  });
});

describe('Authentication API client - error handling', () => {
  it('FEUT011 - handles HTTP 400 validation errors', async () => {
    respond({}, 400);

    await expect(api('/example')).rejects.toMatchObject({
      status: 400,
      message: 'Please check your input.',
    });
  });

  it('FEUT012 - handles HTTP 401 authentication errors', async () => {
    respond({}, 401);

    await expect(api('/example')).rejects.toMatchObject({
      status: 401,
      message: 'Authentication failed or session expired.',
    });
  });

  it('FEUT013 - handles HTTP 409 duplicate accounts', async () => {
    respond({}, 409);

    await expect(api('/example')).rejects.toMatchObject({
      status: 409,
      message: 'Account already exists.',
    });
  });

  it('FEUT014 - handles HTTP 429 rate limiting', async () => {
    respond({}, 429);

    await expect(api('/example')).rejects.toMatchObject({
      status: 429,
      message: 'Too many requests. Please try later.',
    });
  });

  it('FEUT015 - handles HTTP 500 server errors', async () => {
    respond({}, 500);

    await expect(api('/example')).rejects.toMatchObject({
      status: 500,
      message: 'Request failed. Please try later.',
    });
  });

  it('FEUT016 - creates typed API errors', async () => {
    respond({}, 403);

    await expect(
      api('/example'),
    ).rejects.toBeInstanceOf(ApiError);
  });

  it('FEUT017 - propagates network failures', async () => {
    fetchMock.mockRejectedValueOnce(
      new TypeError('Network unavailable'),
    );

    await expect(
      api('/health'),
    ).rejects.toThrow('Network unavailable');
  });

  it('FEUT018 - rejects malformed JSON responses', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('invalid-json', {
        status: 200,
      }),
    );

    await expect(
      api('/health'),
    ).rejects.toBeInstanceOf(SyntaxError);
  });
});

describe('Authentication API client - endpoint contracts', () => {
  it('FEUT019 - submits registration correctly', async () => {
    respond({ id: 'test-user-id' }, 201);

    await authApi.register(registration);

    const request = lastRequest();

    expect(request.url).toMatch(/\/auth\/register$/);
    expect(request.options?.method).toBe('POST');

    expect(
      JSON.parse(String(request.options?.body)),
    ).toEqual(registration);

    expect(
      request.headers.has('Authorization'),
    ).toBe(false);
  });

  it('FEUT020 - submits login credentials correctly', async () => {
    respond(tokens);

    const result = await authApi.login(
      registration.email,
      registration.password,
    );

    const request = lastRequest();

    expect(request.url).toMatch(/\/auth\/login$/);
    expect(request.options?.method).toBe('POST');

    expect(
      JSON.parse(String(request.options?.body)),
    ).toEqual({
      email: registration.email,
      password: registration.password,
    });

    expect(result).toEqual(tokens);
  });

  it('FEUT021 - refreshes tokens using browser credentials', async () => {
    respond(tokens);

    const result = await authApi.refresh();

    const request = lastRequest();

    expect(request.url).toMatch(/\/auth\/refresh$/);
    expect(request.options?.method).toBe('POST');
    expect(request.options?.credentials).toBe('include');
    expect(request.options?.body).toBeUndefined();

    expect(
      request.headers.has('Authorization'),
    ).toBe(false);

    expect(result).toEqual(tokens);
  });

  it('FEUT022 - retrieves the authenticated user profile', async () => {
    respond(profile);

    const result = await authApi.me(tokens.accessToken);

    const request = lastRequest();

    expect(request.url).toMatch(/\/auth\/me$/);
    expect(request.options?.method).toBe('GET');

    expect(
      request.headers.get('Authorization'),
    ).toBe(`Bearer ${tokens.accessToken}`);

    expect(result).toEqual(profile);
  });

  it('FEUT023 - submits authenticated logout requests', async () => {
    respond(undefined, 204);

    await expect(
      authApi.logout(tokens.accessToken),
    ).resolves.toBeUndefined();

    const request = lastRequest();

    expect(request.url).toMatch(/\/auth\/logout$/);
    expect(request.options?.method).toBe('POST');

    expect(
      request.headers.get('Authorization'),
    ).toBe(`Bearer ${tokens.accessToken}`);

    expect(request.options?.credentials).toBe('include');
  });

  it('FEUT024 - submits email verification tokens', async () => {
    respond({ verified: true });

    const verificationToken = 'a'.repeat(64);

    await authApi.verify(verificationToken);

    const request = lastRequest();

    expect(request.url).toMatch(
      /\/auth\/verify-email$/,
    );

    expect(request.options?.method).toBe('POST');

    expect(
      JSON.parse(String(request.options?.body)),
    ).toEqual({
      token: verificationToken,
    });
  });

  it('FEUT025 - submits verification email resend requests', async () => {
    respond({ accepted: true }, 202);

    await authApi.resend(registration.email);

    const request = lastRequest();

    expect(request.url).toMatch(
      /\/auth\/resend-verification$/,
    );

    expect(request.options?.method).toBe('POST');

    expect(
      JSON.parse(String(request.options?.body)),
    ).toEqual({
      email: registration.email,
    });
  });
});
