import 'reflect-metadata';
import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
} from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { AuthService } from './auth.service.js';
import type { EmailService } from '../email/email.service.js';
import type { PasswordService } from './password.service.js';
import { AuthController } from './auth.controller.js';
import { RegisterDto } from './dto/register.dto.js';
import type { UsersService } from '../users/users.service.js';

const validInput = {
  email: 'user@example.com',
  password: 'ExamplePassword2026!',
  firstName: 'John',
  lastName: 'Smith',
  timezone: 'Europe/Budapest',
};

const mockUser = {
  id: 'user-001',
  email: 'user@example.com',
  firstName: 'John',
  lastName: 'Smith',
  timezone: 'Europe/Budapest',
  emailVerified: false,
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

async function validateInput(
  input: Record<string, unknown>,
) {
  const dto = plainToInstance(RegisterDto, input);

  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
    validationError: {
      target: false,
      value: false,
    },
  });

  return { dto, errors };
}

describe('RegisterDto - Unit Tests', () => {
  it('UT147 - accepts valid registration data', async () => {
    const { errors } = await validateInput(validInput);

    expect(errors).toHaveLength(0);
  });

  it('UT148 - normalizes email to lowercase', async () => {
    const { dto, errors } = await validateInput({
      ...validInput,
      email: 'USER@EXAMPLE.COM',
    });

    expect(errors).toHaveLength(0);
    expect(dto.email).toBe('user@example.com');
  });

  it('UT149 - trims email whitespace', async () => {
    const { dto, errors } = await validateInput({
      ...validInput,
      email: '  user@example.com  ',
    });

    expect(errors).toHaveLength(0);
    expect(dto.email).toBe('user@example.com');
  });

  it('UT150 - rejects invalid email format', async () => {
    const { errors } = await validateInput({
      ...validInput,
      email: 'invalid-email',
    });

    expect(errors.some(
      error => error.property === 'email',
    )).toBe(true);
  });

  it('UT151 - rejects missing email', async () => {
    const { errors } = await validateInput({
      ...validInput,
      email: undefined,
    });

    expect(errors.some(
      error => error.property === 'email',
    )).toBe(true);
  });

  it('UT152 - rejects numeric email', async () => {
    const { errors } = await validateInput({
      ...validInput,
      email: 12345,
    });

    expect(errors.some(
      error => error.property === 'email',
    )).toBe(true);
  });

  it('UT153 - rejects short password', async () => {
    const { errors } = await validateInput({
      ...validInput,
      password: 'short',
    });

    expect(errors.some(
      error => error.property === 'password',
    )).toBe(true);
  });

  it('UT154 - accepts minimum password length', async () => {
    const { errors } = await validateInput({
      ...validInput,
      password: 'a'.repeat(12),
    });

    expect(errors).toHaveLength(0);
  });

  it('UT155 - accepts maximum password length', async () => {
    const { errors } = await validateInput({
      ...validInput,
      password: 'a'.repeat(128),
    });

    expect(errors).toHaveLength(0);
  });

  it('UT156 - rejects excessive password length', async () => {
    const { errors } = await validateInput({
      ...validInput,
      password: 'a'.repeat(129),
    });

    expect(errors.some(
      error => error.property === 'password',
    )).toBe(true);
  });

  it('UT157 - preserves password whitespace', async () => {
    const password = '  ExamplePassword2026!  ';

    const { dto, errors } = await validateInput({
      ...validInput,
      password,
    });

    expect(errors).toHaveLength(0);
    expect(dto.password).toBe(password);
  });

  it('UT158 - rejects missing password', async () => {
    const { errors } = await validateInput({
      ...validInput,
      password: undefined,
    });

    expect(errors.some(
      error => error.property === 'password',
    )).toBe(true);
  });

  it('UT159 - trims first name', async () => {
    const { dto, errors } = await validateInput({
      ...validInput,
      firstName: '  John  ',
    });

    expect(errors).toHaveLength(0);
    expect(dto.firstName).toBe('John');
  });

  it('UT160 - trims last name', async () => {
    const { dto, errors } = await validateInput({
      ...validInput,
      lastName: '  Smith  ',
    });

    expect(errors).toHaveLength(0);
    expect(dto.lastName).toBe('Smith');
  });

  it('UT161 - rejects empty first name', async () => {
    const { errors } = await validateInput({
      ...validInput,
      firstName: '',
    });

    expect(errors.some(
      error => error.property === 'firstName',
    )).toBe(true);
  });

  it('UT162 - rejects whitespace-only last name', async () => {
    const { errors } = await validateInput({
      ...validInput,
      lastName: '   ',
    });

    expect(errors.some(
      error => error.property === 'lastName',
    )).toBe(true);
  });

  it('UT163 - rejects excessively long names', async () => {
    const { errors } = await validateInput({
      ...validInput,
      firstName: 'a'.repeat(101),
      lastName: 'b'.repeat(101),
    });

    expect(errors.some(
      error => error.property === 'firstName',
    )).toBe(true);

    expect(errors.some(
      error => error.property === 'lastName',
    )).toBe(true);
  });

  it('UT164 - accepts omitted timezone', async () => {
    const { errors } = await validateInput({
      ...validInput,
      timezone: undefined,
    });

    expect(errors).toHaveLength(0);
  });

  it('UT165 - rejects invalid timezone', async () => {
    const { errors } = await validateInput({
      ...validInput,
      timezone: 'Invalid/Timezone',
    });

    expect(errors.some(
      error => error.property === 'timezone',
    )).toBe(true);
  });

  it('UT166 - rejects unauthorized extra properties', async () => {
    const { errors } = await validateInput({
      ...validInput,
      isAdmin: true,
      emailVerified: true,
    });

    expect(errors.some(
      error => error.property === 'isAdmin',
    )).toBe(true);

    expect(errors.some(
      error => error.property === 'emailVerified',
    )).toBe(true);
  });
});

describe('AuthService - Unit Tests', () => {
  let service: AuthService;

  const usersServiceMock = {
    findByEmail: vi.fn(),
    create: vi.fn(),
  };

  const passwordServiceMock = {
    hashPassword: vi.fn(),
  };

  function mockPasswordHashing() {
    return passwordServiceMock.hashPassword.mockResolvedValue('mock-password-hash');
  }

  beforeEach(() => {
    vi.resetAllMocks();

    usersServiceMock.findByEmail.mockResolvedValue(null);
    usersServiceMock.create.mockResolvedValue(mockUser);

    mockPasswordHashing();

    service = new AuthService(
      usersServiceMock as unknown as UsersService,
      passwordServiceMock as unknown as PasswordService,
      { sendVerificationEmail: vi.fn().mockResolvedValue(undefined) } as unknown as EmailService,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('UT167 - rejects invalid registration data', async () => {
    await expect(
      service.register({
        ...validInput,
        email: 'invalid-email',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(
      usersServiceMock.findByEmail,
    ).not.toHaveBeenCalled();

    expect(
      usersServiceMock.create,
    ).not.toHaveBeenCalled();
  });

  it('UT168 - rejects existing email address', async () => {
    usersServiceMock.findByEmail.mockResolvedValue(
      mockUser,
    );

    await expect(
      service.register(validInput),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(
      usersServiceMock.create,
    ).not.toHaveBeenCalled();
  });

  it('UT169 - blocks registration when secure hashing fails', async () => {
    passwordServiceMock.hashPassword.mockRejectedValue(new Error('Hashing failed'));
    await expect(
      service.register(validInput),
    ).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );

    expect(
      usersServiceMock.create,
    ).not.toHaveBeenCalled();
  });

  it('UT170 - normalizes email before database lookup', async () => {
    await expect(service.register({
      ...validInput,
      email: '  USER@EXAMPLE.COM  ',
    })).resolves.toEqual(mockUser);

    expect(usersServiceMock.findByEmail).toHaveBeenCalledWith('user@example.com');
  });

  it('UT171 - creates user with mocked password hashing', async () => {
    const hashSpy = mockPasswordHashing();

    const result = await service.register(validInput);

    expect(hashSpy).toHaveBeenCalledWith(
      validInput.password,
    );

    expect(
      usersServiceMock.create,
    ).toHaveBeenCalledWith({
      email: 'user@example.com',
      passwordHash: 'mock-password-hash',
      firstName: 'John',
      lastName: 'Smith',
      timezone: 'Europe/Budapest',
      emailVerified: false,
      isActive: true,
      emailVerificationTokens: { create: { email: 'user@example.com', tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/), createdAt: expect.any(Date), expiresAt: expect.any(Date) } },
    });

    expect(result).toEqual(mockUser);
  });

  it('UT172 - uses UTC as default timezone', async () => {
    mockPasswordHashing();

    await service.register({
      ...validInput,
      timezone: undefined,
    });

    expect(
      usersServiceMock.create,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        timezone: 'UTC',
      }),
    );
  });

  it('UT173 - trims names before persistence', async () => {
    mockPasswordHashing();

    await service.register({
      ...validInput,
      firstName: '  John  ',
      lastName: '  Smith  ',
    });

    expect(
      usersServiceMock.create,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        firstName: 'John',
        lastName: 'Smith',
      }),
    );
  });

  it('UT174 - handles concurrent duplicate email errors', async () => {
    mockPasswordHashing();

    usersServiceMock.create.mockRejectedValue({
      code: 'P2002',
    });

    await expect(
      service.register(validInput),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('UT175 - propagates unexpected database errors', async () => {
    mockPasswordHashing();

    const databaseError = new Error(
      'Database connection failed',
    );

    usersServiceMock.create.mockRejectedValue(
      databaseError,
    );

    await expect(
      service.register(validInput),
    ).rejects.toBe(databaseError);
  });

  it('UT176 - returns sanitized user without password fields', async () => {
    mockPasswordHashing();

    const result = await service.register(validInput);

    expect(result).not.toHaveProperty('password');
    expect(result).not.toHaveProperty('passwordHash');
    expect(result.emailVerified).toBe(false);
    expect(result.isActive).toBe(true);
  });

  it('UT207 - does not hash invalid registration input', async () => {
    await expect(service.register({ ...validInput, password: 'short' }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(passwordServiceMock.hashPassword).not.toHaveBeenCalled();
  });

  it('UT208 - does not hash a duplicate account password', async () => {
    usersServiceMock.findByEmail.mockResolvedValue(mockUser);
    await expect(service.register(validInput)).rejects.toBeInstanceOf(ConflictException);
    expect(passwordServiceMock.hashPassword).not.toHaveBeenCalled();
  });

  it('UT209 - passes password whitespace unchanged to hashing', async () => {
    const password = '  ExamplePassword2026!  ';
    await service.register({ ...validInput, password });
    expect(passwordServiceMock.hashPassword).toHaveBeenCalledExactlyOnceWith(password);
  });

  it('UT210 - preserves password validation exceptions', async () => {
    const error = new BadRequestException('Invalid password');
    passwordServiceMock.hashPassword.mockRejectedValue(error);
    await expect(service.register(validInput)).rejects.toBe(error);
    expect(usersServiceMock.create).not.toHaveBeenCalled();
  });

  it('UT211 - hides internal hashing error details', async () => {
    passwordServiceMock.hashPassword.mockRejectedValue(new Error('Internal hashing failure'));
    await expect(service.register(validInput)).rejects.toMatchObject({
      message: 'Secure password processing is temporarily unavailable',
    });
    expect(usersServiceMock.create).not.toHaveBeenCalled();
  });

});

describe('AuthController - Unit Tests', () => {
  let controller: AuthController;

  const authServiceMock = {
    register: vi.fn(),
  };

  beforeEach(() => {
    vi.resetAllMocks();

    authServiceMock.register.mockResolvedValue(
      mockUser,
    );

    controller = new AuthController(
      authServiceMock as unknown as AuthService,
    );
  });

  it('UT177 - delegates registration to AuthService', async () => {
    await controller.register(validInput);

    expect(
      authServiceMock.register,
    ).toHaveBeenCalledExactlyOnceWith(validInput);
  });

  it('UT178 - returns registered user', async () => {
    const result = await controller.register(validInput);

    expect(result).toEqual(mockUser);
  });

  it('UT179 - propagates invalid input exception', async () => {
    authServiceMock.register.mockRejectedValue(
      new BadRequestException(
        'Invalid registration data',
      ),
    );

    await expect(
      controller.register(validInput),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('UT180 - propagates duplicate email exception', async () => {
    authServiceMock.register.mockRejectedValue(
      new ConflictException(
        'Email already exists',
      ),
    );

    await expect(
      controller.register(validInput),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('UT181 - propagates registration unavailable exception', async () => {
    authServiceMock.register.mockRejectedValue(
      new ServiceUnavailableException(
        'Registration unavailable',
      ),
    );

    await expect(
      controller.register(validInput),
    ).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
