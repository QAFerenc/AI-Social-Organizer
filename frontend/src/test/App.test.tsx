import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import userEvent from '@testing-library/user-event';

import type { Profile } from '../api/auth-api';

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  register: vi.fn(),
  resend: vi.fn(),
  verify: vi.fn(),
  restore: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  checkSession: vi.fn(),
}));

vi.mock('../api/auth-api', () => ({
  api: mocks.api,

  authApi: {
    register: mocks.register,
    resend: mocks.resend,
    verify: mocks.verify,
  },
}));

interface TestSnapshot {
  profile: Profile | null;
  loading: boolean;
}

let snapshot: TestSnapshot = {
  profile: null,
  loading: false,
};

const listeners = new Set<() => void>();

vi.mock('../auth/session-manager', () => ({
  restore: mocks.restore,
  login: mocks.login,
  logout: mocks.logout,
  checkSession: mocks.checkSession,

  getSnapshot: () => snapshot,

  subscribe: (listener: () => void) => {
    listeners.add(listener);

    return () => {
      listeners.delete(listener);
    };
  },
}));

import App from '../App';

const profile: Profile = {
  id: 'test-user-id',
  email: 'tester@example.com',
  firstName: 'Test',
  lastName: 'User',
  timezone: 'Europe/Budapest',
  emailVerified: true,
};

function updateSession(
  currentProfile: Profile | null,
  loading = false,
) {
  snapshot = {
    profile: currentProfile,
    loading,
  };

  listeners.forEach(listener => listener());
}

function renderAt(
  path = '/',
  currentProfile: Profile | null = null,
  loading = false,
) {
  window.history.replaceState({}, '', path);

  snapshot = {
    profile: currentProfile,
    loading,
  };

  return render(<App />);
}

async function enterLoginCredentials(
  email = 'tester@example.com',
  password = 'TestPassword2026!',
) {
  const user = userEvent.setup();

  await user.type(
    screen.getByLabelText('Email'),
    email,
  );

  await user.type(
    screen.getByLabelText('Password'),
    password,
  );

  return user;
}

async function enterRegistrationDetails() {
  const user = userEvent.setup();

  await user.type(
    screen.getByLabelText('First name'),
    'Test',
  );

  await user.type(
    screen.getByLabelText('Last name'),
    'User',
  );

  await user.type(
    screen.getByLabelText('Email'),
    'tester@example.com',
  );

  await user.type(
    screen.getByLabelText('Password'),
    'TestPassword2026!',
  );

  return user;
}

beforeEach(() => {
  Object.values(mocks).forEach(mock => {
    mock.mockReset();
  });

  listeners.clear();

  snapshot = {
    profile: null,
    loading: false,
  };

  window.history.replaceState({}, '', '/');

  mocks.restore.mockResolvedValue(null);

  mocks.api.mockResolvedValue({
    status: 'UP',
  });

  mocks.register.mockResolvedValue({
    id: 'test-user-id',
  });

  mocks.resend.mockResolvedValue({
    accepted: true,
  });

  mocks.verify.mockResolvedValue({
    verified: true,
  });

  mocks.login.mockImplementation(async () => {
    updateSession(profile);
    return profile;
  });

  mocks.logout.mockImplementation(async () => {
    updateSession(null);
  });
});

describe('Application shell and navigation', () => {
  it('FECT001 - displays the application title', () => {
    renderAt();

    expect(
      screen.getByRole('heading', {
        name: 'AI Social Organizer',
        level: 1,
      }),
    ).toBeInTheDocument();
  });

  it('FECT002 - displays the application description', () => {
    renderAt();

    expect(
      screen.getByText(
        'Intelligent personal and social scheduling assistant',
      ),
    ).toBeInTheDocument();
  });

  it('FECT003 - displays anonymous navigation links', () => {
    renderAt();

    expect(
      screen.getByRole('link', { name: 'Home' }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole('link', { name: 'Register' }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole('link', { name: 'Log in' }),
    ).toBeInTheDocument();

    expect(
      screen.queryByRole('button', { name: 'Log out' }),
    ).not.toBeInTheDocument();
  });

  it('FECT004 - displays the session restoration state', () => {
    renderAt('/', null, true);

    expect(
      screen.getByRole('status'),
    ).toHaveTextContent('Restoring session...');
  });

  it('FECT005 - displays successful backend health results', async () => {
    renderAt();

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', {
        name: 'Check Backend',
      }),
    );

    expect(mocks.api).toHaveBeenCalledWith('/health');

    expect(
      await screen.findByText(/"status": "UP"/),
    ).toBeInTheDocument();
  });

  it('FECT006 - displays backend connection errors', async () => {
    mocks.api.mockRejectedValueOnce(
      new Error('Backend unavailable'),
    );

    renderAt();

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', {
        name: 'Check Backend',
      }),
    );

    expect(
      await screen.findByText('Backend unavailable'),
    ).toBeInTheDocument();
  });
});

describe('Registration component', () => {
  it('FECT007 - opens the registration page', async () => {
    renderAt();

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('link', {
        name: 'Register',
      }),
    );

    expect(
      screen.getByRole('heading', {
        name: 'Create account',
      }),
    ).toBeInTheDocument();
  });

  it('FECT008 - displays all required registration fields', () => {
    renderAt('/register');

    expect(
      screen.getByLabelText('First name'),
    ).toBeRequired();

    expect(
      screen.getByLabelText('Last name'),
    ).toBeRequired();

    expect(
      screen.getByLabelText('Email'),
    ).toBeRequired();

    expect(
      screen.getByLabelText('Password'),
    ).toBeRequired();
  });

  it('FECT009 - configures registration password restrictions', () => {
    renderAt('/register');

    const password = screen.getByLabelText('Password');

    expect(password).toHaveAttribute('type', 'password');
    expect(password).toHaveAttribute('minlength', '12');
    expect(password).toHaveAttribute('maxlength', '128');

    expect(password).toHaveAttribute(
      'autocomplete',
      'new-password',
    );
  });

  it('FECT010 - submits registration details and timezone', async () => {
    renderAt('/register');

    const user = await enterRegistrationDetails();

    await user.click(
      screen.getByRole('button', {
        name: 'Submit',
      }),
    );

    expect(mocks.register).toHaveBeenCalledTimes(1);

    expect(mocks.register).toHaveBeenCalledWith({
      firstName: 'Test',
      lastName: 'User',
      email: 'tester@example.com',
      password: 'TestPassword2026!',
      timezone: expect.any(String),
    });
  });

  it('FECT011 - displays registration confirmation', async () => {
    renderAt('/register');

    const user = await enterRegistrationDetails();

    await user.click(
      screen.getByRole('button', {
        name: 'Submit',
      }),
    );

    expect(
      await screen.findByRole('status'),
    ).toHaveTextContent(
      'Registration submitted. Check your email',
    );
  });

  it('FECT012 - displays registration errors', async () => {
    mocks.register.mockRejectedValueOnce(
      new Error('Account already exists.'),
    );

    renderAt('/register');

    const user = await enterRegistrationDetails();

    await user.click(
      screen.getByRole('button', {
        name: 'Submit',
      }),
    );

    expect(
      await screen.findByRole('alert'),
    ).toHaveTextContent('Account already exists.');
  });
});

describe('Login component', () => {
  it('FECT013 - displays the login form', () => {
    renderAt('/login');

    expect(
      screen.getByRole('heading', {
        name: 'Log in',
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByLabelText('Email'),
    ).toBeRequired();

    expect(
      screen.getByLabelText('Password'),
    ).toBeRequired();
  });

  it('FECT014 - configures login password autocomplete', () => {
    renderAt('/login');

    expect(
      screen.getByLabelText('Password'),
    ).toHaveAttribute(
      'autocomplete',
      'current-password',
    );

    expect(
      screen.getByLabelText('Password'),
    ).toHaveAttribute('type', 'password');
  });

  it('FECT015 - submits credentials and opens the dashboard', async () => {
    renderAt('/login');

    const user = await enterLoginCredentials();

    await user.click(
      screen.getByRole('button', {
        name: 'Submit',
      }),
    );

    expect(mocks.login).toHaveBeenCalledWith(
      'tester@example.com',
      'TestPassword2026!',
    );

    expect(
      await screen.findByRole('heading', {
        name: 'Welcome, Test',
      }),
    ).toBeInTheDocument();

    expect(window.location.pathname).toBe('/dashboard');
  });

  it('FECT016 - displays invalid credential errors', async () => {
    mocks.login.mockRejectedValueOnce(
      new Error('Authentication failed or session expired.'),
    );

    renderAt('/login');

    const user = await enterLoginCredentials();

    await user.click(
      screen.getByRole('button', {
        name: 'Submit',
      }),
    );

    expect(
      await screen.findByRole('alert'),
    ).toHaveTextContent(
      'Authentication failed or session expired.',
    );

    expect(window.location.pathname).toBe('/login');
  });

  it('FECT017 - disables form controls during login', async () => {
    let finishLogin!: () => void;

    mocks.login.mockImplementationOnce(
      () =>
        new Promise<Profile>(resolve => {
          finishLogin = () => resolve(profile);
        }),
    );

    renderAt('/login');

    const user = await enterLoginCredentials();

    await user.click(
      screen.getByRole('button', {
        name: 'Submit',
      }),
    );

    expect(
      screen.getByRole('button', {
        name: 'Please wait...',
      }),
    ).toBeDisabled();

    expect(
      screen.getByLabelText('Email'),
    ).toBeDisabled();

    expect(
      screen.getByLabelText('Password'),
    ).toBeDisabled();

    await act(async () => {
      updateSession(profile);
      finishLogin();
    });

    expect(
      await screen.findByRole('heading', {
        name: 'Welcome, Test',
      }),
    ).toBeInTheDocument();
  });
});

describe('Dashboard and session controls', () => {
  it('FECT018 - redirects anonymous dashboard visitors', async () => {
    renderAt('/dashboard');

    expect(
      await screen.findByRole('heading', {
        name: 'Log in',
      }),
    ).toBeInTheDocument();

    expect(window.location.pathname).toBe('/login');
  });

  it('FECT019 - displays authenticated user information', () => {
    renderAt('/dashboard', profile);

    expect(
      screen.getByRole('heading', {
        name: 'Welcome, Test',
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByText(profile.email),
    ).toBeInTheDocument();

    expect(
      screen.getByText('Timezone: Europe/Budapest'),
    ).toBeInTheDocument();
  });

  it('FECT020 - redirects authenticated users away from login', async () => {
    renderAt('/login', profile);

    expect(
      await screen.findByRole('heading', {
        name: 'Welcome, Test',
      }),
    ).toBeInTheDocument();

    expect(window.location.pathname).toBe('/dashboard');
  });

  it('FECT021 - logs out and removes dashboard access', async () => {
    renderAt('/dashboard', profile);

    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', {
        name: 'Log out',
      }),
    );

    expect(mocks.logout).toHaveBeenCalledTimes(1);

    expect(
      await screen.findByRole('heading', {
        name: 'Log in',
      }),
    ).toBeInTheDocument();

    expect(
      screen.queryByText(profile.email),
    ).not.toBeInTheDocument();
  });

  it('FECT022 - reacts to external session invalidation', async () => {
    renderAt('/dashboard', profile);

    act(() => {
      updateSession(null);
    });

    await waitFor(() => {
      expect(window.location.pathname).toBe('/login');
    });

    expect(
      screen.queryByText(profile.email),
    ).not.toBeInTheDocument();
  });
});

describe('Email verification components', () => {
  it('FECT023 - displays missing verification token errors', () => {
    renderAt('/verify-email');

    expect(
      screen.getByText(
        'Missing or invalid verification link.',
      ),
    ).toBeInTheDocument();

    expect(mocks.verify).not.toHaveBeenCalled();
  });

  it('FECT024 - submits verification email resend requests', async () => {
    renderAt('/resend-verification');

    const user = userEvent.setup();

    expect(
      screen.queryByLabelText('Password'),
    ).not.toBeInTheDocument();

    await user.type(
      screen.getByLabelText('Email'),
      'tester@example.com',
    );

    await user.click(
      screen.getByRole('button', {
        name: 'Submit',
      }),
    );

    expect(mocks.resend).toHaveBeenCalledWith(
      'tester@example.com',
    );

    expect(
      await screen.findByRole('status'),
    ).toHaveTextContent(
      'If eligible, your account will receive a verification email.',
    );
  });

  it('FECT025 - displays verification resend errors', async () => {
    mocks.resend.mockRejectedValueOnce(
      new Error('Too many requests. Please try later.'),
    );

    renderAt('/resend-verification');

    fireEvent.change(
      screen.getByLabelText('Email'),
      {
        target: {
          value: 'tester@example.com',
        },
      },
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Submit',
      }),
    );

    expect(
      await screen.findByRole('alert'),
    ).toHaveTextContent(
      'Too many requests. Please try later.',
    );
  });
});
