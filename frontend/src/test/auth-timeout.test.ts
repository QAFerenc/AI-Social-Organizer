import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import {
  api,
  authApi,
  ApiError,
  RequestTimeoutError,
  REQUEST_TIMEOUT_MS,
} from '../api/auth-api';

const fetchMock = vi.fn<typeof fetch>();

function waitForAbort(
  signal: AbortSignal,
): Promise<Response> {
  return new Promise((_, reject) => {
    signal.addEventListener(
      'abort',
      () => reject(
        new DOMException(
          'Aborted',
          'AbortError',
        ),
      ),
      { once: true },
    );
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('API timeout security', () => {
  it('FEUT026 - attaches an abort signal to requests', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('{}', { status: 200 }),
    );

    await api('/health');

    const signal =
      fetchMock.mock.calls[0][1]?.signal;

    expect(signal).toBeDefined();
    expect(signal?.aborted).toBe(false);
  });

  it('FEUT027 - aborts a hanging request after the timeout', async () => {
    fetchMock.mockImplementation(
      (_, options) =>
        waitForAbort(options!.signal!),
    );

    const request = api('/health');

    const assertion = expect(request)
      .rejects.toBeInstanceOf(
        RequestTimeoutError,
      );

    await vi.advanceTimersByTimeAsync(
      REQUEST_TIMEOUT_MS,
    );

    await assertion;

    expect(
      fetchMock.mock.calls[0][1]?.signal
        ?.aborted,
    ).toBe(true);
  });

  it('FEUT028 - clears the timeout after successful completion', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ status: 'UP' }),
        { status: 200 },
      ),
    );

    await expect(
      api('/health'),
    ).resolves.toEqual({
      status: 'UP',
    });

    const signal =
      fetchMock.mock.calls[0][1]?.signal;

    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(
      REQUEST_TIMEOUT_MS,
    );

    expect(signal?.aborted).toBe(false);
  });

  it('FEUT029 - never automatically retries a timed-out refresh', async () => {
    fetchMock.mockImplementation(
      (_, options) =>
        waitForAbort(options!.signal!),
    );

    const request = authApi.refresh();

    const assertion = expect(request)
      .rejects.toBeInstanceOf(
        RequestTimeoutError,
      );

    await vi.advanceTimersByTimeAsync(
      REQUEST_TIMEOUT_MS * 2,
    );

    await assertion;

    expect(fetchMock)
      .toHaveBeenCalledTimes(1);
  });

  it('FEUT030 - preserves HTTP error classification and clears timers', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('{}', { status: 503 }),
    );

    const request = authApi.refresh();

    await expect(request)
      .rejects.toBeInstanceOf(ApiError);

    await expect(request)
      .rejects.toMatchObject({
        status: 503,
      });

    expect(vi.getTimerCount()).toBe(0);

    expect(fetchMock)
      .toHaveBeenCalledTimes(1);
  });
});