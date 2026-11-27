import { Test, TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PrismaService } from './prisma/prisma.service.js';

describe('AppController', () => {
  let appController: AppController;

  const mockPrismaService = {
    $queryRaw: vi.fn(),
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    mockPrismaService.$queryRaw.mockResolvedValue([
      { result: 1 },
    ]);

    const app: TestingModule =
      await Test.createTestingModule({
        controllers: [AppController],
        providers: [
          AppService,
          {
            provide: PrismaService,
            useValue: mockPrismaService,
          },
        ],
      }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('root', () => {
    it('should return "Hello World!"', () => {
      expect(appController.getHello()).toBe('Hello World!');
    });
  });

  describe('health', () => {
    it('should return application status UP', () => {
      const result = appController.getHealth();

      expect(result.status).toBe('UP');
      expect(result.application).toBe('AI Social Organizer');
      expect(result.version).toBe('1.0.0');
      expect(result.backend).toBe('NestJS');
    });
  });

  describe('database health', () => {
    it('should return database status UP', async () => {
      const result = await appController.getDatabaseHealth();

      expect(result.status).toBe('UP');
      expect(result.database).toBe('PostgreSQL');
      expect(result.provider).toBe('Neon');
      expect(result.orm).toBe('Prisma');

      expect(mockPrismaService.$queryRaw)
        .toHaveBeenCalledTimes(1);
    });

    it('should propagate database connection errors', async () => {
      mockPrismaService.$queryRaw.mockRejectedValueOnce(
        new Error('Database unavailable'),
      );

      await expect(
        appController.getDatabaseHealth(),
      ).rejects.toThrow('Database unavailable');
    });
  });
});