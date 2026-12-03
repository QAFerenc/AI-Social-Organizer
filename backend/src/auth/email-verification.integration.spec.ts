import 'reflect-metadata';
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { UsersService } from '../users/users.service.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';
import { EmailService } from '../email/email.service.js';
import { EmailVerificationService } from './email-verification.service.js';

describe('Email verification PostgreSQL integration', () => {
  let prisma: PrismaService;
  let service: EmailVerificationService;
  const emails: string[] = [];
  function nextEmail() { const email = `verify-it-${randomUUID()}@example.com`; emails.push(email); return email; }
  async function account() { return prisma.user.create({ data: { email: nextEmail(), passwordHash: 'test-only', firstName: 'Test', lastName: 'Verification' } }); }
  async function fixture() { const user = await account(); const issued = await service.issueToken(user.id); return { user, ...issued }; }
  async function age(userId: string) { await prisma.emailVerificationToken.updateMany({ where: { userId }, data: { createdAt: new Date(Date.now() - 120000) } }); }
  beforeAll(async () => { prisma = new PrismaService(); await prisma.$connect(); service = new EmailVerificationService(prisma); }, 60000);
  afterAll(async () => { if (!prisma) return; try { await prisma.user.deleteMany({ where: { email: { in: emails } } }); } finally { await prisma.$disconnect(); } }, 60000);
  it('IT096 - persists hash and expiry', async () => { const f = await fixture(); const r = await prisma.emailVerificationToken.findUniqueOrThrow({ where: { tokenHash: service.hashToken(f.token) } }); expect(r.userId).toBe(f.user.id); expect(r.expiresAt.getTime() - r.createdAt.getTime()).toBe(86400000); expect(JSON.stringify(r)).not.toContain(f.token); }, 60000);
  it('IT097 - verifies account', async () => { const f = await fixture(); await service.verifyToken(f.token); expect((await prisma.user.findUniqueOrThrow({ where: { id: f.user.id } })).emailVerified).toBe(true); }, 60000);
  it('IT098 - consumes token once', async () => { const f = await fixture(); await service.verifyToken(f.token); await expect(service.verifyToken(f.token)).rejects.toBeInstanceOf(BadRequestException); expect((await prisma.emailVerificationToken.findUniqueOrThrow({ where: { tokenHash: service.hashToken(f.token) } })).consumedAt).not.toBeNull(); }, 60000);
  it('IT099 - rejects expired token', async () => { const f = await fixture(); await prisma.emailVerificationToken.updateMany({ where: { userId: f.user.id }, data: { expiresAt: new Date(Date.now() - 1000) } }); await expect(service.verifyToken(f.token)).rejects.toBeInstanceOf(BadRequestException); }, 60000);
  it('IT100 - rejects revoked token', async () => { const f = await fixture(); await prisma.emailVerificationToken.updateMany({ where: { userId: f.user.id }, data: { revokedAt: new Date() } }); await expect(service.verifyToken(f.token)).rejects.toBeInstanceOf(BadRequestException); }, 60000);
  it('IT101 - rejects inactive account', async () => { const f = await fixture(); await prisma.user.update({ where: { id: f.user.id }, data: { isActive: false } }); await expect(service.verifyToken(f.token)).rejects.toBeInstanceOf(BadRequestException); }, 60000);
  it('IT102 - rejects changed email', async () => { const f = await fixture(); await prisma.user.update({ where: { id: f.user.id }, data: { email: nextEmail() } }); await expect(service.verifyToken(f.token)).rejects.toBeInstanceOf(BadRequestException); }, 60000);
  it('IT103 - rejects unknown account', async () => { await expect(service.issueToken(randomUUID())).rejects.toBeInstanceOf(NotFoundException); }, 60000);
  it('IT104 - rejects issuing to verified account', async () => { const f = await fixture(); await service.verifyToken(f.token); await expect(service.issueToken(f.user.id)).rejects.toBeInstanceOf(ConflictException); }, 60000);
  it('IT105 - enforces resend cooldown', async () => { const f = await fixture(); await expect(service.issueToken(f.user.id)).rejects.toMatchObject({ status: 429 }); }, 60000);
  it('IT106 - replacement revokes old token', async () => { const f = await fixture(); await age(f.user.id); const next = await service.issueToken(f.user.id); await expect(service.verifyToken(f.token)).rejects.toBeInstanceOf(BadRequestException); await expect(service.verifyToken(next.token)).resolves.toEqual({ emailVerified: true }); }, 60000);
  it('IT107 - enforces five tokens per hour', async () => { const f = await fixture(); for (let i = 0; i < 4; i++) { await age(f.user.id); await service.issueToken(f.user.id); } await age(f.user.id); await expect(service.issueToken(f.user.id)).rejects.toMatchObject({ status: 429 }); }, 60000);
  it('IT108 - concurrent verification succeeds once', async () => { const f = await fixture(); const results = await Promise.allSettled([service.verifyToken(f.token), service.verifyToken(f.token)]); expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1); expect(results.filter(r => r.status === 'rejected')).toHaveLength(1); }, 60000);
  it('IT109 - registration persists token before mocked delivery', async () => { const mail = new EmailService(); const spy = vi.spyOn(mail, 'sendVerificationEmail').mockImplementation(async (email, token) => { const r = await prisma.emailVerificationToken.findUniqueOrThrow({ where: { tokenHash: service.hashToken(token) } }); expect(r.email).toBe(email); }); const auth = new AuthService(new UsersService(prisma), new PasswordService(), mail); const user = await auth.register({ email: nextEmail(), password: 'TestPassword2026!', firstName: 'Test', lastName: 'User' }); expect(spy).toHaveBeenCalledTimes(1); const raw = spy.mock.calls[0]![1]; expect(await prisma.emailVerificationToken.count({ where: { userId: user.id, tokenHash: service.hashToken(raw) } })).toBe(1); expect(JSON.stringify(user)).not.toContain(raw); }, 60000);
  it('IT110 - nested registration rolls back on token collision', async () => { const f = await fixture(); const email = nextEmail(); const users = new UsersService(prisma); await expect(users.create({ email, passwordHash: 'test-only', firstName: 'Test', lastName: 'User', emailVerificationTokens: { create: { email, tokenHash: service.hashToken(f.token), expiresAt: new Date(Date.now() + 86400000) } } })).rejects.toMatchObject({ code: 'P2002' }); expect(await prisma.user.count({ where: { email } })).toBe(0); }, 60000);
});
