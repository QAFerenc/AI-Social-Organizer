import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { BadRequestException, ConflictException, NotFoundException, HttpException, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { EmailVerificationService, createVerificationToken } from './email-verification.service.js';
import { VerificationResendService } from './verification-resend.service.js';
import { EmailService } from '../email/email.service.js';
import { createEmailVerificationMessage } from '../email/email-verification.template.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { UsersService } from '../users/users.service.js';

const token = 'a'.repeat(64);
const email = 'test@example.com';
const expires = new Date('2030-01-01T00:00:00Z');
const tx = { user: { findUnique: vi.fn(), updateMany: vi.fn() }, emailVerificationToken: { findFirst: vi.fn(), count: vi.fn(), updateMany: vi.fn(), create: vi.fn(), findUnique: vi.fn() } };
const transaction = vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx));
const service = new EmailVerificationService({ $transaction: transaction } as unknown as PrismaService);
const user = { id: 'user-id', email, isActive: true, emailVerified: false };
const users = { findByEmail: vi.fn() };
const verification = { issueToken: vi.fn() };
const mail = { sendVerificationEmail: vi.fn() };
const resend = new VerificationResendService(users as unknown as UsersService, verification as unknown as EmailVerificationService, mail as unknown as EmailService);
const generic = { message: 'If an eligible account exists, a verification email may be sent.' };
beforeEach(() => {
  vi.clearAllMocks();
  tx.user.findUnique.mockResolvedValue(user);
  tx.user.updateMany.mockResolvedValue({ count: 1 });
  tx.emailVerificationToken.findFirst.mockResolvedValue(null);
  tx.emailVerificationToken.count.mockResolvedValue(0);
  tx.emailVerificationToken.updateMany.mockResolvedValue({ count: 1 });
  tx.emailVerificationToken.create.mockResolvedValue({});
  tx.emailVerificationToken.findUnique.mockResolvedValue({ id: 'token-id', userId: user.id, email, user, expiresAt: expires, consumedAt: null, revokedAt: null });
  users.findByEmail.mockResolvedValue(user);
  verification.issueToken.mockResolvedValue({ token, email, expiresAt: expires });
  mail.sendVerificationEmail.mockResolvedValue(undefined);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe('Verification security unit tests', () => {
  it('UT212 - generates 256-bit hex token', () => expect(service.generateToken()).toMatch(/^[a-f0-9]{64}$/));
  it('UT213 - generates distinct tokens', () => expect(new Set(Array.from({ length: 100 }, () => service.generateToken())).size).toBe(100));
  it('UT214 - hashes with SHA256', () => expect(service.hashToken(token)).toBe(createHash('sha256').update(token).digest('hex')));
  it('UT215 - hash differs from token', () => expect(service.hashToken(token)).not.toBe(token));
  it('UT216 - initial token lifetime is 24 hours', () => { const t = createVerificationToken(); expect(t.expiresAt.getTime() - t.createdAt.getTime()).toBe(86400000); });
  it('UT217 - initial token hash matches', () => { const t = createVerificationToken(); expect(t.tokenHash).toBe(service.hashToken(t.token)); });
  it('UT218 - accepts valid token', () => expect(service.isValidTokenFormat(token)).toBe(true));
  it('UT219 - rejects short token', () => expect(service.isValidTokenFormat(token.slice(1))).toBe(false));
  it('UT220 - rejects uppercase token', () => expect(service.isValidTokenFormat(token.toUpperCase())).toBe(false));
  it('UT221 - rejects non-string token', () => expect(service.isValidTokenFormat(null)).toBe(false));
  it('UT222 - malformed token avoids DB', async () => { await expect(service.verifyToken('bad')).rejects.toBeInstanceOf(BadRequestException); expect(transaction).not.toHaveBeenCalled(); });
  it('UT223 - rejects missing token record', async () => { tx.emailVerificationToken.findUnique.mockResolvedValueOnce(null); await expect(service.verifyToken(token)).rejects.toBeInstanceOf(BadRequestException); });
  it('UT224 - rejects missing account', async () => { tx.user.findUnique.mockResolvedValueOnce(null); await expect(service.issueToken(user.id)).rejects.toBeInstanceOf(NotFoundException); });
  it('UT225 - rejects verified account', async () => { tx.user.findUnique.mockResolvedValueOnce({ ...user, emailVerified: true }); await expect(service.issueToken(user.id)).rejects.toBeInstanceOf(ConflictException); });
  it('UT226 - enforces cooldown', async () => { tx.emailVerificationToken.findFirst.mockResolvedValueOnce({ createdAt: new Date() }); await expect(service.issueToken(user.id)).rejects.toMatchObject({ status: 429 }); });
  it('UT227 - enforces hourly limit', async () => { tx.emailVerificationToken.count.mockResolvedValueOnce(5); await expect(service.issueToken(user.id)).rejects.toMatchObject({ status: 429 }); });
  it('UT228 - stores only token hash', async () => { const issued = await service.issueToken(user.id); expect(tx.emailVerificationToken.create).toHaveBeenCalledWith({ data: expect.objectContaining({ tokenHash: service.hashToken(issued.token), userId: user.id }) }); expect(JSON.stringify(tx.emailVerificationToken.create.mock.calls)).not.toContain(issued.token); });
  it('UT229 - uses serializable transaction', async () => { await service.issueToken(user.id); expect(transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' }); });
  it('UT230 - verifies and consumes token', async () => { await expect(service.verifyToken(token)).resolves.toEqual({ emailVerified: true }); expect(tx.user.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { emailVerified: true } })); });
  it('UT231 - rejects lost consumption race', async () => { tx.emailVerificationToken.updateMany.mockResolvedValueOnce({ count: 0 }); await expect(service.verifyToken(token)).rejects.toBeInstanceOf(BadRequestException); expect(tx.user.updateMany).not.toHaveBeenCalled(); });
});
function configure() {
  for (const [key, value] of Object.entries({ SMTP_HOST: 'smtp.example.com', SMTP_PORT: '587', SMTP_USER: 'test', SMTP_PASSWORD: 'fake', SMTP_FROM: email, FRONTEND_URL: 'https://example.com' })) vi.stubEnv(key, value);
}
describe('Email configuration and template', () => {
  it('UT232 - uses fragment not query', () => { configure(); const url = new URL(new EmailService().createVerificationUrl(token)); expect(url.search).toBe(''); expect(url.hash).toBe(`#token=${token}`); });
  it('UT233 - rejects invalid token URL', () => { configure(); expect(() => new EmailService().createVerificationUrl('bad')).toThrow(); });
  it('UT234 - rejects missing SMTP host', () => { configure(); vi.stubEnv('SMTP_HOST', ''); expect(() => new EmailService().createVerificationUrl(token)).toThrow(ServiceUnavailableException); });
  it('UT235 - rejects unsupported SMTP port', () => { configure(); vi.stubEnv('SMTP_PORT', '25'); expect(() => new EmailService().createVerificationUrl(token)).toThrow(ServiceUnavailableException); });
  it('UT236 - rejects insecure production URL', () => { configure(); vi.stubEnv('NODE_ENV', 'production'); vi.stubEnv('FRONTEND_URL', 'http://localhost:5173'); expect(() => new EmailService().createVerificationUrl(token)).toThrow(ServiceUnavailableException); });
  it('UT237 - includes link and expiration in plaintext', () => { const m = createEmailVerificationMessage('https://example.com', expires); expect(m.text).toContain('https://example.com'); expect(m.text).toContain(expires.toISOString()); });
  it('UT238 - escapes HTML attribute', () => { const m = createEmailVerificationMessage('https://example.com/?x="<tag>&', expires); expect(m.html).toContain('&quot;&lt;tag&gt;&amp;'); expect(m.html).not.toContain('<tag>'); });
  it('UT239 - delegates verification delivery', async () => { configure(); const s = new EmailService(); const spy = vi.spyOn(s, 'sendEmail').mockResolvedValue(undefined); await s.sendVerificationEmail(email, token, expires); expect(spy).toHaveBeenCalledWith(expect.objectContaining({ to: email, text: expect.stringContaining(token), html: expect.stringContaining(token) })); });
});
describe('Resend security', () => {
  it('UT240 - eligible account sends email', async () => { await expect(resend.resend(email)).resolves.toEqual(generic); expect(mail.sendVerificationEmail).toHaveBeenCalledWith(email, token, expires); });
  it('UT241 - unknown account returns generic response', async () => { users.findByEmail.mockResolvedValueOnce(null); await expect(resend.resend(email)).resolves.toEqual(generic); expect(verification.issueToken).not.toHaveBeenCalled(); });
  it('UT242 - inactive account returns generic response', async () => { users.findByEmail.mockResolvedValueOnce({ ...user, isActive: false }); await expect(resend.resend(email)).resolves.toEqual(generic); expect(mail.sendVerificationEmail).not.toHaveBeenCalled(); });
  it('UT243 - verified account returns generic response', async () => { users.findByEmail.mockResolvedValueOnce({ ...user, emailVerified: true }); await expect(resend.resend(email)).resolves.toEqual(generic); expect(verification.issueToken).not.toHaveBeenCalled(); });
  it('UT244 - cooldown returns generic response', async () => { verification.issueToken.mockRejectedValueOnce(new HttpException('wait', 429)); await expect(resend.resend(email)).resolves.toEqual(generic); expect(mail.sendVerificationEmail).not.toHaveBeenCalled(); });
  it('UT245 - SMTP failure returns generic response', async () => { mail.sendVerificationEmail.mockRejectedValueOnce(new ServiceUnavailableException()); await expect(resend.resend(email)).resolves.toEqual(generic); });
  it('UT246 - unexpected DB error propagates', async () => { const e = new Error('DB'); verification.issueToken.mockRejectedValueOnce(e); await expect(resend.resend(email)).rejects.toBe(e); });
});
