import { randomUUID } from 'node:crypto';

import {
  beforeAll,
  afterAll,
  describe,
  expect,
  it,
} from 'vitest';

import { PrismaService } from '../prisma/prisma.service.js';
import { UsersService } from './users.service.js';

describe('UsersService Database Integration', () => {
  let prisma: PrismaService;
  let service: UsersService;

  const testEmail = `integration-${randomUUID()}@example.com`;

  const testUserData = {
    email: testEmail,
    passwordHash: 'integration-test-placeholder',
    firstName: 'Integration',
    lastName: 'Test',
  };

  let userId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();

    service = new UsersService(prisma);

    const user = await service.create(testUserData);
    userId = user.id;
  }, 30000);

  afterAll(async () => {
    if (prisma) {
      try {
        await prisma.user.deleteMany({
          where: { email: testEmail },
        });
      } finally {
        await prisma.$disconnect();
      }
    }
  }, 30000);

  it('IT-001: should persist a new user', async () => {
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    expect(user).not.toBeNull();
    expect(user?.email).toBe(testEmail);
    expect(user?.firstName).toBe('Integration');
    expect(user?.lastName).toBe('Test');
  });

  it('IT-002: should retrieve a user by UUID', async () => {
    const user = await service.findById(userId);

    expect(user?.id).toBe(userId);
    expect(user?.email).toBe(testEmail);
    expect(user).not.toHaveProperty('passwordHash');
  });

  it('IT-003: should retrieve a user by normalized email', async () => {
    const user = await service.findByEmail(
      ` ${testEmail.toUpperCase()} `,
    );

    expect(user?.id).toBe(userId);
  });

  it('IT-004: should retrieve users', async () => {
    const users = await service.findAll();

    expect(users.some(user => user.id === userId))
      .toBe(true);

    expect(users.every(user => !('passwordHash' in user)))
      .toBe(true);
  });

  it('IT-005: should reject duplicate email addresses', async () => {
    await expect(
      service.create(testUserData),
    ).rejects.toMatchObject({
      code: 'P2002',
    });
  });

  it('IT-006: should deactivate a user', async () => {
    const user = await service.deactivate(userId);

    expect(user.isActive).toBe(false);

    const storedUser = await service.findById(userId);

    expect(storedUser?.isActive).toBe(false);
  });

  it('IT-007: should return null for a nonexistent user', async () => {
    const user = await service.findById(randomUUID());

    expect(user).toBeNull();
  });

  it('IT-008: should apply default model values', async () => {
    const user = await service.findById(userId);

    expect(user?.emailVerified).toBe(false);
    expect(user?.timezone).toBe('UTC');
    expect(user?.createdAt).toBeInstanceOf(Date);
    expect(user?.updatedAt).toBeInstanceOf(Date);
  });
});