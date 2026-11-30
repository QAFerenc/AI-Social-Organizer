
import 'reflect-metadata';
import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  vi,
} from 'vitest';

import {
  ConflictException,
  ValidationPipe,
} from '@nestjs/common';

import type {
  INestApplication,
} from '@nestjs/common';

import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { AuthModule } from './auth.module.js';
import { UsersService } from '../users/users.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

const validInput = {
  email: 'api-user@example.com',
  password: 'ApiTestPassword2026!',
  firstName: 'API',
  lastName: 'Tester',
  timezone: 'Europe/Budapest',
};

const mockUser = {
  id: 'api-test-user-001',
  email: 'api-user@example.com',
  firstName: 'API',
  lastName: 'Tester',
  timezone: 'Europe/Budapest',
  emailVerified: false,
  isActive: true,
};

function configureValidation(
  app: INestApplication,
) {
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: false,
      },
      validationError: {
        target: false,
        value: false,
      },
    }),
  );
}

describe('AuthController - HTTP API Tests', () => {
  let app: INestApplication;

  const authServiceMock = {
    register: vi.fn(),
  };

  beforeAll(async () => {
    const moduleRef =
      await Test.createTestingModule({
        controllers: [AuthController],
        providers: [
          {
            provide: AuthService,
            useValue: authServiceMock,
          },
        ],
      }).compile();

    app = moduleRef.createNestApplication();

    configureValidation(app);

    await app.init();
  });

  beforeEach(() => {
    vi.resetAllMocks();

    authServiceMock.register.mockResolvedValue(
      mockUser,
    );
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('API001 - returns 201 for valid registration with mocked service', async () => {
    const response = await request(
      app.getHttpServer(),
    )
      .post('/auth/register')
      .send({
        ...validInput,
        email: '  API-USER@EXAMPLE.COM  ',
        firstName: '  API  ',
      })
      .expect(201);

    expect(response.body).toEqual(mockUser);

    expect(
      authServiceMock.register,
    ).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        email: 'api-user@example.com',
        firstName: 'API',
        password: validInput.password,
      }),
    );

    expect(response.body).not.toHaveProperty(
      'password',
    );

    expect(response.body).not.toHaveProperty(
      'passwordHash',
    );
  });

  it('API002 - returns 400 for invalid email', async () => {
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        ...validInput,
        email: 'invalid-email',
      })
      .expect(400);

    expect(
      authServiceMock.register,
    ).not.toHaveBeenCalled();
  });

  it('API003 - rejects unauthorized registration properties', async () => {
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        ...validInput,
        isAdmin: true,
        emailVerified: true,
      })
      .expect(400);

    expect(
      authServiceMock.register,
    ).not.toHaveBeenCalled();
  });

  it('API004 - returns 409 for duplicate email', async () => {
    authServiceMock.register.mockRejectedValue(
      new ConflictException(
        'An account with this email already exists',
      ),
    );

    await request(app.getHttpServer())
      .post('/auth/register')
      .send(validInput)
      .expect(409);
  });
});

describe('AuthModule - Registration Security', () => {
  it('API005 - keeps public registration endpoint disabled', async () => {
    const usersServiceMock = {
      findByEmail: vi.fn(),
      create: vi.fn(),
    };

    const moduleRef =
      await Test.createTestingModule({
        imports: [AuthModule],
        providers: [
          {
            provide: PrismaService,
            useValue: {},
          },
        ],
      })
        .overrideProvider(UsersService)
        .useValue(usersServiceMock)
        .compile();

    const app =
      moduleRef.createNestApplication();

    configureValidation(app);

    try {
      await app.init();

      await request(app.getHttpServer())
        .post('/auth/register')
        .send(validInput)
        .expect(404);

      expect(
        usersServiceMock.findByEmail,
      ).not.toHaveBeenCalled();

      expect(
        usersServiceMock.create,
      ).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
});
