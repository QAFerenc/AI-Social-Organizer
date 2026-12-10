import {
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';

import type { FormEvent } from 'react';

import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useNavigate,
} from 'react-router-dom';

import { api, authApi } from './api/auth-api';
import * as session from './auth/session-manager';

import './App.css';

const message = (error: unknown) =>
  error instanceof Error
    ? error.message
    : 'Request failed.';

function Home() {
  const [status, setStatus] = useState('');

  async function checkBackend() {
    setStatus('Checking...');

    try {
      const result = await api<unknown>('/health');
      setStatus(JSON.stringify(result, null, 2));
    } catch (error) {
      setStatus(message(error));
    }
  }

  return (
    <section className="panel">
      <h2>System status</h2>

      <button onClick={checkBackend}>
        Check Backend
      </button>

      <pre>{status}</pre>
    </section>
  );
}

interface AuthFormProps {
  mode: 'register' | 'login' | 'resend';
}

function AuthForm({ mode }: AuthFormProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const navigate = useNavigate();

  async function submit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (busy) {
      return;
    }

    setBusy(true);
    setError('');
    setSuccess('');

    const data = new FormData(event.currentTarget);

    const email = String(data.get('email')).trim();
    const password = String(data.get('password') ?? '');

    try {
      if (mode === 'login') {
        await session.login(email, password);

        navigate('/dashboard', { replace: true });
      } else if (mode === 'register') {
        await authApi.register({
          email,
          password,
          firstName: String(data.get('firstName')).trim(),
          lastName: String(data.get('lastName')).trim(),
          timezone:
            Intl.DateTimeFormat().resolvedOptions().timeZone ||
            'UTC',
        });

        setSuccess(
          'Registration submitted. Check your email or request a new verification email.',
        );
      } else {
        await authApi.resend(email);

        setSuccess(
          'If eligible, your account will receive a verification email.',
        );
      }
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <h2>
        {mode === 'register'
          ? 'Create account'
          : mode === 'login'
            ? 'Log in'
            : 'Resend verification'}
      </h2>

      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          {mode === 'register' && (
            <>
              <label>
                First name
                <input
                  name="firstName"
                  required
                  maxLength={100}
                  autoComplete="given-name"
                />
              </label>

              <label>
                Last name
                <input
                  name="lastName"
                  required
                  maxLength={100}
                  autoComplete="family-name"
                />
              </label>
            </>
          )}

          <label>
            Email
            <input
              name="email"
              type="email"
              required
              maxLength={254}
              autoComplete="email"
            />
          </label>

          {mode !== 'resend' && (
            <label>
              Password
              <input
                name="password"
                type="password"
                required
                minLength={mode === 'register' ? 12 : 1}
                maxLength={128}
                autoComplete={
                  mode === 'register'
                    ? 'new-password'
                    : 'current-password'
                }
              />
            </label>
          )}

          <button type="submit">
            {busy ? 'Please wait...' : 'Submit'}
          </button>
        </fieldset>
      </form>

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      {success && <p role="status">{success}</p>}

      <Link to="/resend-verification">
        Need a verification email?
      </Link>
    </section>
  );
}

// Capture the verification token before React StrictMode mounts.
const verificationToken =
  location.pathname === '/verify-email'
    ? new URLSearchParams(location.hash.slice(1)).get('token')
    : null;

if (
  location.pathname === '/verify-email' &&
  location.hash
) {
  history.replaceState(
    history.state,
    '',
    location.pathname + location.search,
  );
}

function Verify() {
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  async function verifyEmail() {
    if (!verificationToken || busy) {
      return;
    }

    setBusy(true);

    try {
      await authApi.verify(verificationToken);
      setStatus('Email verified.');
    } catch (error) {
      setStatus(message(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <h2>Verify email</h2>

      {verificationToken &&
      /^[a-f0-9]{64}$/.test(verificationToken) ? (
        <button
          disabled={busy || status === 'Email verified.'}
          onClick={verifyEmail}
        >
          Verify email
        </button>
      ) : (
        <p>Missing or invalid verification link.</p>
      )}

      <p role="status">{status}</p>

      <Link to="/login">Log in</Link>
    </section>
  );
}

function Dashboard() {
  const { profile, loading } = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
  );

  if (loading) {
    return <p role="status">Restoring session...</p>;
  }

  if (!profile) {
    return <Navigate to="/login" replace />;
  }

  return (
    <section className="panel">
      <h2>Welcome, {profile.firstName}</h2>

      <p>{profile.email}</p>

      <p>Timezone: {profile.timezone}</p>
    </section>
  );
}

function Shell() {
  const { profile, loading } = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
  );

  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void session.restore().catch(() => undefined);

    const timer = window.setInterval(
      session.checkSession,
      60000,
    );

    function onVisibilityChange() {
      if (document.visibilityState === 'visible') {
        session.checkSession();
      }
    }

    window.addEventListener(
      'focus',
      session.checkSession,
    );

    document.addEventListener(
      'visibilitychange',
      onVisibilityChange,
    );

    return () => {
      window.clearInterval(timer);

      window.removeEventListener(
        'focus',
        session.checkSession,
      );

      document.removeEventListener(
        'visibilitychange',
        onVisibilityChange,
      );
    };
  }, []);

  async function handleLogout() {
    if (busy) {
      return;
    }

    setBusy(true);
    setError('');

    try {
      await session.logout();
    } catch (error) {
      setError(
        'Server logout could not be confirmed. ' +
          message(error),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="container">
      <h1>AI Social Organizer</h1>

      <p>
        Intelligent personal and social scheduling assistant
      </p>

      <nav>
        <Link to="/">Home</Link>

        {profile ? (
          <>
            <Link to="/dashboard">Dashboard</Link>

            <button
              disabled={busy}
              onClick={handleLogout}
            >
              Log out
            </button>
          </>
        ) : (
          <>
            <Link to="/register">Register</Link>
            <Link to="/login">Log in</Link>
          </>
        )}
      </nav>

      {error && <p role="alert">{error}</p>}

      {loading ? (
        <p role="status">Restoring session...</p>
      ) : (
        <Routes>
          <Route path="/" element={<Home />} />

          <Route
            path="/register"
            element={
              <AuthForm key="register" mode="register" />
            }
          />

          <Route
            path="/login"
            element={
              profile ? (
                <Navigate to="/dashboard" replace />
              ) : (
                <AuthForm key="login" mode="login" />
              )
            }
          />

          <Route
            path="/resend-verification"
            element={
              <AuthForm key="resend" mode="resend" />
            }
          />

          <Route
            path="/verify-email"
            element={<Verify />}
          />

          <Route
            path="/dashboard"
            element={<Dashboard />}
          />

          <Route
            path="*"
            element={<Navigate to="/" replace />}
          />
        </Routes>
      )}

      <footer>
        AI Social Organizer — Version 1.0.0
      </footer>
    </main>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Shell />
    </BrowserRouter>
  );
}
