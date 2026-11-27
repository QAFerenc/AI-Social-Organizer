import { Test, TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { UsersService } from './users.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('UsersService', () => {
  let service: UsersService;

  const mockPrismaService = {
    user: {
      create: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
  };

  const mockUser = {
    id: '61d15d62-cadd-483a-a320-90045f0f4f3f',
    email: 'test@example.com',
    firstName: 'Test',
    lastName: 'User',
    emailVerified: false,
    timezone: 'UTC',
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const createUserData = {
    email: 'test@example.com',
    passwordHash: 'mock-password-hash',
    firstName: 'Test',
    lastName: 'User',
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          UsersService,
          {
            provide: PrismaService,
            useValue: mockPrismaService,
          },
        ],
      }).compile();

    service = module.get<UsersService>(UsersService);
  });

  it('UT-005: should create a new user', async () => {
    mockPrismaService.user.create.mockResolvedValue(mockUser);

    const result = await service.create(createUserData);

    expect(result).toEqual(mockUser);
    expect(result).not.toHaveProperty('passwordHash');

    expect(mockPrismaService.user.create)
      .toHaveBeenCalledWith({
        data: createUserData,
        omit: { passwordHash: true },
      });
  });

  it('UT-006: should normalize email address', async () => {
    mockPrismaService.user.create.mockResolvedValue(mockUser);

    await service.create({
      ...createUserData,
      email: '  TEST@EXAMPLE.COM  ',
    });

    expect(mockPrismaService.user.create)
      .toHaveBeenCalledWith({
        data: {
          ...createUserData,
          email: 'test@example.com',
        },
        omit: { passwordHash: true },
      });
  });

  it('UT-007: should find a user by UUID', async () => {
    mockPrismaService.user.findUnique
      .mockResolvedValue(mockUser);

    const result = await service.findById(mockUser.id);

    expect(result).toEqual(mockUser);

    expect(mockPrismaService.user.findUnique)
      .toHaveBeenCalledWith({
        where: { id: mockUser.id },
        omit: { passwordHash: true },
      });
  });

  it('UT-008: should find a user by email', async () => {
    mockPrismaService.user.findUnique
      .mockResolvedValue(mockUser);

    const result = await service.findByEmail(
      ' TEST@EXAMPLE.COM ',
    );

    expect(result).toEqual(mockUser);

    expect(mockPrismaService.user.findUnique)
      .toHaveBeenCalledWith({
        where: { email: 'test@example.com' },
        omit: { passwordHash: true },
      });
  });

  it('UT-009: should retrieve all users', async () => {
    mockPrismaService.user.findMany
      .mockResolvedValue([mockUser]);

    const result = await service.findAll();

    expect(result).toEqual([mockUser]);

    expect(mockPrismaService.user.findMany)
      .toHaveBeenCalledWith({
        omit: { passwordHash: true },
      });
  });

  it('UT-010: should deactivate a user', async () => {
    mockPrismaService.user.update.mockResolvedValue({
      ...mockUser,
      isActive: false,
    });

    const result = await service.deactivate(mockUser.id);

    expect(result.isActive).toBe(false);

    expect(mockPrismaService.user.update)
      .toHaveBeenCalledWith({
        where: { id: mockUser.id },
        data: { isActive: false },
        omit: { passwordHash: true },
      });
  });

  it('UT-011: should return null for a nonexistent user', async () => {
    mockPrismaService.user.findUnique
      .mockResolvedValue(null);

    const result = await service.findByEmail(
      'nonexistent@example.com',
    );

    expect(result).toBeNull();
  });

  it('UT-012: should propagate duplicate email errors', async () => {
    const duplicateError = Object.assign(
      new Error('Unique constraint failed'),
      { code: 'P2002' },
    );

    mockPrismaService.user.create
      .mockRejectedValueOnce(duplicateError);

    await expect(
      service.create(createUserData),
    ).rejects.toMatchObject({
      code: 'P2002',
    });
  });
});