
import 'reflect-metadata';
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  afterEach,
  vi,
} from 'vitest';
import {
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import { UsersService } from '../users/users.service.js';
import { AuthService } from './auth.service.js';

describe('AuthService - Integration Tests', () => {
  let prisma: PrismaService;
  let usersService: UsersService;
  let authService: AuthService;

  const testRunId = randomUUID();

  const testEmails = [
    `auth-blocked-${testRunId}@example.com`,
    `auth-create-${testRunId}@example.com`,
    `auth-duplicate-${testRunId}@example.com`,
    `auth-concurrent-${testRunId}@example.com`,
    `auth-default-${testRunId}@example.com`,
  ];

  function registrationData(email: string) {
    return {
      email,
      password: 'IntegrationPassword2026!',
      firstName: 'Integration',
      lastName: 'Tester',
      timezone: 'Europe/Budapest',
    };
  }

  function mockPasswordHashing() {
    return vi.spyOn(
      authService as unknown as {
        hashPassword(
          password: string,
        ): Promise<string>;
      },
      'hashPassword',
    ).mockResolvedValue(
      'integration-test-only-hash',
    );
  }

  beforeAll(async () => {
    prisma = new PrismaService();

    await prisma.$connect();

    usersService = new UsersService(prisma);
    authService = new AuthService(usersService);
  }, 60000);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    if (!prisma) {
      return;
    }

    try {
      await prisma.user.deleteMany({
        where: {
          email: {
            in: testEmails,
          },
        },
      });
    } finally {
      await prisma.$disconnect();
    }
  }, 60000);

  it('IT081 - blocks registration without secure password hashing', async () => {
    const email = testEmails[0]!;

    await expect(
      authService.register(
        registrationData(email),
      ),
    ).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );

    const user = await prisma.user.findUnique({
      where: { email },
    });

    expect(user).toBeNull();
  }, 60000);

  it('IT082 - persists registration with mocked password hashing', async () => {
    mockPasswordHashing();

    const email = testEmails[1]!;

    const result = await authService.register({
      ...registrationData(email),
      email: `  ${email.toUpperCase()}  `,
      firstName: '  Integration  ',
      lastName: '  Tester  ',
    });

    expect(result.id).toBeDefined();
    expect(result.email).toBe(email);
    expect(result.firstName).toBe('Integration');
    expect(result.lastName).toBe('Tester');
    expect(result.emailVerified).toBe(false);
    expect(result.isActive).toBe(true);
    expect(result.timezone).toBe('Europe/Budapest');

    expect(result).not.toHaveProperty(
      'passwordHash',
    );

    const storedUser =
      await prisma.user.findUniqueOrThrow({
        where: { id: result.id },
      });

    expect(storedUser.email).toBe(email);

    expect(storedUser.passwordHash).toBe(
      'integration-test-only-hash',
    );

    expect(storedUser.passwordHash).not.toBe(
      registrationData(email).password,
    );
  }, 60000);

  it('IT083 - rejects duplicate normalized email addresses', async () => {
    mockPasswordHashing();

    const email = testEmails[2]!;

    await authService.register(
      registrationData(email),
    );

    await expect(
      authService.register({
        ...registrationData(email),
        email: `  ${email.toUpperCase()}  `,
      }),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );

    const count = await prisma.user.count({
      where: { email },
    });

    expect(count).toBe(1);
  }, 60000);

  it('IT084 - prevents concurrent duplicate registrations', async () => {
    mockPasswordHashing();

    const email = testEmails[3]!;

    const originalFindByEmail =
      usersService.findByEmail.bind(usersService);

    let completedLookups = 0;
    let releaseLookups!: () => void;

    const lookupBarrier = new Promise<void>(
      resolve => {
        releaseLookups = resolve;
      },
    );

    vi.spyOn(
      usersService,
      'findByEmail',
    ).mockImplementation(async inputEmail => {
      const result =
        await originalFindByEmail(inputEmail);

      completedLookups += 1;

      if (completedLookups === 2) {
        releaseLookups();
      }

      await lookupBarrier;

      return result;
    });

    const results = await Promise.allSettled([
      authService.register(
        registrationData(email),
      ),
      authService.register({
        ...registrationData(email),
        email: email.toUpperCase(),
      }),
    ]);

    const successful = results.filter(
      result => result.status === 'fulfilled',
    );

    const rejected = results.filter(
      result => result.status === 'rejected',
    );

    expect(successful).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    expect(rejected[0]?.reason).toBeInstanceOf(
      ConflictException,
    );

    const count = await prisma.user.count({
      where: { email },
    });

    expect(count).toBe(1);
  }, 60000);

  it('IT085 - applies default timezone and protects password fields', async () => {
    mockPasswordHashing();

    const email = testEmails[4]!;

    const result = await authService.register({
      ...registrationData(email),
      timezone: undefined,
    });

    expect(result.timezone).toBe('UTC');

    expect(result).not.toHaveProperty(
      'password',
    );

    expect(result).not.toHaveProperty(
      'passwordHash',
    );

    const userById =
      await usersService.findById(result.id);

    const userByEmail =
      await usersService.findByEmail(email);

    expect(userById?.timezone).toBe('UTC');
    expect(userByEmail?.id).toBe(result.id);

    expect(userById).not.toHaveProperty(
      'passwordHash',
    );

    expect(userByEmail).not.toHaveProperty(
      'passwordHash',
    );

    const storedUser =
      await prisma.user.findUniqueOrThrow({
        where: { id: result.id },
      });

    expect(storedUser.timezone).toBe('UTC');
    expect(storedUser.emailVerified).toBe(false);
  }, 60000);
});
