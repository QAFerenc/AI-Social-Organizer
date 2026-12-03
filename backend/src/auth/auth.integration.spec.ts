import 'reflect-metadata';
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { BadRequestException, ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { UsersService } from '../users/users.service.js';
import { AuthService } from './auth.service.js';
import type { EmailService } from '../email/email.service.js';
import { PasswordService, PASSWORD_CONFIG } from './password.service.js';

describe('AuthService - Integration Tests', () => {
  let prisma: PrismaService;
  let usersService: UsersService;
  let authService: AuthService;
  let passwordService: PasswordService;
  const testRunId = randomUUID();
  const testEmails = Array.from({ length: 16 }, (_, i) => `auth-it-${i + 81}-${testRunId}@example.com`);
  function emailFor(id: number): string {
    return testEmails[id - 81]!;
  }
  function registrationData(email: string) {
    return { email, password: 'IntegrationPassword2026!', firstName: 'Integration', lastName: 'Tester', timezone: 'Europe/Budapest' };
  }
  async function registerAndRead(id: number, password?: string) {
    const input = registrationData(emailFor(id));
    if (password !== undefined) input.password = password;
    const result = await authService.register(input);
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: result.id } });
    return { input, result, stored };
  }
  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    usersService = new UsersService(prisma);
    passwordService = new PasswordService();
    authService = new AuthService(usersService, passwordService, { sendVerificationEmail: vi.fn().mockResolvedValue(undefined) } as unknown as EmailService);
  }, 60000);
  afterEach(() => { vi.restoreAllMocks(); });
  afterAll(async () => {
    if (!prisma) return;
    try {
      await prisma.user.deleteMany({ where: { email: { in: testEmails } } });
    } finally { await prisma.$disconnect(); }
  }, 60000);

  it('IT081 - blocks registration when secure hashing fails', async () => {
    const email = emailFor(81);
    vi.spyOn(passwordService, 'hashPassword').mockRejectedValue(new Error('Simulated hashing failure'));
    await expect(authService.register(registrationData(email))).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
  }, 60000);

  it('IT082 - persists normalized registration with real hashing', async () => {
    const email = emailFor(82);
    const input = registrationData(email);
    const result = await authService.register({ ...input, email: `  ${email.toUpperCase()}  `, firstName: '  Integration  ', lastName: '  Tester  ' });
    expect(result.id).toBeDefined();
    expect(result.email).toBe(email);
    expect(result.firstName).toBe('Integration');
    expect(result.lastName).toBe('Tester');
    expect(result.emailVerified).toBe(false);
    expect(result.isActive).toBe(true);
    expect(result.timezone).toBe('Europe/Budapest');
    expect(result).not.toHaveProperty('passwordHash');
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: result.id } });
    expect(stored.email).toBe(email);
    expect(stored.passwordHash).not.toBe(input.password);
    expect(await passwordService.verifyPassword(input.password, stored.passwordHash)).toBe(true);
  }, 60000);

  it('IT083 - rejects duplicate normalized email addresses', async () => {
    const email = emailFor(83);
    await authService.register(registrationData(email));
    await expect(authService.register({ ...registrationData(email), email: `  ${email.toUpperCase()}  ` })).rejects.toBeInstanceOf(ConflictException);
    expect(await prisma.user.count({ where: { email } })).toBe(1);
  }, 60000);

  it('IT084 - prevents concurrent duplicate registrations', async () => {
    const email = emailFor(84);
    const original = usersService.findByEmail.bind(usersService);
    let completed = 0;
    let release!: () => void;
    const barrier = new Promise<void>(resolve => { release = resolve; });
    vi.spyOn(usersService, 'findByEmail').mockImplementation(async inputEmail => {
      try {
        const result = await original(inputEmail);
        completed += 1;
        if (completed === 2) release();
        await barrier;
        return result;
      } catch (error) { release(); throw error; }
    });
    const results = await Promise.allSettled([
      authService.register(registrationData(email)),
      authService.register({ ...registrationData(email), email: email.toUpperCase() }),
    ]);
    expect(completed).toBe(2);
    const successful = results.filter(result => result.status === 'fulfilled');
    const rejected = results.filter(result => result.status === 'rejected');
    expect(successful).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toBeInstanceOf(ConflictException);
    expect(await prisma.user.count({ where: { email } })).toBe(1);
  }, 60000);

  it('IT085 - applies default timezone and protects password fields', async () => {
    const email = emailFor(85);
    const result = await authService.register({ ...registrationData(email), timezone: undefined });
    expect(result.timezone).toBe('UTC');
    expect(result).not.toHaveProperty('password');
    expect(result).not.toHaveProperty('passwordHash');
    const byId = await usersService.findById(result.id);
    const byEmail = await usersService.findByEmail(email);
    expect(byId?.timezone).toBe('UTC');
    expect(byEmail?.id).toBe(result.id);
    expect(byId).not.toHaveProperty('passwordHash');
    expect(byEmail).not.toHaveProperty('passwordHash');
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: result.id } });
    expect(stored.timezone).toBe('UTC');
    expect(stored.emailVerified).toBe(false);
  }, 60000);

  it('IT086 - stores a valid Argon2id hash', async () => {
    const { stored } = await registerAndRead(86);
    expect(stored.passwordHash).toMatch(/^\$argon2id\$v=19\$/);
  }, 60000);
  it('IT087 - never stores the plaintext password in the user record', async () => {
    const { input, stored } = await registerAndRead(87);
    expect(stored.passwordHash).not.toBe(input.password);
    expect(JSON.stringify(stored)).not.toContain(input.password);
  }, 60000);
  it('IT088 - verifies the correct password against the stored hash', async () => {
    const { input, stored } = await registerAndRead(88);
    expect(await passwordService.verifyPassword(input.password, stored.passwordHash)).toBe(true);
  }, 60000);
  it('IT089 - rejects an incorrect password', async () => {
    const { stored } = await registerAndRead(89);
    expect(await passwordService.verifyPassword('WrongPassword2026!', stored.passwordHash)).toBe(false);
  }, 60000);
  it('IT090 - generates unique hashes for identical passwords', async () => {
    const first = await registerAndRead(90);
    const second = await registerAndRead(96);
    expect(first.input.password).toBe(second.input.password);
    expect(first.stored.passwordHash).not.toBe(second.stored.passwordHash);
    expect(first.stored.passwordHash.split('$')[4]).not.toBe(second.stored.passwordHash.split('$')[4]);
    expect(await passwordService.verifyPassword(first.input.password, first.stored.passwordHash)).toBe(true);
    expect(await passwordService.verifyPassword(second.input.password, second.stored.passwordHash)).toBe(true);
  }, 60000);
  it('IT091 - rejects invalid passwords without database insertion', async () => {
    const email = emailFor(91);
    await expect(authService.register({ ...registrationData(email), password: 'short' })).rejects.toBeInstanceOf(BadRequestException);
    expect(await prisma.user.count({ where: { email } })).toBe(0);
  }, 60000);
  it('IT092 - preserves password whitespace', async () => {
    const password = '  IntegrationPassword2026!  ';
    const { stored } = await registerAndRead(92, password);
    expect(await passwordService.verifyPassword(password, stored.passwordHash)).toBe(true);
    expect(await passwordService.verifyPassword(password.trim(), stored.passwordHash)).toBe(false);
  }, 60000);
  it('IT093 - protects password fields in service responses', async () => {
    const { input, result } = await registerAndRead(93);
    const byId = await usersService.findById(result.id);
    const byEmail = await usersService.findByEmail(input.email);
    for (const user of [result, byId, byEmail]) {
      expect(user?.id).toBe(result.id);
      expect(user).not.toHaveProperty('password');
      expect(user).not.toHaveProperty('passwordHash');
    }
  }, 60000);
  it('IT094 - verifies stored cryptographic parameters', async () => {
    const { stored } = await registerAndRead(94);
    const parts = stored.passwordHash.split('$');
    expect(parts[1]).toBe('argon2id');
    expect(parts[2]).toBe(`v=${PASSWORD_CONFIG.version}`);
    expect(parts[3]).toBe(`m=${PASSWORD_CONFIG.memoryCost},t=${PASSWORD_CONFIG.timeCost},p=${PASSWORD_CONFIG.parallelism}`);
    expect(Buffer.from(parts[4]!, 'base64')).toHaveLength(PASSWORD_CONFIG.saltLength);
    expect(Buffer.from(parts[5]!, 'base64')).toHaveLength(PASSWORD_CONFIG.hashLength);
  }, 60000);
  it('IT095 - checks whether the stored hash requires rehashing', async () => {
    const { stored } = await registerAndRead(95);
    expect(passwordService.needsRehash(stored.passwordHash)).toBe(false);
  }, 60000);
});
