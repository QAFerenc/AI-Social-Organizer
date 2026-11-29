
import {
  describe,
  it,
  expect,
  beforeEach,
  vi,
} from 'vitest';

import {
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';

import { AgentsService } from './agents.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';

describe('AgentsService', () => {
  const userId = 'user-001';
  const taskId = 'task-001';
  const stepId = 'step-001';

  const preferences = {
    id: 'preference-001',
    userId,
    isEnabled: true,
    preferredLanguage: 'en',
    autonomyLevel: 'ASSISTED',
    defaultDurationMinutes: 60,
    minimumNoticeMinutes: 1440,
    maximumSearchDistanceKm: 10,
    preferredTransport: 'ANY',
    maximumSearchResults: 10,
    maximumNegotiationAttempts: 3,
    allowExternalCommunication: false,
    allowAutomaticBooking: false,
    requireHumanApproval: true,
  };

  const task = {
    id: taskId,
    userId,
    title: 'Find a dentist',
    originalRequest: 'Find a dentist next Monday',
    taskType: 'EXTERNAL_BOOKING',
    priority: 'NORMAL',
    status: 'PENDING',
    planVersion: 0,
    plan: null,
    result: null,
    retryCount: 0,
    maxRetries: 3,
    deadlineAt: null,
    nextRetryAt: null,
    errorCode: null,
    errorMessage: null,
    startedAt: null,
    completedAt: null,
    failedAt: null,
    cancelledAt: null,
  };

  const step = {
    id: stepId,
    taskId,
    planVersion: 1,
    sequenceNumber: 1,
    name: 'Search dentists',
    stepType: 'SEARCH',
    status: 'PENDING',
    startedAt: null,
    completedAt: null,
    retryCount: 0,
  };

  const validPlan = {
    description: 'Find an available dentist',
    steps: [
      {
        name: 'Search dentists',
        stepType: 'SEARCH' as const,
      },
      {
        name: 'Check calendar',
        stepType: 'CALENDAR_CHECK' as const,
      },
    ],
  };

  const prisma = {
    user: {
      findUnique: vi.fn(),
    },

    agentPreference: {
      upsert: vi.fn(),
      update: vi.fn(),
    },

    agentTask: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      updateMany: vi.fn(),
    },

    agentTaskStep: {
      createMany: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      updateMany: vi.fn(),
      count: vi.fn(),
    },

    agentExecutionLog: {
      create: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
      aggregate: vi.fn(),
    },

    $transaction: vi.fn(),
  };

  let service: AgentsService;

  beforeEach(() => {
    vi.resetAllMocks();

    prisma.$transaction.mockImplementation(
      async (
        callback: (tx: typeof prisma) => unknown,
      ) => callback(prisma),
    );

    prisma.user.findUnique.mockResolvedValue({
      id: userId,
      isActive: true,
      agentPreference: {
        isEnabled: true,
      },
    });

    prisma.agentPreference.upsert
      .mockResolvedValue({ ...preferences });

    prisma.agentPreference.update
      .mockImplementation(
        async (args) => ({
          ...preferences,
          ...args.data,
        }),
      );

    prisma.agentTask.create
      .mockImplementation(
        async (args) => ({
          ...task,
          ...args.data,
        }),
      );

    prisma.agentTask.findFirst
      .mockResolvedValue({ ...task });

    prisma.agentTask.findMany
      .mockResolvedValue([{ ...task }]);

    prisma.agentTask.findUniqueOrThrow
      .mockResolvedValue({ ...task });

    prisma.agentTask.updateMany
      .mockResolvedValue({ count: 1 });

    prisma.agentTaskStep.createMany
      .mockResolvedValue({ count: 2 });

    prisma.agentTaskStep.findFirst
      .mockResolvedValue({ ...step });

    prisma.agentTaskStep.findMany
      .mockResolvedValue([{ ...step }]);

    prisma.agentTaskStep.findUniqueOrThrow
      .mockResolvedValue({ ...step });

    prisma.agentTaskStep.updateMany
      .mockResolvedValue({ count: 1 });

    prisma.agentTaskStep.count
      .mockResolvedValue(0);

    prisma.agentExecutionLog.create
      .mockImplementation(
        async (args) => ({
          id: 'log-001',
          ...args.data,
        }),
      );

    prisma.agentExecutionLog.findMany
      .mockResolvedValue([]);

    prisma.agentExecutionLog.count
      .mockResolvedValue(0);

    prisma.agentExecutionLog.groupBy
      .mockResolvedValue([]);

    prisma.agentExecutionLog.aggregate
      .mockResolvedValue({
        _sum: { durationMs: null },
        _avg: { durationMs: null },
        _max: { durationMs: null },
      });

    service = new AgentsService(
      prisma as unknown as PrismaService,
    );
  });

  // ==================================================
  // UT087–UT098
  // AGENT PREFERENCES: 12 TESTS
  // ==================================================

  describe('Agent preferences', () => {
    it('UT087 initializes default preferences', async () => {
      const result =
        await service.getPreferences(userId);

      expect(result.autonomyLevel)
        .toBe('ASSISTED');

      expect(result.requireHumanApproval)
        .toBe(true);

      expect(result.allowAutomaticBooking)
        .toBe(false);

      expect(prisma.agentPreference.upsert)
        .toHaveBeenCalledWith({
          where: { userId },
          update: {},
          create: { userId },
        });
    });

    it('UT088 retrieves existing preferences', async () => {
      prisma.agentPreference.upsert
        .mockResolvedValue({
          ...preferences,
          preferredLanguage: 'fr',
        });

      const result =
        await service.getPreferences(userId);

      expect(result.preferredLanguage)
        .toBe('fr');
    });

    it('UT089 rejects nonexistent users', async () => {
      prisma.user.findUnique
        .mockResolvedValue(null);

      await expect(
        service.getPreferences(userId),
      ).rejects.toBeInstanceOf(
        NotFoundException,
      );

      expect(prisma.agentPreference.upsert)
        .not.toHaveBeenCalled();
    });

    it('UT090 rejects inactive users', async () => {
      prisma.user.findUnique
        .mockResolvedValue({
          id: userId,
          isActive: false,
        });

      await expect(
        service.updatePreferences(userId, {
          preferredLanguage: 'fr',
        }),
      ).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('UT091 updates valid preferences', async () => {
      const result =
        await service.updatePreferences(userId, {
          preferredLanguage: 'fr',
          defaultDurationMinutes: 45,
          maximumSearchDistanceKm: 20,
        });

      expect(result.preferredLanguage)
        .toBe('fr');

      expect(result.defaultDurationMinutes)
        .toBe(45);

      expect(result.maximumSearchDistanceKm)
        .toBe(20);

      expect(result.autonomyLevel)
        .toBe('ASSISTED');
    });

    it('UT092 rejects invalid appointment duration', async () => {
      for (const value of [0, 4, 1441, 5.5]) {
        await expect(
          service.updatePreferences(userId, {
            defaultDurationMinutes: value,
          }),
        ).rejects.toBeInstanceOf(
          BadRequestException,
        );
      }

      expect(prisma.agentPreference.update)
        .not.toHaveBeenCalled();
    });

    it('UT093 rejects invalid minimum notice', async () => {
      for (const value of [-1, 43201, 1.5]) {
        await expect(
          service.updatePreferences(userId, {
            minimumNoticeMinutes: value,
          }),
        ).rejects.toBeInstanceOf(
          BadRequestException,
        );
      }
    });

    it('UT094 rejects invalid search distance', async () => {
      for (const value of [0, 501, 2.5]) {
        await expect(
          service.updatePreferences(userId, {
            maximumSearchDistanceKm: value,
          }),
        ).rejects.toBeInstanceOf(
          BadRequestException,
        );
      }
    });

    it('UT095 rejects invalid search and negotiation limits', async () => {
      for (const data of [
        { maximumSearchResults: 0 },
        { maximumSearchResults: 51 },
        { maximumNegotiationAttempts: 0 },
        { maximumNegotiationAttempts: 11 },
        { preferredLanguage: 'invalid language' },
      ]) {
        await expect(
          service.updatePreferences(userId, data),
        ).rejects.toBeInstanceOf(
          BadRequestException,
        );
      }
    });

    it('UT096 validates autonomy permissions', async () => {
      await expect(
        service.updatePreferences(userId, {
          allowAutomaticBooking: true,
        }),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );

      await expect(
        service.updatePreferences(userId, {
          allowExternalCommunication: true,
        }),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );

      await expect(
        service.updatePreferences(userId, {
          autonomyLevel: 'SEMI_AUTONOMOUS',
          requireHumanApproval: false,
        }),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );

      const result =
        await service.updatePreferences(userId, {
          autonomyLevel: 'AUTONOMOUS',
          allowAutomaticBooking: true,
          requireHumanApproval: false,
        });

      expect(result.allowAutomaticBooking)
        .toBe(true);
    });

    it('UT097 resets preferences to safe defaults', async () => {
      const result =
        await service.resetPreferences(userId);

      expect(result.autonomyLevel)
        .toBe('ASSISTED');

      expect(result.defaultDurationMinutes)
        .toBe(60);

      expect(result.allowExternalCommunication)
        .toBe(false);

      expect(result.requireHumanApproval)
        .toBe(true);
    });

    it('UT098 enables and disables the agent', async () => {
      const disabled =
        await service.disableAgent(userId);

      expect(disabled.isEnabled)
        .toBe(false);

      const enabled =
        await service.enableAgent(userId);

      expect(enabled.isEnabled)
        .toBe(true);
    });
  });

  // ==================================================
  // UT099–UT114
  // TASK LIFECYCLE: 16 TESTS
  // ==================================================

  describe('Task lifecycle', () => {
    it('UT099 creates a persistent AI task', async () => {
      const result =
        await service.createTask(userId, {
          title: 'Find a dentist',
          originalRequest: 'Find a dentist next Monday',
          taskType: 'EXTERNAL_BOOKING',
        });

      expect(result.id).toBe(taskId);

      expect(result.status)
        .toBe('PENDING');

      expect(prisma.agentExecutionLog.create)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              taskId,
              eventType: 'TASK_CREATED',
            }),
          }),
        );
    });

    it('UT100 applies default task values', async () => {
      const result =
        await service.createTask(userId, {
          title: 'Test task',
          originalRequest: 'Test request',
        });

      expect(result.taskType)
        .toBe('GENERAL');

      expect(result.priority)
        .toBe('NORMAL');

      expect(result.maxRetries)
        .toBe(3);

      expect(result.retryCount)
        .toBe(0);

      expect(result.planVersion)
        .toBe(0);
    });

    it('UT101 rejects invalid task titles', async () => {
      for (const title of [
        '',
        '   ',
        'x'.repeat(201),
      ]) {
        await expect(
          service.createTask(userId, {
            title,
            originalRequest: 'Valid request',
          }),
        ).rejects.toBeInstanceOf(
          BadRequestException,
        );
      }

      expect(prisma.agentTask.create)
        .not.toHaveBeenCalled();
    });

    it('UT102 rejects invalid original requests', async () => {
      for (const originalRequest of [
        '',
        '   ',
        'x'.repeat(10001),
      ]) {
        await expect(
          service.createTask(userId, {
            title: 'Valid title',
            originalRequest,
          }),
        ).rejects.toBeInstanceOf(
          BadRequestException,
        );
      }
    });

    it('UT103 rejects invalid retry limits', async () => {
      for (const maxRetries of [-1, 11, 1.5]) {
        await expect(
          service.createTask(userId, {
            title: 'Test task',
            originalRequest: 'Test request',
            maxRetries,
          }),
        ).rejects.toBeInstanceOf(
          BadRequestException,
        );
      }
    });

    it('UT104 rejects invalid or expired deadlines', async () => {
      for (const deadlineAt of [
        new Date('invalid'),
        new Date('2000-01-01'),
      ]) {
        await expect(
          service.createTask(userId, {
            title: 'Test task',
            originalRequest: 'Test request',
            deadlineAt,
          }),
        ).rejects.toBeInstanceOf(
          BadRequestException,
        );
      }
    });

    it('UT105 rejects unavailable users', async () => {
      for (const user of [
        null,
        { id: userId, isActive: false },
      ]) {
        prisma.user.findUnique
          .mockResolvedValue(user);

        await expect(
          service.createTask(userId, {
            title: 'Test task',
            originalRequest: 'Test request',
          }),
        ).rejects.toBeInstanceOf(
          NotFoundException,
        );
      }
    });

    it('UT106 rejects tasks for disabled agents', async () => {
      prisma.agentPreference.upsert
        .mockResolvedValue({
          ...preferences,
          isEnabled: false,
        });

      await expect(
        service.createTask(userId, {
          title: 'Test task',
          originalRequest: 'Test request',
        }),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );

      expect(prisma.agentTask.create)
        .not.toHaveBeenCalled();
    });

    it('UT107 retrieves owned tasks', async () => {
      const result =
        await service.findTasks(userId);

      expect(result).toHaveLength(1);

      expect(prisma.agentTask.findMany)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({
              userId,
            }),
          }),
        );
    });

    it('UT108 filters tasks and validates pagination', async () => {
      await service.findTasks(userId, {
        status: 'PENDING',
        priority: 'HIGH',
        skip: 10,
        take: 20,
      });

      expect(prisma.agentTask.findMany)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({
              userId,
              status: 'PENDING',
              priority: 'HIGH',
            }),
            skip: 10,
            take: 20,
          }),
        );

      await expect(
        service.findTasks(userId, { take: 101 }),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );

      await expect(
        service.findTasks(userId, { skip: -1 }),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('UT109 prevents unauthorized task retrieval', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue(null);

      await expect(
        service.findTask('other-user', taskId),
      ).rejects.toBeInstanceOf(
        NotFoundException,
      );

      expect(prisma.agentTask.findFirst)
        .toHaveBeenCalledWith({
          where: {
            id: taskId,
            userId: 'other-user',
          },
        });
    });

    it('UT110 performs a valid task transition', async () => {
      await service.updateTaskStatus(
        userId,
        taskId,
        { status: 'PLANNING' },
      );

      expect(prisma.agentTask.updateMany)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              status: 'PLANNING',
              startedAt: expect.any(Date),
            }),
          }),
        );
    });

    it('UT111 rejects invalid task transitions', async () => {
      await expect(
        service.updateTaskStatus(
          userId,
          taskId,
          { status: 'COMPLETED', result: {} },
        ),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );

      expect(prisma.agentTask.updateMany)
        .not.toHaveBeenCalled();
    });

    it('UT112 completes a successful task', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue({
          ...task,
          status: 'RUNNING',
          planVersion: 1,
        });

      prisma.agentTaskStep.count
        .mockResolvedValueOnce(2)
        .mockResolvedValueOnce(0);

      await service.completeTask(
        userId,
        taskId,
        { success: true },
      );

      expect(prisma.agentTask.updateMany)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              status: 'COMPLETED',
              completedAt: expect.any(Date),
              result: { success: true },
            }),
          }),
        );
    });

    it('UT113 records terminal task failure', async () => {
      await service.failTask(
        userId,
        taskId,
        'Provider unavailable',
        'PROVIDER_ERROR',
      );

      expect(prisma.agentTask.updateMany)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              status: 'FAILED',
              errorCode: 'PROVIDER_ERROR',
              errorMessage: 'Provider unavailable',
              failedAt: expect.any(Date),
            }),
          }),
        );
    });

    it('UT114 cancels unfinished tasks and protects terminal states', async () => {
      await service.cancelTask(userId, taskId);

      expect(prisma.agentTask.updateMany)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              status: 'CANCELLED',
            }),
          }),
        );

      for (const status of [
        'COMPLETED',
        'FAILED',
        'CANCELLED',
      ]) {
        prisma.agentTask.findFirst
          .mockResolvedValue({
            ...task,
            status,
          });

        await expect(
          service.updateTaskStatus(
            userId,
            taskId,
            { status: 'PLANNING' },
          ),
        ).rejects.toBeInstanceOf(
          BadRequestException,
        );
      }
    });
  });

  // ==================================================
  // UT115–UT126
  // EXECUTION PLANS AND STEPS: 12 TESTS
  // ==================================================

  describe('Execution plans and steps', () => {
    it('UT115 creates an initial execution plan', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue({
          ...task,
          status: 'PLANNING',
        });

      await service.createExecutionPlan(
        userId,
        taskId,
        validPlan,
      );

      expect(prisma.agentTask.updateMany)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              planVersion: 1,
            }),
          }),
        );

      expect(prisma.agentTaskStep.createMany)
        .toHaveBeenCalledWith({
          data: [
            expect.objectContaining({
              sequenceNumber: 1,
              planVersion: 1,
              status: 'PENDING',
            }),
            expect.objectContaining({
              sequenceNumber: 2,
              planVersion: 1,
              status: 'PENDING',
            }),
          ],
        });
    });

    it('UT116 rejects empty or invalid plans', async () => {
      await expect(
        service.createExecutionPlan(
          userId,
          taskId,
          { description: '', steps: [] },
        ),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );

      await expect(
        service.createExecutionPlan(
          userId,
          taskId,
          { description: 'Valid', steps: [] },
        ),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );

      await expect(
        service.createExecutionPlan(
          userId,
          taskId,
          {
            description: 'Valid',
            steps: [
              {
                name: '',
                stepType: 'SEARCH',
              },
            ],
          },
        ),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('UT117 requires planning status', async () => {
      await expect(
        service.createExecutionPlan(
          userId,
          taskId,
          validPlan,
        ),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('UT118 creates a new plan version', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue({
          ...task,
          status: 'PLANNING',
          planVersion: 1,
        });

      await service.createExecutionPlan(
        userId,
        taskId,
        validPlan,
      );

      expect(prisma.agentTask.updateMany)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              planVersion: 2,
            }),
          }),
        );

      expect(prisma.agentTaskStep.updateMany)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            where: {
              taskId,
              status: 'PENDING',
            },
            data: expect.objectContaining({
              status: 'CANCELLED',
            }),
          }),
        );

      expect(prisma.agentExecutionLog.create)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              eventType: 'PLAN_UPDATED',
            }),
          }),
        );
    });

    it('UT119 rejects replanning with active steps', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue({
          ...task,
          status: 'PLANNING',
          planVersion: 1,
        });

      prisma.agentTaskStep.count
        .mockResolvedValue(1);

      await expect(
        service.createExecutionPlan(
          userId,
          taskId,
          validPlan,
        ),
      ).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('UT120 retrieves the current execution plan', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue({
          ...task,
          planVersion: 1,
          plan: { description: 'Test plan' },
        });

      const result =
        await service.getExecutionPlan(
          userId,
          taskId,
        );

      expect(result.planVersion)
        .toBe(1);

      expect(result.steps)
        .toHaveLength(1);

      expect(prisma.agentTaskStep.findMany)
        .toHaveBeenCalledWith({
          where: {
            taskId,
            planVersion: 1,
          },
          orderBy: {
            sequenceNumber: 'asc',
          },
        });
    });

    it('UT121 retrieves historical execution steps', async () => {
      await service.getPlanHistory(
        userId,
        taskId,
      );

      expect(prisma.agentTaskStep.findMany)
        .toHaveBeenCalledWith({
          where: { taskId },
          orderBy: [
            { planVersion: 'asc' },
            { sequenceNumber: 'asc' },
          ],
        });
    });

    it('UT122 retrieves the next executable step', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue({
          ...task,
          status: 'RUNNING',
          planVersion: 1,
        });

      const result =
        await service.getNextPendingStep(
          userId,
          taskId,
        );

      expect(result?.id)
        .toBe(stepId);

      prisma.agentTaskStep.findFirst
        .mockResolvedValue({
          ...step,
          status: 'FAILED',
        });

      expect(
        await service.getNextPendingStep(
          userId,
          taskId,
        ),
      ).toBeNull();
    });

    it('UT123 starts an execution step', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue({
          ...task,
          status: 'RUNNING',
          planVersion: 1,
        });

      await service.startTaskStep(
        userId,
        taskId,
        stepId,
      );

      expect(prisma.agentTaskStep.updateMany)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              status: 'RUNNING',
              startedAt: expect.any(Date),
            }),
          }),
        );
    });

    it('UT124 completes a running execution step', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue({
          ...task,
          status: 'RUNNING',
          planVersion: 1,
        });

      prisma.agentTaskStep.findFirst
        .mockResolvedValue({
          ...step,
          status: 'RUNNING',
        });

      await service.completeTaskStep(
        userId,
        taskId,
        stepId,
        { providersFound: 5 },
      );

      expect(prisma.agentTaskStep.updateMany)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              status: 'COMPLETED',
              output: { providersFound: 5 },
              completedAt: expect.any(Date),
            }),
          }),
        );
    });

    it('UT125 validates step failure and terminal states', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue({
          ...task,
          status: 'RUNNING',
          planVersion: 1,
        });

      prisma.agentTaskStep.findFirst
        .mockResolvedValue({
          ...step,
          status: 'RUNNING',
        });

      await expect(
        service.failTaskStep(
          userId,
          taskId,
          stepId,
          '',
        ),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );

      await service.failTaskStep(
        userId,
        taskId,
        stepId,
        'Search failed',
      );

      expect(prisma.agentTaskStep.updateMany)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              status: 'FAILED',
              errorMessage: 'Search failed',
            }),
          }),
        );

      prisma.agentTaskStep.findFirst
        .mockResolvedValue({
          ...step,
          status: 'FAILED',
        });

      await expect(
        service.startTaskStep(
          userId,
          taskId,
          stepId,
        ),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('UT126 calculates execution progress', async () => {
      prisma.agentTaskStep.findMany
        .mockResolvedValue([
          { ...step, status: 'COMPLETED' },
          { ...step, status: 'SKIPPED' },
          { ...step, status: 'FAILED' },
          { ...step, status: 'PENDING' },
        ]);

      const result =
        await service.getTaskProgress(
          userId,
          taskId,
        );

      expect(result.total).toBe(4);
      expect(result.completed).toBe(1);
      expect(result.skipped).toBe(1);
      expect(result.failed).toBe(1);
      expect(result.pending).toBe(1);

      expect(result.progressPercentage)
        .toBe(50);

      expect(result.isPlanSuccessful)
        .toBe(false);
    });
  });

  // ==================================================
  // UT127–UT136
  // RETRIES AND EXECUTION LOGGING: 10 TESTS
  // ==================================================

  describe('Retries and execution logging', () => {
    it('UT127 schedules a retry', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue({
          ...task,
          status: 'RUNNING',
        });

      await service.scheduleTaskRetry(
        userId,
        taskId,
        {
          errorMessage: 'Temporary failure',
          delaySeconds: 60,
        },
      );

      expect(prisma.agentTask.updateMany)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              status: 'RETRY_PENDING',
              nextRetryAt: expect.any(Date),
            }),
          }),
        );

      expect(prisma.agentExecutionLog.create)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              eventType: 'RETRY_SCHEDULED',
            }),
          }),
        );
    });

    it('UT128 applies exponential backoff', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue({
          ...task,
          status: 'RUNNING',
          retryCount: 2,
        });

      await service.scheduleTaskRetry(
        userId,
        taskId,
        {
          errorMessage: 'Temporary failure',
        },
      );

      expect(prisma.agentExecutionLog.create)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              metadata: expect.objectContaining({
                delaySeconds: 120,
                retryAttempt: 3,
              }),
            }),
          }),
        );
    });

    it('UT129 terminates tasks with exhausted retries', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue({
          ...task,
          status: 'RUNNING',
          retryCount: 3,
          maxRetries: 3,
        });

      await service.scheduleTaskRetry(
        userId,
        taskId,
        { errorMessage: 'Failure' },
      );

      expect(prisma.agentTask.updateMany)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              status: 'FAILED',
              errorCode: 'RETRY_LIMIT_EXCEEDED',
              nextRetryAt: null,
            }),
          }),
        );
    });

    it('UT130 rejects retries beyond the deadline', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue({
          ...task,
          status: 'RUNNING',
          deadlineAt: new Date(Date.now() + 1000),
        });

      await service.scheduleTaskRetry(
        userId,
        taskId,
        {
          errorMessage: 'Failure',
          delaySeconds: 60,
        },
      );

      expect(prisma.agentTask.updateMany)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              status: 'FAILED',
              errorCode: 'TASK_DEADLINE_EXCEEDED',
            }),
          }),
        );
    });

    it('UT131 retrieves due retries', async () => {
      await service.findDueRetries(userId, 20);

      expect(prisma.agentTask.findMany)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({
              userId,
              status: 'RETRY_PENDING',
              nextRetryAt: {
                lte: expect.any(Date),
              },
            }),
            take: 20,
          }),
        );
    });

    it('UT132 starts a due retry and increments its counter', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue({
          ...task,
          status: 'RETRY_PENDING',
          nextRetryAt: new Date(Date.now() - 1000),
        });

      await service.startTaskRetry(
        userId,
        taskId,
      );

      expect(prisma.agentTask.updateMany)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              status: 'PLANNING',
              retryCount: { increment: 1 },
              nextRetryAt: null,
            }),
          }),
        );
    });

    it('UT133 rejects retries before their scheduled time', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue({
          ...task,
          status: 'RETRY_PENDING',
          nextRetryAt: new Date(Date.now() + 60000),
        });

      await expect(
        service.startTaskRetry(userId, taskId),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('UT134 creates a structured execution log', async () => {
      const result =
        await service.createExecutionLog(
          userId,
          taskId,
          {
            stepId,
            eventType: 'TOOL_CALL_COMPLETED',
            message: 'Search completed',
            durationMs: 150,
            metadata: { resultCount: 5 },
          },
        );

      expect(result.eventType)
        .toBe('TOOL_CALL_COMPLETED');

      expect(result.durationMs)
        .toBe(150);

      expect(result.level)
        .toBe('INFO');
    });

    it('UT135 filters and paginates execution logs', async () => {
      prisma.agentExecutionLog.count
        .mockResolvedValue(15);

      const result =
        await service.findExecutionLogs(
          userId,
          taskId,
          {
            level: 'ERROR',
            skip: 5,
            take: 10,
          },
        );

      expect(result.total).toBe(15);
      expect(result.skip).toBe(5);
      expect(result.take).toBe(10);

      expect(prisma.agentExecutionLog.findMany)
        .toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({
              taskId,
              level: 'ERROR',
            }),
            skip: 5,
            take: 10,
          }),
        );
    });

    it('UT136 calculates execution log statistics', async () => {
      prisma.agentExecutionLog.groupBy
        .mockResolvedValue([
          {
            level: 'INFO',
            _count: { _all: 5 },
          },
          {
            level: 'WARN',
            _count: { _all: 2 },
          },
          {
            level: 'ERROR',
            _count: { _all: 1 },
          },
        ]);

      prisma.agentExecutionLog.aggregate
        .mockResolvedValue({
          _sum: { durationMs: 600 },
          _avg: { durationMs: 200 },
          _max: { durationMs: 300 },
        });

      const result =
        await service.getExecutionLogSummary(
          userId,
          taskId,
        );

      expect(result.totalLogs).toBe(8);
      expect(result.counts.INFO).toBe(5);
      expect(result.counts.WARN).toBe(2);
      expect(result.counts.ERROR).toBe(1);
      expect(result.counts.DEBUG).toBe(0);

      expect(result.totalLoggedDurationMs)
        .toBe(600);

      expect(result.averageLoggedDurationMs)
        .toBe(200);

      expect(result.maximumLoggedDurationMs)
        .toBe(300);
    });
  });

  // ==================================================
  // UT137–UT146
  // AUTHORIZATION AND CONSISTENCY: 10 TESTS
  // ==================================================

  describe('Authorization and consistency', () => {
    it('UT137 prevents unauthorized task updates', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue(null);

      await expect(
        service.cancelTask('other-user', taskId),
      ).rejects.toBeInstanceOf(
        NotFoundException,
      );

      expect(prisma.agentTask.updateMany)
        .not.toHaveBeenCalled();
    });

    it('UT138 prevents unauthorized plan creation', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue(null);

      await expect(
        service.createExecutionPlan(
          'other-user',
          taskId,
          validPlan,
        ),
      ).rejects.toBeInstanceOf(
        NotFoundException,
      );

      expect(prisma.agentTaskStep.createMany)
        .not.toHaveBeenCalled();
    });

    it('UT139 prevents unauthorized step retrieval', async () => {
      prisma.agentTaskStep.findFirst
        .mockResolvedValue(null);

      await expect(
        service.findTaskStep(
          'other-user',
          taskId,
          stepId,
        ),
      ).rejects.toBeInstanceOf(
        NotFoundException,
      );

      expect(prisma.agentTaskStep.findFirst)
        .toHaveBeenCalledWith({
          where: {
            id: stepId,
            taskId,
            task: {
              userId: 'other-user',
            },
          },
        });
    });

    it('UT140 prevents modification of historical steps', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue({
          ...task,
          status: 'RUNNING',
          planVersion: 2,
        });

      await expect(
        service.startTaskStep(
          userId,
          taskId,
          stepId,
        ),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('UT141 prevents out-of-order step execution', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue({
          ...task,
          status: 'RUNNING',
          planVersion: 1,
        });

      prisma.agentTaskStep.findFirst
        .mockResolvedValue({
          ...step,
          sequenceNumber: 2,
        });

      prisma.agentTaskStep.count
        .mockResolvedValueOnce(1);

      await expect(
        service.startTaskStep(
          userId,
          taskId,
          stepId,
        ),
      ).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('UT142 rejects concurrent task state changes', async () => {
      prisma.agentTask.updateMany
        .mockResolvedValue({ count: 0 });

      await expect(
        service.updateTaskStatus(
          userId,
          taskId,
          { status: 'PLANNING' },
        ),
      ).rejects.toBeInstanceOf(
        ConflictException,
      );

      expect(prisma.agentExecutionLog.create)
        .not.toHaveBeenCalled();
    });

    it('UT143 prevents task completion with unfinished steps', async () => {
      prisma.agentTask.findFirst
        .mockResolvedValue({
          ...task,
          status: 'RUNNING',
          planVersion: 1,
        });

      prisma.agentTaskStep.count
        .mockResolvedValueOnce(3)
        .mockResolvedValueOnce(1);

      await expect(
        service.completeTask(
          userId,
          taskId,
          { success: true },
        ),
      ).rejects.toBeInstanceOf(
        ConflictException,
      );

      expect(prisma.agentTask.updateMany)
        .not.toHaveBeenCalled();
    });

    it('UT144 cancels unfinished steps when terminating a task', async () => {
      await service.cancelTask(
        userId,
        taskId,
      );

      expect(prisma.agentTaskStep.updateMany)
        .toHaveBeenCalledWith({
          where: {
            taskId,
            status: {
              in: [
                'PENDING',
                'RUNNING',
                'WAITING',
              ],
            },
          },
          data: {
            status: 'CANCELLED',
            completedAt: expect.any(Date),
          },
        });
    });

    it('UT145 prevents cross-task execution log references', async () => {
      prisma.agentTaskStep.findFirst
        .mockResolvedValue(null);

      await expect(
        service.createExecutionLog(
          userId,
          taskId,
          {
            stepId: 'another-task-step',
            eventType: 'GENERAL',
            message: 'Test message',
          },
        ),
      ).rejects.toBeInstanceOf(
        NotFoundException,
      );

      expect(prisma.agentExecutionLog.create)
        .not.toHaveBeenCalled();
    });

    it('UT146 propagates transactional failures', async () => {
      prisma.agentExecutionLog.create
        .mockRejectedValue(
          new Error('Database write failed'),
        );

      await expect(
        service.createTask(userId, {
          title: 'Test task',
          originalRequest: 'Test request',
        }),
      ).rejects.toThrow(
        'Database write failed',
      );

      expect(prisma.$transaction)
        .toHaveBeenCalledWith(
          expect.any(Function),
          {
            isolationLevel: 'Serializable',
          },
        );
    });
  });
});
