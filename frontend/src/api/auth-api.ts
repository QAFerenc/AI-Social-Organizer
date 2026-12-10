export interface Profile {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  timezone: string;
  emailVerified: boolean;
}

export interface Tokens {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
}

export interface Registration {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  timezone: string;
}

const base =
  import.meta.env.VITE_API_URL ||
  'http://localhost:3000';

export const REQUEST_TIMEOUT_MS = 15000;

export class ApiError extends Error {
  status: number;

  constructor(status: number) {
    super(
      status === 429
        ? 'Too many requests. Please try later.'
        : status === 401
          ? 'Authentication failed or session expired.'
          : status === 409
            ? 'Account already exists.'
            : status === 400
              ? 'Please check your input.'
              : 'Request failed. Please try later.',
    );

    this.name = 'ApiError';
    this.status = status;
  }
}

export class RequestTimeoutError extends Error {
  constructor() {
    super('Request timed out. Please try again.');
    this.name = 'RequestTimeoutError';
  }
}

export async function api<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  token?: string,
): Promise<T> {
  const headers: Record<string, string> = {};

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT_MS,
  );

  try {
    const response = await fetch(base + path, {
      method,
      headers,
      credentials: 'include',
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
      body:
        body === undefined
          ? undefined
          : JSON.stringify(body),
    });

    if (!response.ok) {
      throw new ApiError(response.status);
    }

    if (response.status === 204) {
      return undefined as T;
    }

    return (await response.json()) as T;
  } catch (error) {
    if (controller.signal.aborted) {
      throw new RequestTimeoutError();
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export const authApi = {
  register: (data: Registration) =>
    api<unknown>(
      '/auth/register',
      'POST',
      data,
    ),

  login: (email: string, password: string) =>
    api<Tokens>(
      '/auth/login',
      'POST',
      { email, password },
    ),

  refresh: () =>
    api<Tokens>(
      '/auth/refresh',
      'POST',
    ),

  me: (token: string) =>
    api<Profile>(
      '/auth/me',
      'GET',
      undefined,
      token,
    ),

  logout: (token: string) =>
    api<void>(
      '/auth/logout',
      'POST',
      undefined,
      token,
    ),

  verify: (token: string) =>
    api<unknown>(
      '/auth/verify-email',
      'POST',
      { token },
    ),

  resend: (email: string) =>
    api<unknown>(
      '/auth/resend-verification',
      'POST',
      { email },
    ),
};