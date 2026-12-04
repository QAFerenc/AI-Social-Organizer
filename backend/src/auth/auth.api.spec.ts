import { AuthRateLimitMiddleware } from './auth-rate-limit.middleware.js';
import 'reflect-metadata';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { ConflictException, ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { AuthModule } from './auth.module.js';
import { EmailService } from '../email/email.service.js';
import { PasswordService } from './password.service.js';
import { UsersService } from '../users/users.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

const validInput = {
  email: 'api-user@example.com', password: 'ApiTestPassword2026!',
  firstName: 'API', lastName: 'Tester', timezone: 'Europe/Budapest',
};
const mockUser = {
  id: 'api-test-user-001', email: validInput.email, firstName: 'API',
  lastName: 'Tester', timezone: 'Europe/Budapest', emailVerified: false, isActive: true,
};
function configureValidation(app: INestApplication) {
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true, forbidNonWhitelisted: true, transform: true,
    transformOptions: { enableImplicitConversion: false },
    validationError: { target: false, value: false },
  }));
}

describe('AuthController - HTTP API Tests', () => {
  let app: INestApplication;
  const authServiceMock = { register: vi.fn() };
  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: authServiceMock }],
    }).compile();
    app = moduleRef.createNestApplication();
    configureValidation(app);
    await app.init();
  });
  beforeEach(() => {
    vi.resetAllMocks();
    authServiceMock.register.mockResolvedValue(mockUser);
  });
  afterAll(async () => { if (app) await app.close(); });
  it('API001 - returns 201 for valid registration with mocked service', async () => {
    const response = await request(app.getHttpServer()).post('/auth/register')
      .send({ ...validInput, email: '  API-USER@EXAMPLE.COM  ', firstName: '  API  ' }).expect(201);
    expect(response.body).toEqual(mockUser);
    expect(authServiceMock.register).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      email: validInput.email, firstName: 'API', password: validInput.password,
    }));
    expect(response.body).not.toHaveProperty('password');
    expect(response.body).not.toHaveProperty('passwordHash');
  });
  it('API002 - returns 400 for invalid email', async () => {
    await request(app.getHttpServer()).post('/auth/register').send({ ...validInput, email: 'invalid-email' }).expect(400);
    expect(authServiceMock.register).not.toHaveBeenCalled();
  });
  it('API003 - rejects unauthorized registration properties', async () => {
    await request(app.getHttpServer()).post('/auth/register').send({ ...validInput, isAdmin: true, emailVerified: true }).expect(400);
    expect(authServiceMock.register).not.toHaveBeenCalled();
  });
  it('API004 - returns 409 for duplicate email', async () => {
    authServiceMock.register.mockRejectedValue(new ConflictException('An account with this email already exists'));
    await request(app.getHttpServer()).post('/auth/register').send(validInput).expect(409);
  });
});

describe('AuthModule - Registration Security', () => {
  it('API005 - rejects invalid public registration before persistence', async () => {
    const usersServiceMock = { findByEmail: vi.fn(), create: vi.fn() };
    const moduleRef = await Test.createTestingModule({
      imports: [AuthModule], providers: [{ provide: PrismaService, useValue: {} }],
    }).overrideProvider(PrismaService).useValue({ $queryRaw: vi.fn().mockResolvedValue([{ count: 1 }]), $executeRaw: vi.fn().mockResolvedValue(0) }).overrideProvider(UsersService).useValue(usersServiceMock).overrideProvider(AuthRateLimitMiddleware).useValue({ use: (_req: unknown, _res: unknown, next: () => void) => next() }).compile();
    const app = moduleRef.createNestApplication();
    configureValidation(app);
    try {
      await app.init();
      await request(app.getHttpServer()).post('/auth/register').send({...validInput, email: 'invalid'}).expect(400);
      expect(usersServiceMock.findByEmail).not.toHaveBeenCalled();
      expect(usersServiceMock.create).not.toHaveBeenCalled();
    } finally { await app.close(); }
  });
});

describe('AuthController - Password Security HTTP Tests', () => {
  let app: INestApplication;
  let passwordService: PasswordService;
  const usersServiceMock = { findByEmail: vi.fn(), create: vi.fn() };
  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [AuthService, PasswordService, { provide: EmailService, useValue: { sendVerificationEmail: vi.fn().mockResolvedValue(undefined) } }, { provide: UsersService, useValue: usersServiceMock }],
    }).compile();
    passwordService = moduleRef.get(PasswordService);
    app = moduleRef.createNestApplication();
    configureValidation(app);
    await app.init();
  });
  beforeEach(() => {
    vi.resetAllMocks();
    usersServiceMock.findByEmail.mockResolvedValue(null);
    usersServiceMock.create.mockResolvedValue(mockUser);
  });
  afterEach(() => { vi.restoreAllMocks(); });
  afterAll(async () => { if (app) await app.close(); });
  function register(input = validInput) {
    return request(app.getHttpServer()).post('/auth/register').send(input);
  }
  function submittedHash(): string {
    expect(usersServiceMock.create).toHaveBeenCalledTimes(1);
    const data = usersServiceMock.create.mock.calls[0]?.[0] as { passwordHash: string };
    expect(typeof data.passwordHash).toBe('string');
    return data.passwordHash;
  }
  function simulateHashFailure() {
    return vi.spyOn(passwordService, 'hashPassword').mockRejectedValue(new Error('Internal hashing failure'));
  }
  it('API006 - registers with real Argon2id hashing', async () => {
    const response = await register().expect(201);
    expect(response.body).toEqual(mockUser);
    const hash = submittedHash();
    expect(hash).toMatch(/^\$argon2id\$/);
    expect(hash).not.toBe(validInput.password);
    expect(await passwordService.verifyPassword(validInput.password, hash)).toBe(true);
    expect(usersServiceMock.create).toHaveBeenCalledWith(expect.objectContaining({ email: validInput.email, emailVerified: false }));
  });
  it('API007 - excludes password hash from HTTP response', async () => {
    const response = await register().expect(201);
    expect(response.body).not.toHaveProperty('passwordHash');
    expect(response.text).not.toContain(submittedHash());
  });
  it('API008 - excludes plaintext password from HTTP response', async () => {
    const response = await register().expect(201);
    expect(response.body).not.toHaveProperty('password');
    expect(response.text).not.toContain(validInput.password);
    expect(usersServiceMock.create.mock.calls[0]?.[0]).not.toHaveProperty('password');
  });
  it('API009 - rejects passwords shorter than 12 characters', async () => {
    const spy = vi.spyOn(passwordService, 'hashPassword');
    await register({ ...validInput, password: 'a'.repeat(11) }).expect(400);
    expect(spy).not.toHaveBeenCalled();
    expect(usersServiceMock.create).not.toHaveBeenCalled();
  });
  it('API010 - rejects passwords longer than 128 characters', async () => {
    const spy = vi.spyOn(passwordService, 'hashPassword');
    await register({ ...validInput, password: 'a'.repeat(129) }).expect(400);
    expect(spy).not.toHaveBeenCalled();
    expect(usersServiceMock.create).not.toHaveBeenCalled();
  });
  it('API011 - preserves password whitespace', async () => {
    const password = `  ${validInput.password}  `;
    await register({ ...validInput, password }).expect(201);
    const hash = submittedHash();
    expect(await passwordService.verifyPassword(password, hash)).toBe(true);
    expect(await passwordService.verifyPassword(password.trim(), hash)).toBe(false);
  });
  it('API012 - rejects duplicate registration without hashing', async () => {
    usersServiceMock.findByEmail.mockResolvedValue(mockUser);
    const spy = vi.spyOn(passwordService, 'hashPassword');
    await register({ ...validInput, email: '  API-USER@EXAMPLE.COM  ' }).expect(409);
    expect(usersServiceMock.findByEmail).toHaveBeenCalledWith(validInput.email);
    expect(spy).not.toHaveBeenCalled();
    expect(usersServiceMock.create).not.toHaveBeenCalled();
  });
  it('API013 - returns 503 when hashing fails', async () => {
    const spy = simulateHashFailure();
    await register().expect(503);
    expect(spy).toHaveBeenCalledExactlyOnceWith(validInput.password);
  });
  it('API014 - hides internal hashing error details', async () => {
    simulateHashFailure();
    const response = await register().expect(503);
    expect(response.body.message).toBe('Secure password processing is temporarily unavailable');
    expect(response.text).not.toContain('Internal hashing failure');
    expect(response.text).not.toContain(validInput.password);
    expect(response.body).not.toHaveProperty('stack');
  });
  it('API015 - prevents persistence when hashing fails', async () => {
    simulateHashFailure();
    await register().expect(503);
    expect(usersServiceMock.findByEmail).toHaveBeenCalledWith(validInput.email);
    expect(usersServiceMock.create).not.toHaveBeenCalled();
  });
});
