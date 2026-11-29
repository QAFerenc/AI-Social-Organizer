
import { randomUUID } from 'node:crypto';

import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
} from 'vitest';

import {
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import { AgentsService } from './agents.service.js';

describe('AgentsService PostgreSQL integration', () => {
  const prisma = new PrismaService();
  const service = new AgentsService(prisma);

  const testRunId = randomUUID();

  const ownerEmail =
    `agent-owner-${testRunId}@example.com`;

  const otherEmail =
    `agent-other-${testRunId}@example.com`;

  const testEmails = [
    ownerEmail,
    otherEmail,
  ];

  let userId: string;
  let otherUserId: string;

  const validPlan = {
    description: 'Find an available dentist',

    steps: [
      {
        name: 'Search dentists',
        stepType: 'SEARCH' as const,
      },
      {
        name: 'Check personal calendar',
        stepType: 'CALENDAR_CHECK' as const,
      },
    ],
  };

  // ==================================================
  // TEST DATABASE SETUP AND CLEANUP
  // ==================================================

  beforeAll(async () => {
    await prisma.$connect();

    const owner = await prisma.user.create({
      data: {
        email: ownerEmail,
        passwordHash: 'integration-test-only',
        firstName: 'Agent',
        lastName: 'Owner',
        emailVerified: true,
        isActive: true,
      },
    });

    const other = await prisma.user.create({
      data: {
        email: otherEmail,
        passwordHash: 'integration-test-only',
        firstName: 'Other',
        lastName: 'User',
        emailVerified: true,
        isActive: true,
      },
    });

    userId = owner.id;
    otherUserId = other.id;
  });

  afterAll(async () => {
    try {
      await prisma.user.deleteMany({
        where: {
          email: {
            in: testEmails,
          },
        },
      });
    } finally {
      await prisma.$disconnect();
    }
  });

  // ==================================================
  // REUSABLE TEST HELPERS
  // ==================================================

  async function createTask(
    title = 'Integration test task',
    maxRetries = 3,
  ) {
    return service.createTask(userId, {
      title,
      originalRequest:
        'Execute an integration test workflow',
      taskType: 'GENERAL',
      maxRetries,
    });
  }

  async function createPlannedTask(
    title = 'Planned integration task',
    maxRetries = 3,
  ) {
    const task = await createTask(
      title,
      maxRetries,
    );

    await service.updateTaskStatus(
      userId,
      task.id,
      {
        status: 'PLANNING',
      },
    );

    await service.createExecutionPlan(
      userId,
      task.id,
      validPlan,
    );

    return service.findTask(
      userId,
      task.id,
    );
  }

  async function createRunningTask(
    title = 'Running integration task',
    maxRetries = 3,
  ) {
    const task = await createPlannedTask(
      title,
      maxRetries,
    );

    return service.updateTaskStatus(
      userId,
      task.id,
      {
        status: 'RUNNING',
      },
    );
  }

  // ==================================================
  // IT051–IT056
  // AGENT PREFERENCES: 6 TESTS
  // ==================================================

  describe('Agent preferences', () => {
    it('IT051 persists default agent preferences', async () => {
      const result =
        await service.getPreferences(userId);

      const stored =
        await prisma.agentPreference.findUnique({
          where: { userId },
        });

      expect(stored?.id).toBe(result.id);

      expect(stored?.autonomyLevel)
        .toBe('ASSISTED');

      expect(stored?.requireHumanApproval)
        .toBe(true);

      expect(stored?.allowAutomaticBooking)
        .toBe(false);

      expect(stored?.defaultDurationMinutes)
        .toBe(60);

      expect(stored?.isEnabled)
        .toBe(true);
    });

    it('IT052 persists updated preferences', async () => {
      try {
        await service.updatePreferences(
          userId,
          {
            preferredLanguage: 'fr',
            defaultDurationMinutes: 45,
            maximumSearchDistanceKm: 20,
          },
        );

        const stored =
          await prisma.agentPreference
            .findUniqueOrThrow({
              where: { userId },
            });

        expect(stored.preferredLanguage)
          .toBe('fr');

        expect(stored.defaultDurationMinutes)
          .toBe(45);

        expect(stored.maximumSearchDistanceKm)
          .toBe(20);
      } finally {
        await service.resetPreferences(userId);
      }
    });

    it('IT053 preserves preferences after invalid updates', async () => {
      const before =
        await service.getPreferences(userId);

      await expect(
        service.updatePreferences(
          userId,
          {
            preferredLanguage: 'fr',
            allowAutomaticBooking: true,
          },
        ),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );

      const after =
        await service.getPreferences(userId);

      expect(after.preferredLanguage)
        .toBe(before.preferredLanguage);

      expect(after.allowAutomaticBooking)
        .toBe(false);

      expect(after.autonomyLevel)
        .toBe('ASSISTED');
    });

    it('IT054 isolates preferences between users', async () => {
      try {
        await service.updatePreferences(
          userId,
          {
            preferredLanguage: 'fr',
          },
        );

        await service.updatePreferences(
          otherUserId,
          {
            preferredLanguage: 'de',
          },
        );

        const owner =
          await service.getPreferences(userId);

        const other =
          await service.getPreferences(
            otherUserId,
          );

        expect(owner.id)
          .not.toBe(other.id);

        expect(owner.preferredLanguage)
          .toBe('fr');

        expect(other.preferredLanguage)
          .toBe('de');
      } finally {
        await service.resetPreferences(userId);

        await service.resetPreferences(
          otherUserId,
        );
      }
    });

    it('IT055 enforces disabled agent preferences', async () => {
      try {
        await service.disableAgent(userId);

        const before =
          await prisma.agentTask.count({
            where: { userId },
          });

        await expect(
          createTask('Disabled agent task'),
        ).rejects.toBeInstanceOf(
          BadRequestException,
        );

        const after =
          await prisma.agentTask.count({
            where: { userId },
          });

        expect(after).toBe(before);
      } finally {
        await service.enableAgent(userId);
      }

      const preferences =
        await service.getPreferences(userId);

      expect(preferences.isEnabled)
        .toBe(true);
    });

    it('IT056 restores safe default preferences', async () => {
      try {
        await service.updatePreferences(
          userId,
          {
            autonomyLevel: 'AUTONOMOUS',
            allowExternalCommunication: true,
            allowAutomaticBooking: true,
            requireHumanApproval: false,
            defaultDurationMinutes: 90,
          },
        );

        const reset =
          await service.resetPreferences(userId);

        expect(reset.autonomyLevel)
          .toBe('ASSISTED');

        expect(reset.requireHumanApproval)
          .toBe(true);

        expect(reset.allowAutomaticBooking)
          .toBe(false);

        expect(reset.allowExternalCommunication)
          .toBe(false);

        expect(reset.defaultDurationMinutes)
          .toBe(60);
      } finally {
        await service.resetPreferences(userId);
      }
    });
  });

  // ==================================================
  // IT057–IT064
  // TASK LIFECYCLE: 8 TESTS
  // ==================================================

  describe('Task lifecycle', () => {
    it('IT057 persists a new AI task', async () => {
      const task =
        await createTask('Persistent AI task');

      const stored =
        await prisma.agentTask.findUniqueOrThrow({
          where: {
            id: task.id,
          },
        });

      expect(stored.userId)
        .toBe(userId);

      expect(stored.title)
        .toBe('Persistent AI task');

      expect(stored.status)
        .toBe('PENDING');

      expect(stored.planVersion)
        .toBe(0);

      expect(stored.retryCount)
        .toBe(0);

      expect(stored.maxRetries)
        .toBe(3);
    });

    it('IT058 creates the initial execution log', async () => {
      const task =
        await createTask('Task creation log');

      const logs =
        await prisma.agentExecutionLog.findMany({
          where: {
            taskId: task.id,
            eventType: 'TASK_CREATED',
          },
        });

      expect(logs).toHaveLength(1);

      expect(logs[0]?.level)
        .toBe('INFO');

      expect(logs[0]?.metadata)
        .toMatchObject({
          taskType: 'GENERAL',
          priority: 'NORMAL',
        });
    });

    it('IT059 filters and paginates owned tasks', async () => {
      const task =
        await service.createTask(userId, {
          title: 'High priority task',
          originalRequest: 'Test task filtering',
          priority: 'HIGH',
        });

      const results =
        await service.findTasks(userId, {
          status: 'PENDING',
          priority: 'HIGH',
          take: 100,
        });

      expect(
        results.some(
          (item) => item.id === task.id,
        ),
      ).toBe(true);

      expect(
        results.every(
          (item) =>
            item.userId === userId &&
            item.status === 'PENDING' &&
            item.priority === 'HIGH',
        ),
      ).toBe(true);

      const firstPage =
        await service.findTasks(userId, {
          take: 1,
        });

      expect(firstPage).toHaveLength(1);
    });

    it('IT060 persists valid task transitions', async () => {
      const task =
        await createTask('Lifecycle transition');

      const planning =
        await service.updateTaskStatus(
          userId,
          task.id,
          {
            status: 'PLANNING',
          },
        );

      expect(planning.status)
        .toBe('PLANNING');

      expect(planning.startedAt)
        .toBeInstanceOf(Date);

      await service.createExecutionPlan(
        userId,
        task.id,
        validPlan,
      );

      const running =
        await service.updateTaskStatus(
          userId,
          task.id,
          {
            status: 'RUNNING',
          },
        );

      expect(running.status)
        .toBe('RUNNING');

      expect(running.startedAt?.getTime())
        .toBe(planning.startedAt?.getTime());

      const waiting =
        await service.updateTaskStatus(
          userId,
          task.id,
          {
            status: 'WAITING_FOR_APPROVAL',
          },
        );

      expect(waiting.status)
        .toBe('WAITING_FOR_APPROVAL');
    });

    it('IT061 rejects invalid task transitions without persistence', async () => {
      const task =
        await createTask('Invalid transition');

      await expect(
        service.completeTask(
          userId,
          task.id,
          { success: true },
        ),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );

      const stored =
        await service.findTask(
          userId,
          task.id,
        );

      expect(stored.status)
        .toBe('PENDING');

      expect(stored.completedAt)
        .toBeNull();

      const logs =
        await prisma.agentExecutionLog.count({
          where: {
            taskId: task.id,
            eventType: 'TASK_COMPLETED',
          },
        });

      expect(logs).toBe(0);
    });

    it('IT062 completes a successfully executed task', async () => {
      const task =
        await createRunningTask(
          'Successful workflow',
        );

      const plan =
        await service.getExecutionPlan(
          userId,
          task.id,
        );

      for (const step of plan.steps) {
        await service.startTaskStep(
          userId,
          task.id,
          step.id,
        );

        await service.completeTaskStep(
          userId,
          task.id,
          step.id,
          { success: true },
        );
      }

      const completed =
        await service.completeTask(
          userId,
          task.id,
          {
            success: true,
            message: 'Workflow completed',
          },
        );

      expect(completed.status)
        .toBe('COMPLETED');

      expect(completed.completedAt)
        .toBeInstanceOf(Date);

      expect(completed.result)
        .toMatchObject({
          success: true,
        });

      const progress =
        await service.getTaskProgress(
          userId,
          task.id,
        );

      expect(progress.progressPercentage)
        .toBe(100);

      expect(progress.isPlanSuccessful)
        .toBe(true);
    });

    it('IT063 persists terminal failure and cancels unfinished steps', async () => {
      const task =
        await createRunningTask(
          'Failed workflow',
        );

      const plan =
        await service.getExecutionPlan(
          userId,
          task.id,
        );

      await service.startTaskStep(
        userId,
        task.id,
        plan.steps[0]!.id,
      );

      const failed =
        await service.failTask(
          userId,
          task.id,
          'Provider unavailable',
          'PROVIDER_ERROR',
        );

      expect(failed.status)
        .toBe('FAILED');

      expect(failed.failedAt)
        .toBeInstanceOf(Date);

      expect(failed.errorCode)
        .toBe('PROVIDER_ERROR');

      const steps =
        await prisma.agentTaskStep.findMany({
          where: {
            taskId: task.id,
          },
        });

      expect(steps).toHaveLength(2);

      expect(
        steps.every(
          (step) => step.status === 'CANCELLED',
        ),
      ).toBe(true);
    });

    it('IT064 cancels tasks and protects terminal states', async () => {
      const task =
        await createPlannedTask(
          'Cancelled workflow',
        );

      const cancelled =
        await service.cancelTask(
          userId,
          task.id,
        );

      expect(cancelled.status)
        .toBe('CANCELLED');

      expect(cancelled.cancelledAt)
        .toBeInstanceOf(Date);

      await expect(
        service.updateTaskStatus(
          userId,
          task.id,
          {
            status: 'PLANNING',
          },
        ),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );

      const steps =
        await prisma.agentTaskStep.findMany({
          where: {
            taskId: task.id,
          },
        });

      expect(
        steps.every(
          (step) => step.status === 'CANCELLED',
        ),
      ).toBe(true);
    });
  });

  // ==================================================
  // IT065–IT070
  // EXECUTION PLANS AND STEPS: 6 TESTS
  // ==================================================

  describe('Execution plans and steps', () => {
    it('IT065 persists a versioned execution plan', async () => {
      const task =
        await createPlannedTask(
          'Versioned plan',
        );

      const plan =
        await service.getExecutionPlan(
          userId,
          task.id,
        );

      expect(plan.planVersion)
        .toBe(1);

      expect(plan.plan)
        .toMatchObject({
          version: 1,
          stepCount: 2,
        });

      expect(plan.steps)
        .toHaveLength(2);

      expect(
        plan.steps.map(
          (step) => step.sequenceNumber,
        ),
      ).toEqual([1, 2]);

      expect(
        plan.steps.every(
          (step) => step.status === 'PENDING',
        ),
      ).toBe(true);
    });

    it('IT066 preserves historical steps during replanning', async () => {
      const task =
        await createRunningTask(
          'Dynamic replanning',
        );

      const firstPlan =
        await service.getExecutionPlan(
          userId,
          task.id,
        );

      const firstStep =
        firstPlan.steps[0]!;

      await service.startTaskStep(
        userId,
        task.id,
        firstStep.id,
      );

      await service.completeTaskStep(
        userId,
        task.id,
        firstStep.id,
        { providersFound: 0 },
      );

      await service.updateTaskStatus(
        userId,
        task.id,
        {
          status: 'PLANNING',
        },
      );

      await service.createExecutionPlan(
        userId,
        task.id,
        {
          description: 'Search alternative providers',
          steps: [
            {
              name: 'Expand provider search',
              stepType: 'SEARCH',
            },
          ],
        },
      );

      const current =
        await service.getExecutionPlan(
          userId,
          task.id,
        );

      const history =
        await service.getPlanHistory(
          userId,
          task.id,
        );

      expect(current.planVersion)
        .toBe(2);

      expect(current.steps)
        .toHaveLength(1);

      expect(history)
        .toHaveLength(3);

      expect(history[0]?.status)
        .toBe('COMPLETED');

      expect(history[1]?.status)
        .toBe('CANCELLED');

      expect(history[2]?.status)
        .toBe('PENDING');

      expect(history[2]?.planVersion)
        .toBe(2);
    });

    it('IT067 rejects replanning while an execution step is active', async () => {
      const task =
        await createRunningTask(
          'Active step protection',
        );

      const plan =
        await service.getExecutionPlan(
          userId,
          task.id,
        );

      await service.startTaskStep(
        userId,
        task.id,
        plan.steps[0]!.id,
      );

      await service.updateTaskStatus(
        userId,
        task.id,
        {
          status: 'PLANNING',
        },
      );

      await expect(
        service.createExecutionPlan(
          userId,
          task.id,
          validPlan,
        ),
      ).rejects.toBeInstanceOf(
        ConflictException,
      );

      const stored =
        await service.getExecutionPlan(
          userId,
          task.id,
        );

      expect(stored.planVersion)
        .toBe(1);

      expect(stored.steps[0]?.status)
        .toBe('RUNNING');
    });

    it('IT068 enforces sequential step execution', async () => {
      const task =
        await createRunningTask(
          'Sequential execution',
        );

      const plan =
        await service.getExecutionPlan(
          userId,
          task.id,
        );

      const first = plan.steps[0]!;
      const second = plan.steps[1]!;

      await expect(
        service.startTaskStep(
          userId,
          task.id,
          second.id,
        ),
      ).rejects.toBeInstanceOf(
        ConflictException,
      );

      const next =
        await service.getNextPendingStep(
          userId,
          task.id,
        );

      expect(next?.id)
        .toBe(first.id);

      await service.startTaskStep(
        userId,
        task.id,
        first.id,
      );

      expect(
        await service.getNextPendingStep(
          userId,
          task.id,
        ),
      ).toBeNull();

      await service.completeTaskStep(
        userId,
        task.id,
        first.id,
      );

      const nextAfterCompletion =
        await service.getNextPendingStep(
          userId,
          task.id,
        );

      expect(nextAfterCompletion?.id)
        .toBe(second.id);
    });

    it('IT069 persists step outputs and waiting states', async () => {
      const task =
        await createRunningTask(
          'Step output persistence',
        );

      const plan =
        await service.getExecutionPlan(
          userId,
          task.id,
        );

      const stepId =
        plan.steps[0]!.id;

      await service.startTaskStep(
        userId,
        task.id,
        stepId,
      );

      await service.waitForTaskStep(
        userId,
        task.id,
        stepId,
      );

      const waiting =
        await service.findTaskStep(
          userId,
          task.id,
          stepId,
        );

      expect(waiting.status)
        .toBe('WAITING');

      await service.startTaskStep(
        userId,
        task.id,
        stepId,
      );

      const completed =
        await service.completeTaskStep(
          userId,
          task.id,
          stepId,
          {
            providersFound: 5,
            source: 'integration-test',
          },
        );

      expect(completed.status)
        .toBe('COMPLETED');

      expect(completed.output)
        .toMatchObject({
          providersFound: 5,
        });

      expect(completed.startedAt)
        .toBeInstanceOf(Date);

      expect(completed.completedAt)
        .toBeInstanceOf(Date);
    });

    it('IT070 prevents completion with unfinished steps', async () => {
      const task =
        await createRunningTask(
          'Incomplete execution plan',
        );

      await expect(
        service.completeTask(
          userId,
          task.id,
          { success: true },
        ),
      ).rejects.toBeInstanceOf(
        ConflictException,
      );

      const stored =
        await service.findTask(
          userId,
          task.id,
        );

      expect(stored.status)
        .toBe('RUNNING');

      expect(stored.completedAt)
        .toBeNull();

      const progress =
        await service.getTaskProgress(
          userId,
          task.id,
        );

      expect(progress.pending)
        .toBe(2);

      expect(progress.progressPercentage)
        .toBe(0);
    });
  });

  // ==================================================
  // IT071–IT075
  // RETRIES AND EXECUTION LOGGING: 5 TESTS
  // ==================================================

  describe('Retries and execution logging', () => {
    it('IT071 persists a scheduled retry', async () => {
      const task =
        await createRunningTask(
          'Scheduled retry',
        );

      const retry =
        await service.scheduleTaskRetry(
          userId,
          task.id,
          {
            errorMessage: 'Temporary API failure',
            errorCode: 'API_ERROR',
            delaySeconds: 300,
          },
        );

      expect(retry.status)
        .toBe('RETRY_PENDING');

      expect(retry.nextRetryAt)
        .toBeInstanceOf(Date);

      expect(retry.retryCount)
        .toBe(0);

      expect(retry.errorCode)
        .toBe('API_ERROR');

      const info =
        await service.getRetryInformation(
          userId,
          task.id,
        );

      expect(info.remainingRetries)
        .toBe(3);

      expect(info.isRetryDue)
        .toBe(false);

      await expect(
        service.startTaskRetry(
          userId,
          task.id,
        ),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('IT072 retrieves and starts a due retry', async () => {
      const task =
        await createRunningTask(
          'Due retry',
        );

      await service.scheduleTaskRetry(
        userId,
        task.id,
        {
          errorMessage: 'Temporary failure',
          delaySeconds: 300,
        },
      );

      // Move only this test task into the past.
      // Avoid waiting five minutes during testing.

      await prisma.agentTask.update({
        where: {
          id: task.id,
        },
        data: {
          nextRetryAt:
            new Date(Date.now() - 10000),
        },
      });

      const due =
        await service.findDueRetries(
          userId,
          100,
        );

      expect(
        due.some(
          (item) => item.id === task.id,
        ),
      ).toBe(true);

      const retried =
        await service.startTaskRetry(
          userId,
          task.id,
        );

      expect(retried.status)
        .toBe('PLANNING');

      expect(retried.retryCount)
        .toBe(1);

      expect(retried.nextRetryAt)
        .toBeNull();

      expect(retried.errorMessage)
        .toBeNull();

      await expect(
        service.startTaskRetry(
          userId,
          task.id,
        ),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('IT073 terminates tasks with exhausted retry budgets', async () => {
      const task =
        await createRunningTask(
          'No retry budget',
          0,
        );

      const failed =
        await service.scheduleTaskRetry(
          userId,
          task.id,
          {
            errorMessage: 'Permanent failure',
          },
        );

      expect(failed.status)
        .toBe('FAILED');

      expect(failed.errorCode)
        .toBe('RETRY_LIMIT_EXCEEDED');

      expect(failed.failedAt)
        .toBeInstanceOf(Date);

      expect(failed.nextRetryAt)
        .toBeNull();

      const steps =
        await prisma.agentTaskStep.findMany({
          where: {
            taskId: task.id,
          },
        });

      expect(
        steps.every(
          (step) => step.status === 'CANCELLED',
        ),
      ).toBe(true);
    });

    it('IT074 prevents retries beyond the task deadline', async () => {
      const task =
        await createRunningTask(
          'Retry deadline protection',
        );

      await prisma.agentTask.update({
        where: {
          id: task.id,
        },
        data: {
          deadlineAt:
            new Date(Date.now() + 60000),
        },
      });

      const failed =
        await service.scheduleTaskRetry(
          userId,
          task.id,
          {
            errorMessage: 'Temporary failure',
            delaySeconds: 120,
          },
        );

      expect(failed.status)
        .toBe('FAILED');

      expect(failed.errorCode)
        .toBe('TASK_DEADLINE_EXCEEDED');

      expect(failed.nextRetryAt)
        .toBeNull();
    });

    it('IT075 persists structured logs and calculates statistics', async () => {
      const task =
        await createRunningTask(
          'Execution log statistics',
        );

      const plan =
        await service.getExecutionPlan(
          userId,
          task.id,
        );

      const stepId =
        plan.steps[0]!.id;

      await service.createExecutionLog(
        userId,
        task.id,
        {
          stepId,
          eventType: 'TOOL_CALL_COMPLETED',
          message: 'Search completed',
          durationMs: 100,
          metadata: {
            resultCount: 5,
          },
        },
      );

      await service.createExecutionLog(
        userId,
        task.id,
        {
          stepId,
          level: 'ERROR',
          eventType: 'TOOL_CALL_FAILED',
          message: 'Temporary tool failure',
          durationMs: 300,
        },
      );

      const filtered =
        await service.findExecutionLogs(
          userId,
          task.id,
          {
            level: 'ERROR',
            stepId,
          },
        );

      expect(filtered.total)
        .toBe(1);

      expect(filtered.logs[0]?.eventType)
        .toBe('TOOL_CALL_FAILED');

      const summary =
        await service.getExecutionLogSummary(
          userId,
          task.id,
        );

      expect(summary.counts.ERROR)
        .toBe(1);

      expect(summary.totalLoggedDurationMs)
        .toBe(400);

      expect(summary.averageLoggedDurationMs)
        .toBe(200);

      expect(summary.maximumLoggedDurationMs)
        .toBe(300);

      expect(summary.totalLogs)
        .toBeGreaterThanOrEqual(6);
    });
  });

  // ==================================================
  // IT076–IT080
  // AUTHORIZATION AND CONSISTENCY: 5 TESTS
  // ==================================================

  describe('Authorization and database consistency', () => {
    it('IT076 prevents cross-user task access and modification', async () => {
      const task =
        await createTask(
          'Private user task',
        );

      await expect(
        service.findTask(
          otherUserId,
          task.id,
        ),
      ).rejects.toBeInstanceOf(
        NotFoundException,
      );

      await expect(
        service.cancelTask(
          otherUserId,
          task.id,
        ),
      ).rejects.toBeInstanceOf(
        NotFoundException,
      );

      const otherTasks =
        await service.findTasks(
          otherUserId,
        );

      expect(
        otherTasks.some(
          (item) => item.id === task.id,
        ),
      ).toBe(false);

      const stored =
        await service.findTask(
          userId,
          task.id,
        );

      expect(stored.status)
        .toBe('PENDING');
    });

    it('IT077 prevents unauthorized plan, step and log access', async () => {
      const task =
        await createPlannedTask(
          'Private execution plan',
        );

      const plan =
        await service.getExecutionPlan(
          userId,
          task.id,
        );

      const stepId =
        plan.steps[0]!.id;

      await expect(
        service.getExecutionPlan(
          otherUserId,
          task.id,
        ),
      ).rejects.toBeInstanceOf(
        NotFoundException,
      );

      await expect(
        service.findTaskStep(
          otherUserId,
          task.id,
          stepId,
        ),
      ).rejects.toBeInstanceOf(
        NotFoundException,
      );

      await expect(
        service.findExecutionLogs(
          otherUserId,
          task.id,
        ),
      ).rejects.toBeInstanceOf(
        NotFoundException,
      );

      await expect(
        service.createExecutionLog(
          otherUserId,
          task.id,
          {
            eventType: 'GENERAL',
            message: 'Unauthorized log',
          },
        ),
      ).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('IT078 prevents cross-task step references in execution logs', async () => {
      const first =
        await createPlannedTask(
          'First private task',
        );

      const second =
        await createPlannedTask(
          'Second private task',
        );

      const secondPlan =
        await service.getExecutionPlan(
          userId,
          second.id,
        );

      const before =
        await prisma.agentExecutionLog.count({
          where: {
            taskId: first.id,
          },
        });

      await expect(
        service.createExecutionLog(
          userId,
          first.id,
          {
            stepId: secondPlan.steps[0]!.id,
            eventType: 'GENERAL',
            message: 'Invalid cross-task reference',
          },
        ),
      ).rejects.toBeInstanceOf(
        NotFoundException,
      );

      const after =
        await prisma.agentExecutionLog.count({
          where: {
            taskId: first.id,
          },
        });

      expect(after).toBe(before);
    });

    it('IT079 enforces database unique and foreign key constraints', async () => {
      await service.getPreferences(userId);

      await expect(
        prisma.agentPreference.create({
          data: {
            userId,
          },
        }),
      ).rejects.toMatchObject({
        code: 'P2002',
      });

      const task =
        await createPlannedTask(
          'Database constraint verification',
        );

      await expect(
        prisma.agentTaskStep.create({
          data: {
            taskId: task.id,
            planVersion: 1,
            sequenceNumber: 1,
            name: 'Duplicate sequence',
            stepType: 'GENERAL',
          },
        }),
      ).rejects.toMatchObject({
        code: 'P2002',
      });

      await expect(
        prisma.agentTask.create({
          data: {
            userId: randomUUID(),
            title: 'Invalid user task',
            originalRequest: 'Invalid user',
          },
        }),
      ).rejects.toMatchObject({
        code: 'P2003',
      });
    });

    it('IT080 rolls back plan changes after a database constraint failure', async () => {
      const task =
        await createPlannedTask(
          'Transactional rollback',
        );

      // Intentionally insert a conflicting future
      // plan step for this isolated test task.

      const conflictingStep =
        await prisma.agentTaskStep.create({
          data: {
            taskId: task.id,
            planVersion: 2,
            sequenceNumber: 1,
            name: 'Conflicting future step',
            stepType: 'GENERAL',
            status: 'COMPLETED',
          },
        });

      const before =
        await service.getExecutionPlan(
          userId,
          task.id,
        );

      const logCountBefore =
        await prisma.agentExecutionLog.count({
          where: {
            taskId: task.id,
          },
        });

      try {
        await expect(
          service.createExecutionPlan(
            userId,
            task.id,
            {
              description: 'Conflicting new plan',
              steps: [
                {
                  name: 'New search step',
                  stepType: 'SEARCH',
                },
              ],
            },
          ),
        ).rejects.toMatchObject({
          code: 'P2002',
        });

        const after =
          await service.getExecutionPlan(
            userId,
            task.id,
          );

        expect(after.planVersion)
          .toBe(1);

        expect(after.plan)
          .toEqual(before.plan);

        expect(after.steps)
          .toHaveLength(2);

        expect(
          after.steps.every(
            (step) => step.status === 'PENDING',
          ),
        ).toBe(true);

        const logCountAfter =
          await prisma.agentExecutionLog.count({
            where: {
              taskId: task.id,
            },
          });

        expect(logCountAfter)
          .toBe(logCountBefore);

        const allSteps =
          await prisma.agentTaskStep.count({
            where: {
              taskId: task.id,
            },
          });

        expect(allSteps).toBe(3);
      } finally {
        await prisma.agentTaskStep.delete({
          where: {
            id: conflictingStep.id,
          },
        });
      }
    });
  });
});
