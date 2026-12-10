import { test, expect } from '@playwright/test';

import type {
  BrowserContext,
  Page,
} from '@playwright/test';

const PASSWORD = 'TestPassword2026!';

const firstProfile = {
  id: 'test-user-1',
  email: 'tester1@example.com',
  firstName: 'First',
  lastName: 'Tester',
  timezone: 'Europe/Budapest',
  emailVerified: true,
};

const secondProfile = {
  id: 'test-user-2',
  email: 'tester2@example.com',
  firstName: 'Second',
  lastName: 'Tester',
  timezone: 'Europe/Budapest',
  emailVerified: true,
};

type Profile = typeof firstProfile;

interface MockBackend {
  activeProfile: Profile | null;
  registrationStatus: number;
  resendStatus: number;
  logoutStatus: number;
  expiresIn: number;
  refreshCount: number;
  verificationCount: number;
}

async function installMockBackend(
  context: BrowserContext,
): Promise<MockBackend> {
  const state: MockBackend = {
    activeProfile: null,
    registrationStatus: 201,
    resendStatus: 202,
    logoutStatus: 204,
    expiresIn: 900,
    refreshCount: 0,
    verificationCount: 0,
  };

  function createTokens(profile: Profile) {
    return {
      accessToken: `test-token-${profile.id}`,
      tokenType: 'Bearer',
      expiresIn: state.expiresIn,
    };
  }

  await context.route(
    'http://localhost:3000/**',
    async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;

      const headers = {
        'Access-Control-Allow-Origin':
          'http://localhost:5173',

        'Access-Control-Allow-Credentials':
          'true',

        'Access-Control-Allow-Methods':
          'GET, POST, OPTIONS',

        'Access-Control-Allow-Headers':
          'Content-Type, Authorization',

        'Cache-Control': 'no-store',
      };

      async function send(
        status: number,
        body?: unknown,
      ) {
        await route.fulfill({
          status,
          headers,
          contentType: 'application/json',
          body:
            body === undefined
              ? undefined
              : JSON.stringify(body),
        });
      }

      if (request.method() === 'OPTIONS') {
        await send(204);
        return;
      }

      switch (path) {
        case '/health': {
          await send(200, {
            status: 'UP',
            database: 'UP',
          });

          return;
        }

        case '/auth/register': {
          await send(
            state.registrationStatus,
            state.registrationStatus === 201
              ? { id: 'new-test-user' }
              : { message: 'Registration failed' },
          );

          return;
        }

        case '/auth/login': {
          const body = request.postDataJSON() as {
            email: string;
            password: string;
          };

          const profile = [
            firstProfile,
            secondProfile,
          ].find(
            item => item.email === body.email,
          );

          if (
            !profile ||
            body.password !== PASSWORD
          ) {
            await send(401, {
              message: 'Invalid credentials',
            });

            return;
          }

          state.activeProfile = profile;

          await send(
            200,
            createTokens(profile),
          );

          return;
        }

        case '/auth/refresh': {
          state.refreshCount += 1;

          if (!state.activeProfile) {
            await send(401, {
              message: 'Session expired',
            });

            return;
          }

          await send(
            200,
            createTokens(state.activeProfile),
          );

          return;
        }

        case '/auth/me': {
          const authorization =
            request.headers()['authorization'];

          const profile = state.activeProfile;

          if (
            !profile ||
            authorization !==
              `Bearer test-token-${profile.id}`
          ) {
            await send(401, {
              message: 'Unauthorized',
            });

            return;
          }

          await send(200, profile);

          return;
        }

        case '/auth/logout': {
          const authorization =
            request.headers()['authorization'];

          if (
            !state.activeProfile ||
            authorization !==
              `Bearer test-token-${state.activeProfile.id}`
          ) {
            await send(401, {
              message: 'Unauthorized',
            });

            return;
          }

          if (state.logoutStatus === 204) {
            state.activeProfile = null;

            await send(204);
          } else {
            await send(
              state.logoutStatus,
              { message: 'Logout failed' },
            );
          }

          return;
        }

        case '/auth/verify-email': {
          state.verificationCount += 1;

          const body = request.postDataJSON() as {
            token: string;
          };

          if (
            body.token === 'a'.repeat(64)
          ) {
            await send(200, {
              verified: true,
            });
          } else {
            await send(400, {
              message: 'Invalid token',
            });
          }

          return;
        }

        case '/auth/resend-verification': {
          await send(
            state.resendStatus,
            { accepted: true },
          );

          return;
        }

        default: {
          await send(404, {
            message: 'Not found',
          });
        }
      }
    },
  );

  return state;
}

async function login(
  page: Page,
  profile = firstProfile,
  password = PASSWORD,
) {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });

  await page.getByLabel('Email').fill(
    profile.email,
  );

  await page.getByLabel('Password').fill(
    password,
  );

  await page.getByRole('button', {
    name: 'Submit',
    exact: true,
  }).click();
}

async function expectDashboard(
  page: Page,
  profile = firstProfile,
) {
  await expect(page).toHaveURL(
    /\/dashboard$/,
  );

  await expect(
    page.getByRole('heading', {
      name: `Welcome, ${profile.firstName}`,
    }),
  ).toBeVisible();

  await expect(
    page.getByText(profile.email, {
      exact: true,
    }),
  ).toBeVisible();
}

async function expectLoggedOut(page: Page) {
  await expect(page).toHaveURL(
    /\/login$/,
  );

  await expect(
    page.getByRole('heading', {
      name: 'Log in',
      exact: true,
    }),
  ).toBeVisible();

  await expect(
    page.getByText(firstProfile.email, {
      exact: true,
    }),
  ).not.toBeVisible();

  await expect(
    page.getByText(secondProfile.email, {
      exact: true,
    }),
  ).not.toBeVisible();
}

async function register(page: Page) {
  await page.goto('/register', { waitUntil: 'domcontentloaded' });

  await page.getByLabel('First name').fill(
    'New',
  );

  await page.getByLabel('Last name').fill(
    'Tester',
  );

  await page.getByLabel('Email').fill(
    'new@example.com',
  );

  await page.getByLabel('Password').fill(
    PASSWORD,
  );

  await page.getByRole('button', {
    name: 'Submit',
    exact: true,
  }).click();
}

test.describe('Authentication browser workflows', () => {
  let backend: MockBackend;

  test.beforeEach(async ({ context }) => {
    backend = await installMockBackend(context);
  });

  // FEE2E001

  test('FEE2E001 - loads the application home page', async ({
    page,
  }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    await expect(
      page.getByRole('heading', {
        name: 'AI Social Organizer',
        level: 1,
      }),
    ).toBeVisible();

    await expect(
      page.getByRole('link', {
        name: 'Register',
      }),
    ).toBeVisible();

    await expect(
      page.getByRole('link', {
        name: 'Log in',
      }),
    ).toBeVisible();
  });

  // FEE2E002

  test('FEE2E002 - checks backend availability', async ({
    page,
  }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    await page.getByRole('button', {
      name: 'Check Backend',
    }).click();

    await expect(
      page.locator('pre'),
    ).toContainText('"status": "UP"');
  });

  // FEE2E003

  test('FEE2E003 - registers a new user', async ({
    page,
  }) => {
    await register(page);

    await expect(
      page.getByRole('status'),
    ).toContainText(
      'Registration submitted. Check your email',
    );
  });

  // FEE2E004

  test('FEE2E004 - handles duplicate registration', async ({
    page,
  }) => {
    backend.registrationStatus = 409;

    await register(page);

    await expect(
      page.getByRole('alert'),
    ).toContainText(
      'Account already exists.',
    );
  });

  // FEE2E005

  test('FEE2E005 - rejects invalid login credentials', async ({
    page,
  }) => {
    await login(
      page,
      firstProfile,
      'incorrect-password',
    );

    await expect(
      page.getByRole('alert'),
    ).toContainText(
      'Authentication failed or session expired.',
    );

    await expect(page).toHaveURL(
      /\/login$/,
    );
  });

  // FEE2E006

  test('FEE2E006 - logs in and displays the correct profile', async ({
    page,
  }) => {
    await login(page);

    await expectDashboard(page);

    await expect(
      page.getByText(
        'Timezone: Europe/Budapest',
      ),
    ).toBeVisible();
  });

  // FEE2E007

  test('FEE2E007 - protects the dashboard from anonymous visitors', async ({
    page,
  }) => {
    await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });

    await expectLoggedOut(page);
  });

  // FEE2E008

  test('FEE2E008 - restores authentication after browser reload', async ({
    page,
  }) => {
    await login(page);

    await expectDashboard(page);

    const previousRefreshCount =
      backend.refreshCount;

    await page.reload({ waitUntil: 'domcontentloaded' });

    await expectDashboard(page);

    expect(
      backend.refreshCount,
    ).toBeGreaterThan(
      previousRefreshCount,
    );
  });

  // FEE2E009

  test('FEE2E009 - logs out and blocks protected navigation', async ({
    page,
  }) => {
    await login(page);

    await expectDashboard(page);

    await page.getByRole('button', {
      name: 'Log out',
    }).click();

    await expectLoggedOut(page);

    await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });

    await expectLoggedOut(page);

    expect(
      backend.activeProfile,
    ).toBeNull();
  });

  // FEE2E010

  test('FEE2E010 - verifies email only after explicit user action', async ({
    page,
  }) => {
    const token = 'a'.repeat(64);

    await page.goto(`/verify-email#token=${token}`, { waitUntil: 'domcontentloaded' });

    const verifyButton = page.getByRole(
      'button',
      { name: 'Verify email' },
    );

    await expect(
      verifyButton,
    ).toBeVisible();

    expect(
      backend.verificationCount,
    ).toBe(0);

    expect(
      new URL(page.url()).hash,
    ).toBe('');

    await verifyButton.click();

    await expect(
      page.getByRole('status'),
    ).toHaveText('Email verified.');

    expect(
      backend.verificationCount,
    ).toBe(1);

    await expect(
      verifyButton,
    ).toBeDisabled();
  });

  // FEE2E011

  test('FEE2E011 - rejects missing verification tokens', async ({
    page,
  }) => {
    await page.goto('/verify-email', { waitUntil: 'domcontentloaded' });

    await expect(
      page.getByText(
        'Missing or invalid verification link.',
      ),
    ).toBeVisible();

    expect(
      backend.verificationCount,
    ).toBe(0);
  });

  // FEE2E012

  test('FEE2E012 - requests a new verification email', async ({
    page,
  }) => {
    await page.goto('/resend-verification', { waitUntil: 'domcontentloaded' });

    await page.getByLabel('Email').fill(
      firstProfile.email,
    );

    await page.getByRole('button', {
      name: 'Submit',
      exact: true,
    }).click();

    await expect(
      page.getByRole('status'),
    ).toContainText(
      'If eligible, your account will receive a verification email.',
    );
  });

  // FEE2E013

  test('FEE2E013 - synchronizes logout across two browser tabs', async ({
    page,
    context,
  }) => {
    await login(page);

    await expectDashboard(page);

    const secondTab =
      await context.newPage();

    await secondTab.goto('/dashboard', { waitUntil: 'domcontentloaded' });

    await expectDashboard(secondTab);

    await page.getByRole('button', {
      name: 'Log out',
    }).click();

    await expectLoggedOut(page);

    await expectLoggedOut(secondTab);

    await secondTab.close();
  });

  // FEE2E014 - corrected security behavior

  test('FEE2E014 - prevents automatic account switching across browser tabs', async ({
    page,
    context,
  }) => {
    await login(page);

    await expectDashboard(page);

    const secondTab =
      await context.newPage();

    await secondTab.goto('/dashboard', { waitUntil: 'domcontentloaded' });

    await expectDashboard(secondTab);

    await page.getByRole('button', {
      name: 'Log out',
    }).click();

    await expectLoggedOut(page);

    await expectLoggedOut(secondTab);

    await login(page, secondProfile);

    await expectDashboard(
      page,
      secondProfile,
    );

    await expectLoggedOut(secondTab);

    await expect(
      secondTab.getByRole('button', {
        name: 'Log out',
      }),
    ).not.toBeVisible();

    await secondTab.close();
  });

  // FEE2E015

  test('FEE2E015 - keeps credentials and access tokens out of persistent storage', async ({
    page,
  }) => {
    await login(page);

    await expectDashboard(page);

    const storage = await page.evaluate(() => ({
      local: JSON.stringify(
        Object.entries(localStorage),
      ),

      session: JSON.stringify(
        Object.entries(sessionStorage),
      ),
    }));

    const persistedData =
      storage.local + storage.session;

    expect(
      persistedData,
    ).not.toContain(PASSWORD);

    expect(
      persistedData,
    ).not.toContain(
      `test-token-${firstProfile.id}`,
    );

    expect(
      persistedData,
    ).not.toContain(
      firstProfile.email,
    );

    expect(
      storage.local,
    ).toContain('aso-session-state');
  });

  // FEE2E016 - new security test

  test('FEE2E016 - keeps an invalidated tab logged out after reload', async ({
    page,
    context,
  }) => {
    await login(page);

    await expectDashboard(page);

    const secondTab =
      await context.newPage();

    await secondTab.goto('/dashboard', { waitUntil: 'domcontentloaded' });

    await expectDashboard(secondTab);

    await page.getByRole('button', {
      name: 'Log out',
    }).click();

    await expectLoggedOut(page);

    await expectLoggedOut(secondTab);

    await login(page, secondProfile);

    await expectDashboard(
      page,
      secondProfile,
    );

    const previousRefreshCount =
      backend.refreshCount;

    await secondTab.reload({ waitUntil: 'commit' });

    await expectLoggedOut(secondTab);

    expect(
      backend.refreshCount,
    ).toBe(previousRefreshCount);

    const tabState =
      await secondTab.evaluate(() =>
        sessionStorage.getItem(
          'aso-tab-session-version',
        ),
      );

    expect(tabState).toBe('blocked');

    await secondTab.close();
  });

  // FEE2E017 - new security test

  test('FEE2E017 - permits explicit login in an invalidated tab', async ({
    page,
    context,
  }) => {
    await login(page);

    await expectDashboard(page);

    const secondTab =
      await context.newPage();

    await secondTab.goto('/dashboard', { waitUntil: 'domcontentloaded' });

    await expectDashboard(secondTab);

    await page.getByRole('button', {
      name: 'Log out',
    }).click();

    await expectLoggedOut(page);

    await expectLoggedOut(secondTab);

    await login(
      secondTab,
      secondProfile,
    );

    await expectDashboard(
      secondTab,
      secondProfile,
    );

    await expectLoggedOut(page);

    expect(
      backend.activeProfile,
    ).toEqual(secondProfile);

    await secondTab.close();
  });

  // FEE2E018 - new security test

  test('FEE2E018 - blocks local authentication after failed server logout', async ({
    page,
  }) => {
    await login(page);

    await expectDashboard(page);

    backend.logoutStatus = 503;

    await page.getByRole('button', {
      name: 'Log out',
    }).click();

    await expectLoggedOut(page);

    await expect(
      page.getByRole('alert'),
    ).toContainText(
      'Server logout could not be confirmed.',
    );

    const previousRefreshCount =
      backend.refreshCount;

    await page.reload({ waitUntil: 'domcontentloaded' });

    await expectLoggedOut(page);

    expect(
      backend.refreshCount,
    ).toBe(previousRefreshCount);

    expect(
      backend.activeProfile,
    ).not.toBeNull();

    const sharedState =
      await page.evaluate(() =>
        JSON.parse(
          localStorage.getItem(
            'aso-session-state',
          )!,
        ),
      );

    expect(
      sharedState.blocked,
    ).toBe(true);
  });

  // FEE2E019 - new security test

  test('FEE2E019 - restores authentication in a newly opened tab', async ({
    page,
    context,
  }) => {
    await login(page);

    await expectDashboard(page);

    const previousRefreshCount =
      backend.refreshCount;

    const newTab =
      await context.newPage();

    await newTab.goto('/dashboard', { waitUntil: 'domcontentloaded' });

    await expectDashboard(newTab);

    expect(
      backend.refreshCount,
    ).toBeGreaterThan(
      previousRefreshCount,
    );

    const originalVersion =
      await page.evaluate(() =>
        sessionStorage.getItem(
          'aso-tab-session-version',
        ),
      );

    const newTabVersion =
      await newTab.evaluate(() =>
        sessionStorage.getItem(
          'aso-tab-session-version',
        ),
      );

    expect(originalVersion).not.toBeNull();

    expect(newTabVersion)
      .toBe(originalVersion);

    await newTab.close();
  });

  // FEE2E020 - new security test

  test('FEE2E020 - persists only non-sensitive session coordination identifiers', async ({
    page,
  }) => {
    await login(page);

    await expectDashboard(page);

    const storage =
      await page.evaluate(() => ({
        shared: localStorage.getItem(
          'aso-session-state',
        ),

        tab: sessionStorage.getItem(
          'aso-tab-session-version',
        ),
      }));

    expect(storage.shared)
      .not.toBeNull();

    expect(storage.tab)
      .not.toBeNull();

    const sharedState =
      JSON.parse(storage.shared!) as {
        version: string;
        blocked: boolean;
      };

    expect(
      Object.keys(sharedState).sort(),
    ).toEqual([
      'blocked',
      'version',
    ]);

    expect(
      sharedState.blocked,
    ).toBe(false);

    expect(
      storage.tab,
    ).toBe(sharedState.version);

    expect(
      sharedState.version,
    ).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );

    const persisted =
      storage.shared + storage.tab;

    expect(
      persisted,
    ).not.toContain(PASSWORD);

    expect(
      persisted,
    ).not.toContain(
      firstProfile.email,
    );

    expect(
      persisted,
    ).not.toContain(
      `test-token-${firstProfile.id}`,
    );
  });
});