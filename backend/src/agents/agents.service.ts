import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';

import type {
  AgentAutonomyLevel,
  TransportMode,
  AgentTaskType,
  AgentTaskStatus,
  AgentTaskPriority,
  Prisma,
} from '../generated/prisma/client.js';

export interface UpdateAgentPreferenceInput {
  isEnabled?: boolean;
  preferredLanguage?: string;
  autonomyLevel?: AgentAutonomyLevel;

  defaultDurationMinutes?: number;
  minimumNoticeMinutes?: number;
  maximumSearchDistanceKm?: number;
  preferredTransport?: TransportMode;

  maximumSearchResults?: number;
  maximumNegotiationAttempts?: number;

  allowExternalCommunication?: boolean;
  allowAutomaticBooking?: boolean;
  requireHumanApproval?: boolean;
}

export interface CreateAgentTaskInput {
  title: string;
  originalRequest: string;

  taskType?: AgentTaskType;
  priority?: AgentTaskPriority;

  context?: Prisma.InputJsonValue;

  maxRetries?: number;
  deadlineAt?: Date;
}

export interface FindAgentTasksInput {
  status?: AgentTaskStatus;
  taskType?: AgentTaskType;
  priority?: AgentTaskPriority;

  skip?: number;
  take?: number;
}

export interface UpdateAgentTaskStatusInput {
  status: AgentTaskStatus;

  result?: Prisma.InputJsonValue;

  errorCode?: string;
  errorMessage?: string;
}



@Injectable()
export class AgentsService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}



private readonly taskTransitions: Record<
  AgentTaskStatus,
  readonly AgentTaskStatus[]
> = {
  PENDING: [
    'PLANNING',
    'FAILED',
    'CANCELLED',
  ],

  PLANNING: [
    'RUNNING',
    'WAITING_FOR_APPROVAL',
    'RETRY_PENDING',
    'FAILED',
    'CANCELLED',
  ],

  RUNNING: [
    'PLANNING',
    'WAITING_FOR_APPROVAL',
    'WAITING_FOR_RESPONSE',
    'RETRY_PENDING',
    'COMPLETED',
    'FAILED',
    'CANCELLED',
  ],

  WAITING_FOR_APPROVAL: [
    'PLANNING',
    'RUNNING',
    'FAILED',
    'CANCELLED',
  ],

  WAITING_FOR_RESPONSE: [
    'PLANNING',
    'RUNNING',
    'RETRY_PENDING',
    'FAILED',
    'CANCELLED',
  ],

  RETRY_PENDING: [
    'PLANNING',
    'RUNNING',
    'FAILED',
    'CANCELLED',
  ],

  COMPLETED: [],
  FAILED: [],
  CANCELLED: [],
};

private validateTaskTransition(
  currentStatus: AgentTaskStatus,
  newStatus: AgentTaskStatus,
): void {
  const allowedTransitions =
    this.taskTransitions[currentStatus];

  if (!allowedTransitions.includes(newStatus)) {
    throw new BadRequestException(
      `Invalid task transition: ${currentStatus} -> ${newStatus}`,
    );
  }

  
}




  

  private validateIntegerRange(
    value: number,
    minimum: number,
    maximum: number,
    fieldName: string,
  ): void {
    if (
      !Number.isInteger(value) ||
      value < minimum ||
      value > maximum
    ) {
      throw new BadRequestException(
        `${fieldName} must be an integer between ${minimum} and ${maximum}`,
      );
    }
  }

  private validatePreferences(
    data: UpdateAgentPreferenceInput,
  ): void {
    if (data.defaultDurationMinutes !== undefined) {
      this.validateIntegerRange(
        data.defaultDurationMinutes,
        5,
        1440,
        'defaultDurationMinutes',
      );
    }

    if (data.minimumNoticeMinutes !== undefined) {
      this.validateIntegerRange(
        data.minimumNoticeMinutes,
        0,
        43200,
        'minimumNoticeMinutes',
      );
    }

    if (data.maximumSearchDistanceKm !== undefined) {
      this.validateIntegerRange(
        data.maximumSearchDistanceKm,
        1,
        500,
        'maximumSearchDistanceKm',
      );
    }

    if (data.maximumSearchResults !== undefined) {
      this.validateIntegerRange(
        data.maximumSearchResults,
        1,
        50,
        'maximumSearchResults',
      );
    }

    if (data.maximumNegotiationAttempts !== undefined) {
      this.validateIntegerRange(
        data.maximumNegotiationAttempts,
        1,
        10,
        'maximumNegotiationAttempts',
      );
    }

    if (
      data.preferredLanguage !== undefined &&
      !/^[a-z]{2,3}(-[a-zA-Z]{2,8})*$/.test(
        data.preferredLanguage,
      )
    ) {
      throw new BadRequestException(
        'Invalid preferred language',
      );
    }
  }

  private validatePermissions(
    data: UpdateAgentPreferenceInput,
  ): void {
    if (
      data.autonomyLevel === 'ASSISTED' &&
      data.allowExternalCommunication
    ) {
      throw new BadRequestException(
        'Assisted agents cannot communicate externally without approval',
      );
    }

    if (
      data.autonomyLevel !== 'AUTONOMOUS' &&
      data.allowAutomaticBooking
    ) {
      throw new BadRequestException(
        'Automatic booking requires autonomous mode',
      );
    }

    if (
      data.autonomyLevel !== 'AUTONOMOUS' &&
      data.requireHumanApproval === false
    ) {
      throw new BadRequestException(
        'Human approval is required in this autonomy mode',
      );
    }

    if (
      data.allowAutomaticBooking &&
      data.requireHumanApproval
    ) {
      throw new BadRequestException(
        'Automatic booking conflicts with mandatory human approval',
      );
    }
  }

  async getPreferences(userId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: {
            id: true,
            isActive: true,
          },
        });

        if (!user || !user.isActive) {
          throw new NotFoundException(
            'Active user not found',
          );
        }

        return tx.agentPreference.upsert({
          where: { userId },
          update: {},
          create: { userId },
        });
      },
      {
        isolationLevel: 'Serializable',
      },
    );
  }

  async updatePreferences(
    userId: string,
    data: UpdateAgentPreferenceInput,
  ) {
    this.validatePreferences(data);

    return this.prisma.$transaction(
      async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: {
            id: true,
            isActive: true,
          },
        });

        if (!user || !user.isActive) {
          throw new NotFoundException(
            'Active user not found',
          );
        }

        const current = await tx.agentPreference.upsert({
          where: { userId },
          update: {},
          create: { userId },
        });

        const updated = {
          isEnabled:
            data.isEnabled ?? current.isEnabled,

          preferredLanguage:
            data.preferredLanguage ??
            current.preferredLanguage,

          autonomyLevel:
            data.autonomyLevel ??
            current.autonomyLevel,

          defaultDurationMinutes:
            data.defaultDurationMinutes ??
            current.defaultDurationMinutes,

          minimumNoticeMinutes:
            data.minimumNoticeMinutes ??
            current.minimumNoticeMinutes,

          maximumSearchDistanceKm:
            data.maximumSearchDistanceKm ??
            current.maximumSearchDistanceKm,

          preferredTransport:
            data.preferredTransport ??
            current.preferredTransport,

          maximumSearchResults:
            data.maximumSearchResults ??
            current.maximumSearchResults,

          maximumNegotiationAttempts:
            data.maximumNegotiationAttempts ??
            current.maximumNegotiationAttempts,

          allowExternalCommunication:
            data.allowExternalCommunication ??
            current.allowExternalCommunication,

          allowAutomaticBooking:
            data.allowAutomaticBooking ??
            current.allowAutomaticBooking,

          requireHumanApproval:
            data.requireHumanApproval ??
            current.requireHumanApproval,
        };

        this.validatePermissions(updated);

        return tx.agentPreference.update({
          where: { userId },
          data: updated,
        });
      },
      {
        isolationLevel: 'Serializable',
      },
    );
  }

  async resetPreferences(userId: string) {
    return this.updatePreferences(userId, {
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
    });
  }

  async disableAgent(userId: string) {
    return this.updatePreferences(userId, {
      isEnabled: false,
    });
  }

  async enableAgent(userId: string) {
    return this.updatePreferences(userId, {
      isEnabled: true,
    });
  }

async createTask(
  userId: string,
  data: CreateAgentTaskInput,
) {
  const title = data.title.trim();
  const originalRequest = data.originalRequest.trim();

  if (!title || title.length > 200) {
    throw new BadRequestException(
      'Task title must contain between 1 and 200 characters',
    );
  }

  if (
    !originalRequest ||
    originalRequest.length > 10000
  ) {
    throw new BadRequestException(
      'Original request must contain between 1 and 10000 characters',
    );
  }

  if (data.maxRetries !== undefined) {
    this.validateIntegerRange(
      data.maxRetries,
      0,
      10,
      'maxRetries',
    );
  }

  if (
    data.deadlineAt !== undefined &&
    (
      !Number.isFinite(data.deadlineAt.getTime()) ||
      data.deadlineAt <= new Date()
    )
  ) {
    throw new BadRequestException(
      'Task deadline must be a valid future date',
    );
  }

  return this.prisma.$transaction(
    async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          isActive: true,
        },
      });

      if (!user || !user.isActive) {
        throw new NotFoundException(
          'Active user not found',
        );
      }

      const preferences =
        await tx.agentPreference.upsert({
          where: { userId },
          update: {},
          create: { userId },
        });

      if (!preferences.isEnabled) {
        throw new BadRequestException(
          'Personal AI agent is disabled',
        );
      }

      const task = await tx.agentTask.create({
        data: {
          userId,
          title,
          originalRequest,

          taskType: data.taskType ?? 'GENERAL',
          priority: data.priority ?? 'NORMAL',

          context: data.context,

          status: 'PENDING',
          planVersion: 0,
          retryCount: 0,
          maxRetries: data.maxRetries ?? 3,

          deadlineAt: data.deadlineAt,
        },
      });

      await tx.agentExecutionLog.create({
        data: {
          taskId: task.id,
          level: 'INFO',
          eventType: 'TASK_CREATED',
          message: 'AI task created',
          metadata: {
            taskType: task.taskType,
            priority: task.priority,
          },
        },
      });

      return task;
    },
    {
      isolationLevel: 'Serializable',
    },
  );
}

async findTasks(
  userId: string,
  filters: FindAgentTasksInput = {},
) {
  const skip = filters.skip ?? 0;
  const take = filters.take ?? 50;

  this.validateIntegerRange(
    skip,
    0,
    1000000,
    'skip',
  );

  this.validateIntegerRange(
    take,
    1,
    100,
    'take',
  );

  return this.prisma.agentTask.findMany({
    where: {
      userId,
      status: filters.status,
      taskType: filters.taskType,
      priority: filters.priority,
    },

    orderBy: [
      { createdAt: 'desc' },
      { id: 'desc' },
    ],

    skip,
    take,
  });
}

async findTask(
  userId: string,
  taskId: string,
) {
  const task = await this.prisma.agentTask.findFirst({
    where: {
      id: taskId,
      userId,
    },
  });

  if (!task) {
    throw new NotFoundException(
      'AI task not found',
    );
  }

  return task;
}


  async updateTaskStatus(
    userId: string,
    taskId: string,
    data: UpdateAgentTaskStatusInput,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        const task = await tx.agentTask.findFirst({
          where: {
            id: taskId,
            userId,
          },
        });

        if (!task) {
          throw new NotFoundException(
            'AI task not found',
          );
        }

        this.validateTaskTransition(
          task.status,
          data.status,
        );

        if (data.status === 'RETRY_PENDING') {
          throw new BadRequestException(
            'Retries must use the retry scheduling operation',
          );
        }

        if (
          task.status === 'RETRY_PENDING' &&
          ['PLANNING', 'RUNNING'].includes(data.status)
        ) {
          throw new BadRequestException(
            'Retries must use the retry execution operation',
          );
        }

        if (
          data.status === 'COMPLETED' &&
          data.result === undefined
        ) {
          throw new BadRequestException(
            'Completed tasks require a result',
          );
        }

        if (
          data.status === 'FAILED' &&
          !data.errorMessage?.trim()
        ) {
          throw new BadRequestException(
            'Failed tasks require an error message',
          );
        }

        if (
          data.errorMessage !== undefined &&
          data.errorMessage.length > 2000
        ) {
          throw new BadRequestException(
            'Error message is too long',
          );
        }

        if (
          data.errorCode !== undefined &&
          data.errorCode.length > 100
        ) {
          throw new BadRequestException(
            'Error code is too long',
          );
        }

        const now = new Date();

        if (
          ['PLANNING', 'RUNNING', 'COMPLETED']
            .includes(data.status)
        ) {
          const user = await tx.user.findUnique({
            where: { id: userId },
            select: {
              isActive: true,
              agentPreference: {
                select: {
                  isEnabled: true,
                },
              },
            },
          });

          if (
            !user?.isActive ||
            user.agentPreference?.isEnabled === false
          ) {
            throw new BadRequestException(
              'Personal AI agent is unavailable',
            );
          }

          if (
            task.deadlineAt &&
            task.deadlineAt <= now
          ) {
            throw new BadRequestException(
              'Task deadline has expired',
            );
          }
        }

        if (
          data.status === 'RUNNING' ||
          data.status === 'COMPLETED'
        ) {
          if (task.planVersion < 1) {
            throw new BadRequestException(
              'Task requires an execution plan',
            );
          }

          const stepCount =
            await tx.agentTaskStep.count({
              where: {
                taskId,
                planVersion: task.planVersion,
              },
            });

          if (stepCount === 0) {
            throw new BadRequestException(
              'Execution plan contains no steps',
            );
          }
        }

        if (data.status === 'COMPLETED') {
          const unfinishedSteps =
            await tx.agentTaskStep.count({
              where: {
                taskId,
                planVersion: task.planVersion,
                status: {
                  notIn: ['COMPLETED', 'SKIPPED'],
                },
              },
            });

          if (unfinishedSteps > 0) {
            throw new ConflictException(
              'Execution plan is not successfully completed',
            );
          }
        }

        const updateData:
          Prisma.AgentTaskUpdateManyMutationInput = {
            status: data.status,
          };

        if (
          ['PLANNING', 'RUNNING'].includes(data.status) &&
          !task.startedAt
        ) {
          updateData.startedAt = now;
        }

        if (data.status === 'COMPLETED') {
          updateData.completedAt = now;
          updateData.result = data.result;
          updateData.errorCode = null;
          updateData.errorMessage = null;
          updateData.nextRetryAt = null;
        }

        if (data.status === 'FAILED') {
          updateData.failedAt = now;
          updateData.errorCode = data.errorCode ?? null;
          updateData.errorMessage =
            data.errorMessage?.trim();
          updateData.nextRetryAt = null;
        }

        if (data.status === 'CANCELLED') {
          updateData.cancelledAt = now;
          updateData.nextRetryAt = null;
        }

        const updated = await tx.agentTask.updateMany({
          where: {
            id: taskId,
            userId,
            status: task.status,
          },
          data: updateData,
        });

        if (updated.count !== 1) {
          throw new ConflictException(
            'AI task status has changed',
          );
        }

        let cancelledSteps = 0;

        if (
          data.status === 'FAILED' ||
          data.status === 'CANCELLED'
        ) {
          const result =
            await tx.agentTaskStep.updateMany({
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
                completedAt: now,
              },
            });

          cancelledSteps = result.count;
        }

        const eventType =
          data.status === 'COMPLETED'
            ? 'TASK_COMPLETED'
            : data.status === 'FAILED'
              ? 'TASK_FAILED'
              : data.status === 'CANCELLED'
                ? 'TASK_CANCELLED'
                : 'TASK_STATUS_CHANGED';

        await tx.agentExecutionLog.create({
          data: {
            taskId,
            level:
              data.status === 'FAILED'
                ? 'ERROR'
                : 'INFO',
            eventType,
            message:
              `Task status changed from ${task.status} to ${data.status}`,
            metadata: {
              previousStatus: task.status,
              newStatus: data.status,
              cancelledSteps,
            },
          },
        });

        return tx.agentTask.findUniqueOrThrow({
          where: {
            id: taskId,
          },
        });
      },
      {
        isolationLevel: 'Serializable',
      },
    );
  }


async cancelTask(
  userId: string,
  taskId: string,
) {
  return this.updateTaskStatus(
    userId,
    taskId,
    {
      status: 'CANCELLED',
    },
  );
}

async completeTask(
  userId: string,
  taskId: string,
  result: Prisma.InputJsonValue,
) {
  return this.updateTaskStatus(
    userId,
    taskId,
    {
      status: 'COMPLETED',
      result,
    },
  );
}

async failTask(
  userId: string,
  taskId: string,
  errorMessage: string,
  errorCode?: string,
) {
  return this.updateTaskStatus(
    userId,
    taskId,
    {
      status: 'FAILED',
      errorMessage,
      errorCode,
    },
  );
}



  // ==================================================
  // STEP 9.12.3
  // EXECUTION PLANS AND DYNAMIC REPLANNING
  // ==================================================

  private readonly stepTransitions: Record<
    string,
    readonly string[]
  > = {
    PENDING: [
      'RUNNING',
      'SKIPPED',
      'CANCELLED',
    ],

    RUNNING: [
      'WAITING',
      'COMPLETED',
      'FAILED',
      'CANCELLED',
    ],

    WAITING: [
      'RUNNING',
      'COMPLETED',
      'FAILED',
      'CANCELLED',
    ],

    COMPLETED: [],
    FAILED: [],
    SKIPPED: [],
    CANCELLED: [],
  };

  private validateStepTransition(
    currentStatus: string,
    newStatus: string,
  ): void {
    const allowedTransitions =
      this.stepTransitions[currentStatus] ?? [];

    if (!allowedTransitions.includes(newStatus)) {
      throw new BadRequestException(
        `Invalid step transition: ${currentStatus} -> ${newStatus}`,
      );
    }
  }

  // ==================================================
  // CREATE OR REPLACE EXECUTION PLAN
  // ==================================================

  async createExecutionPlan(
    userId: string,
    taskId: string,
    plan: {
      description: string;

      steps: {
        name: string;
        description?: string;

        stepType:
          | 'ANALYSIS'
          | 'PLANNING'
          | 'SEARCH'
          | 'CALENDAR_CHECK'
          | 'NEGOTIATION'
          | 'COMMUNICATION'
          | 'TOOL_CALL'
          | 'APPROVAL'
          | 'BOOKING'
          | 'VALIDATION'
          | 'REPLANNING'
          | 'REPORTING'
          | 'GENERAL';

        toolName?: string;
        input?: Prisma.InputJsonValue;
      }[];
    },
  ) {
    if (
      !plan.description.trim() ||
      plan.description.length > 10000
    ) {
      throw new BadRequestException(
        'Invalid execution plan description',
      );
    }

    if (
      !Array.isArray(plan.steps) ||
      plan.steps.length < 1 ||
      plan.steps.length > 100
    ) {
      throw new BadRequestException(
        'Execution plan must contain between 1 and 100 steps',
      );
    }

    for (const step of plan.steps) {
      if (
        !step.name.trim() ||
        step.name.length > 200
      ) {
        throw new BadRequestException(
          'Invalid execution step name',
        );
      }

      if (
        step.description !== undefined &&
        step.description.length > 2000
      ) {
        throw new BadRequestException(
          'Execution step description is too long',
        );
      }

      if (
        step.toolName !== undefined &&
        step.toolName.length > 200
      ) {
        throw new BadRequestException(
          'Tool name is too long',
        );
      }
    }

    return this.prisma.$transaction(
      async (tx) => {
        const task = await tx.agentTask.findFirst({
          where: {
            id: taskId,
            userId,
          },
        });

        if (!task) {
          throw new NotFoundException(
            'AI task not found',
          );
        }

        if (task.status !== 'PLANNING') {
          throw new BadRequestException(
            'Execution plans can only be created in PLANNING status',
          );
        }

        const user = await tx.user.findUnique({
          where: { id: userId },
          select: {
            isActive: true,
            agentPreference: {
              select: {
                isEnabled: true,
              },
            },
          },
        });

        if (
          !user?.isActive ||
          user.agentPreference?.isEnabled === false
        ) {
          throw new BadRequestException(
            'Personal AI agent is unavailable',
          );
        }

        const now = new Date();

        if (
          task.deadlineAt &&
          task.deadlineAt <= now
        ) {
          throw new BadRequestException(
            'Task deadline has expired',
          );
        }

        const activeSteps =
          await tx.agentTaskStep.count({
            where: {
              taskId,
              status: {
                in: ['RUNNING', 'WAITING'],
              },
            },
          });

        if (activeSteps > 0) {
          throw new ConflictException(
            'Active execution steps must be resolved before replanning',
          );
        }

        const newPlanVersion =
          task.planVersion + 1;

        const isReplanning =
          task.planVersion > 0;

        if (isReplanning) {
          await tx.agentTaskStep.updateMany({
            where: {
              taskId,
              status: 'PENDING',
            },
            data: {
              status: 'CANCELLED',
              completedAt: now,
            },
          });
        }

        const updated =
          await tx.agentTask.updateMany({
            where: {
              id: taskId,
              userId,
              status: 'PLANNING',
              planVersion: task.planVersion,
            },

            data: {
              planVersion: newPlanVersion,

              plan: {
                description:
                  plan.description.trim(),

                stepCount: plan.steps.length,

                version: newPlanVersion,

                createdAt: now.toISOString(),
              },
            },
          });

        if (updated.count !== 1) {
          throw new ConflictException(
            'Execution plan has changed',
          );
        }

        await tx.agentTaskStep.createMany({
          data: plan.steps.map(
            (step, index) => ({
              taskId,

              planVersion: newPlanVersion,

              sequenceNumber: index + 1,

              name: step.name.trim(),

              description: step.description,

              stepType: step.stepType,

              toolName: step.toolName,

              input: step.input,

              status: 'PENDING' as const,

              retryCount: 0,
            }),
          ),
        });

        await tx.agentExecutionLog.create({
          data: {
            taskId,

            level: 'INFO',

            eventType: isReplanning
              ? 'PLAN_UPDATED'
              : 'PLAN_CREATED',

            message: isReplanning
              ? 'Execution plan updated'
              : 'Execution plan created',

            metadata: {
              previousPlanVersion:
                task.planVersion,

              newPlanVersion,

              stepCount: plan.steps.length,
            },
          },
        });

        return tx.agentTask.findUniqueOrThrow({
          where: {
            id: taskId,
          },

          include: {
            steps: {
              where: {
                planVersion: newPlanVersion,
              },

              orderBy: {
                sequenceNumber: 'asc',
              },
            },
          },
        });
      },

      {
        isolationLevel: 'Serializable',
      },
    );
  }

  // ==================================================
  // RETRIEVE CURRENT EXECUTION PLAN
  // ==================================================

  async getExecutionPlan(
    userId: string,
    taskId: string,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        const task = await tx.agentTask.findFirst({
          where: {
            id: taskId,
            userId,
          },
        });

        if (!task) {
          throw new NotFoundException(
            'AI task not found',
          );
        }

        const steps =
          await tx.agentTaskStep.findMany({
            where: {
              taskId,

              planVersion: task.planVersion,
            },

            orderBy: {
              sequenceNumber: 'asc',
            },
          });

        return {
          taskId: task.id,

          planVersion: task.planVersion,

          plan: task.plan,

          steps,
        };
      },

      {
        isolationLevel: 'RepeatableRead',
      },
    );
  }

  // ==================================================
  // RETRIEVE EXECUTION PLAN HISTORY
  // ==================================================

  async getPlanHistory(
    userId: string,
    taskId: string,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        const task = await tx.agentTask.findFirst({
          where: {
            id: taskId,
            userId,
          },
        });

        if (!task) {
          throw new NotFoundException(
            'AI task not found',
          );
        }

        return tx.agentTaskStep.findMany({
          where: {
            taskId,
          },

          orderBy: [
            { planVersion: 'asc' },
            { sequenceNumber: 'asc' },
          ],
        });
      },

      {
        isolationLevel: 'RepeatableRead',
      },
    );
  }

  // ==================================================
  // RETRIEVE INDIVIDUAL EXECUTION STEP
  // ==================================================

  async findTaskStep(
    userId: string,
    taskId: string,
    stepId: string,
  ) {
    const step =
      await this.prisma.agentTaskStep.findFirst({
        where: {
          id: stepId,

          taskId,

          task: {
            userId,
          },
        },
      });

    if (!step) {
      throw new NotFoundException(
        'Execution step not found',
      );
    }

    return step;
  }

  // ==================================================
  // FIND NEXT PENDING EXECUTION STEP
  // ==================================================

  async getNextPendingStep(
    userId: string,
    taskId: string,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        const task = await tx.agentTask.findFirst({
          where: {
            id: taskId,
            userId,
          },
        });

        if (!task) {
          throw new NotFoundException(
            'AI task not found',
          );
        }

        if (task.status !== 'RUNNING') {
          return null;
        }

        const nextStep =
          await tx.agentTaskStep.findFirst({
            where: {
              taskId,

              planVersion: task.planVersion,

              status: {
                notIn: [
                  'COMPLETED',
                  'SKIPPED',
                ],
              },
            },

            orderBy: {
              sequenceNumber: 'asc',
            },
          });

        return nextStep?.status === 'PENDING'
          ? nextStep
          : null;
      },

      {
        isolationLevel: 'RepeatableRead',
      },
    );
  }

  // ==================================================
  // UPDATE EXECUTION STEP STATUS
  // ==================================================

  async updateTaskStepStatus(
    userId: string,
    taskId: string,
    stepId: string,
    data: {
      status:
        | 'PENDING'
        | 'RUNNING'
        | 'WAITING'
        | 'COMPLETED'
        | 'FAILED'
        | 'SKIPPED'
        | 'CANCELLED';

      output?: Prisma.InputJsonValue;

      errorMessage?: string;
    },
  ) {
    if (
      data.status === 'FAILED' &&
      !data.errorMessage?.trim()
    ) {
      throw new BadRequestException(
        'Failed execution steps require an error message',
      );
    }

    if (
      data.errorMessage !== undefined &&
      data.errorMessage.length > 2000
    ) {
      throw new BadRequestException(
        'Execution step error message is too long',
      );
    }

    return this.prisma.$transaction(
      async (tx) => {
        const task = await tx.agentTask.findFirst({
          where: {
            id: taskId,
            userId,
          },
        });

        if (!task) {
          throw new NotFoundException(
            'AI task not found',
          );
        }

        const step =
          await tx.agentTaskStep.findFirst({
            where: {
              id: stepId,
              taskId,
            },
          });

        if (!step) {
          throw new NotFoundException(
            'Execution step not found',
          );
        }

        if (
          step.planVersion !== task.planVersion
        ) {
          throw new BadRequestException(
            'Historical execution steps cannot be modified',
          );
        }

        if (
          [
            'COMPLETED',
            'FAILED',
            'CANCELLED',
          ].includes(task.status)
        ) {
          throw new BadRequestException(
            'Terminal tasks cannot execute steps',
          );
        }

        this.validateStepTransition(
          step.status,
          data.status,
        );

        const now = new Date();

        if (data.status === 'RUNNING') {
          if (task.status !== 'RUNNING') {
            throw new BadRequestException(
              'Parent task must be running',
            );
          }

          const user = await tx.user.findUnique({
            where: { id: userId },

            select: {
              isActive: true,

              agentPreference: {
                select: {
                  isEnabled: true,
                },
              },
            },
          });

          if (
            !user?.isActive ||
            user.agentPreference?.isEnabled === false
          ) {
            throw new BadRequestException(
              'Personal AI agent is unavailable',
            );
          }

          if (
            task.deadlineAt &&
            task.deadlineAt <= now
          ) {
            throw new BadRequestException(
              'Task deadline has expired',
            );
          }

          const unfinishedPreviousSteps =
            await tx.agentTaskStep.count({
              where: {
                taskId,

                planVersion: task.planVersion,

                sequenceNumber: {
                  lt: step.sequenceNumber,
                },

                status: {
                  notIn: [
                    'COMPLETED',
                    'SKIPPED',
                  ],
                },
              },
            });

          if (unfinishedPreviousSteps > 0) {
            throw new ConflictException(
              'Previous execution steps must be resolved first',
            );
          }

          const otherActiveSteps =
            await tx.agentTaskStep.count({
              where: {
                taskId,

                planVersion: task.planVersion,

                id: {
                  not: stepId,
                },

                status: {
                  in: [
                    'RUNNING',
                    'WAITING',
                  ],
                },
              },
            });

          if (otherActiveSteps > 0) {
            throw new ConflictException(
              'Another execution step is active',
            );
          }
        }

        const updateData:
          Prisma.AgentTaskStepUpdateManyMutationInput = {
            status: data.status,
          };

        if (
          data.status === 'RUNNING' &&
          !step.startedAt
        ) {
          updateData.startedAt = now;
        }

        if (data.output !== undefined) {
          updateData.output = data.output;
        }

        if (data.status === 'FAILED') {
          updateData.errorMessage =
            data.errorMessage?.trim();
        }

        if (
          [
            'COMPLETED',
            'FAILED',
            'SKIPPED',
            'CANCELLED',
          ].includes(data.status)
        ) {
          updateData.completedAt = now;
        }

        const updated =
          await tx.agentTaskStep.updateMany({
            where: {
              id: stepId,

              taskId,

              status: step.status,

              planVersion: task.planVersion,
            },

            data: updateData,
          });

        if (updated.count !== 1) {
          throw new ConflictException(
            'Execution step status has changed',
          );
        }

        const eventType =
          data.status === 'RUNNING'
            ? 'STEP_STARTED'
            : data.status === 'COMPLETED'
              ? 'STEP_COMPLETED'
              : data.status === 'FAILED'
                ? 'STEP_FAILED'
                : 'GENERAL';

        await tx.agentExecutionLog.create({
          data: {
            taskId,

            stepId,

            level:
              data.status === 'FAILED'
                ? 'ERROR'
                : 'INFO',

            eventType,

            message:
              `Execution step changed from ${step.status} to ${data.status}`,

            metadata: {
              previousStatus: step.status,

              newStatus: data.status,

              planVersion: step.planVersion,

              sequenceNumber:
                step.sequenceNumber,
            },
          },
        });

        return tx.agentTaskStep.findUniqueOrThrow({
          where: {
            id: stepId,
          },
        });
      },

      {
        isolationLevel: 'Serializable',
      },
    );
  }

  // ==================================================
  // EXECUTION STEP CONVENIENCE METHODS
  // ==================================================

  async startTaskStep(
    userId: string,
    taskId: string,
    stepId: string,
  ) {
    return this.updateTaskStepStatus(
      userId,
      taskId,
      stepId,
      {
        status: 'RUNNING',
      },
    );
  }

  async completeTaskStep(
    userId: string,
    taskId: string,
    stepId: string,
    output?: Prisma.InputJsonValue,
  ) {
    return this.updateTaskStepStatus(
      userId,
      taskId,
      stepId,
      {
        status: 'COMPLETED',
        output,
      },
    );
  }

  async failTaskStep(
    userId: string,
    taskId: string,
    stepId: string,
    errorMessage: string,
  ) {
    return this.updateTaskStepStatus(
      userId,
      taskId,
      stepId,
      {
        status: 'FAILED',
        errorMessage,
      },
    );
  }

  async skipTaskStep(
    userId: string,
    taskId: string,
    stepId: string,
  ) {
    return this.updateTaskStepStatus(
      userId,
      taskId,
      stepId,
      {
        status: 'SKIPPED',
      },
    );
  }

  async cancelTaskStep(
    userId: string,
    taskId: string,
    stepId: string,
  ) {
    return this.updateTaskStepStatus(
      userId,
      taskId,
      stepId,
      {
        status: 'CANCELLED',
      },
    );
  }

  async waitForTaskStep(
    userId: string,
    taskId: string,
    stepId: string,
  ) {
    return this.updateTaskStepStatus(
      userId,
      taskId,
      stepId,
      {
        status: 'WAITING',
      },
    );
  }

  // ==================================================
  // EXECUTION PROGRESS
  // ==================================================

  async getTaskProgress(
    userId: string,
    taskId: string,
  ) {
    const executionPlan =
      await this.getExecutionPlan(
        userId,
        taskId,
      );

    const steps = executionPlan.steps;

    const total = steps.length;

    const completed = steps.filter(
      (step) => step.status === 'COMPLETED',
    ).length;

    const failed = steps.filter(
      (step) => step.status === 'FAILED',
    ).length;

    const pending = steps.filter(
      (step) => step.status === 'PENDING',
    ).length;

    const running = steps.filter(
      (step) => step.status === 'RUNNING',
    ).length;

    const waiting = steps.filter(
      (step) => step.status === 'WAITING',
    ).length;

    const skipped = steps.filter(
      (step) => step.status === 'SKIPPED',
    ).length;

    const cancelled = steps.filter(
      (step) => step.status === 'CANCELLED',
    ).length;

    const progressPercentage =
      total === 0
        ? 0
        : Math.round(
            ((completed + skipped) / total) *
              100,
          );

    return {
      taskId,

      planVersion: executionPlan.planVersion,

      total,

      completed,

      failed,

      pending,

      running,

      waiting,

      skipped,

      cancelled,

      progressPercentage,

      isPlanSuccessful:
        total > 0 &&
        completed + skipped === total,
    };
  }


  // ==================================================
  // STEP 9.12.4
  // RETRY MANAGEMENT AND EXECUTION LOGGING
  // ==================================================

  private calculateRetryDelaySeconds(
    retryCount: number,
  ): number {
    return Math.min(
      30 * Math.pow(2, retryCount),
      1800,
    );
  }

  // ==================================================
  // SCHEDULE TASK RETRY
  // ==================================================

  async scheduleTaskRetry(
    userId: string,
    taskId: string,
    data: {
      errorMessage: string;
      errorCode?: string;
      delaySeconds?: number;
    },
  ) {
    const errorMessage =
      data.errorMessage.trim();

    if (
      !errorMessage ||
      errorMessage.length > 2000
    ) {
      throw new BadRequestException(
        'Invalid retry error message',
      );
    }

    if (
      data.errorCode !== undefined &&
      data.errorCode.length > 100
    ) {
      throw new BadRequestException(
        'Error code is too long',
      );
    }

    if (data.delaySeconds !== undefined) {
      this.validateIntegerRange(
        data.delaySeconds,
        1,
        86400,
        'delaySeconds',
      );
    }

    return this.prisma.$transaction(
      async (tx) => {
        const task =
          await tx.agentTask.findFirst({
            where: {
              id: taskId,
              userId,
            },
          });

        if (!task) {
          throw new NotFoundException(
            'AI task not found',
          );
        }

        this.validateTaskTransition(
          task.status,
          'RETRY_PENDING',
        );

        const now = new Date();

        const delaySeconds =
          data.delaySeconds ??
          this.calculateRetryDelaySeconds(
            task.retryCount,
          );

        const nextRetryAt = new Date(
          now.getTime() +
            delaySeconds * 1000,
        );

        const retriesExhausted =
          task.retryCount >= task.maxRetries;

        const deadlineExceeded =
          task.deadlineAt !== null &&
          nextRetryAt >= task.deadlineAt;

        const activeSteps =
          await tx.agentTaskStep.count({
            where: {
              taskId,
              status: {
                in: ['RUNNING', 'WAITING'],
              },
            },
          });

        if (activeSteps > 0) {
          throw new ConflictException(
            'Active execution steps must be resolved before retry scheduling',
          );
        }

        if (
          retriesExhausted ||
          deadlineExceeded
        ) {
          const failureReason =
            retriesExhausted
              ? 'RETRY_LIMIT_EXCEEDED'
              : 'TASK_DEADLINE_EXCEEDED';

          const updated =
            await tx.agentTask.updateMany({
              where: {
                id: taskId,
                userId,
                status: task.status,
                retryCount: task.retryCount,
              },

              data: {
                status: 'FAILED',

                failedAt: now,

                errorCode: failureReason,

                errorMessage,

                nextRetryAt: null,
              },
            });

          if (updated.count !== 1) {
            throw new ConflictException(
              'AI task has changed',
            );
          }

          await tx.agentTaskStep.updateMany({
            where: {
              taskId,

              status: 'PENDING',
            },

            data: {
              status: 'CANCELLED',
              completedAt: now,
            },
          });

          await tx.agentExecutionLog.create({
            data: {
              taskId,

              level: 'ERROR',

              eventType: 'TASK_FAILED',

              message:
                'Task cannot be retried',

              metadata: {
                reason: failureReason,

                retryCount:
                  task.retryCount,

                maxRetries:
                  task.maxRetries,
              },
            },
          });

          return tx.agentTask.findUniqueOrThrow({
            where: {
              id: taskId,
            },
          });
        }

        const user =
          await tx.user.findUnique({
            where: {
              id: userId,
            },

            select: {
              isActive: true,

              agentPreference: {
                select: {
                  isEnabled: true,
                },
              },
            },
          });

        if (
          !user?.isActive ||
          user.agentPreference?.isEnabled === false
        ) {
          throw new BadRequestException(
            'Personal AI agent is unavailable',
          );
        }

        const updated =
          await tx.agentTask.updateMany({
            where: {
              id: taskId,

              userId,

              status: task.status,

              retryCount: task.retryCount,
            },

            data: {
              status: 'RETRY_PENDING',

              nextRetryAt,

              errorCode:
                data.errorCode ?? null,

              errorMessage,
            },
          });

        if (updated.count !== 1) {
          throw new ConflictException(
            'AI task has changed',
          );
        }

        await tx.agentExecutionLog.create({
          data: {
            taskId,

            level: 'WARN',

            eventType: 'RETRY_SCHEDULED',

            message:
              'AI task retry scheduled',

            metadata: {
              previousStatus: task.status,

              retryAttempt:
                task.retryCount + 1,

              maxRetries:
                task.maxRetries,

              delaySeconds,

              nextRetryAt:
                nextRetryAt.toISOString(),
            },
          },
        });

        return tx.agentTask.findUniqueOrThrow({
          where: {
            id: taskId,
          },
        });
      },

      {
        isolationLevel: 'Serializable',
      },
    );
  }

  // ==================================================
  // FIND RETRIES THAT ARE READY
  // ==================================================

  async findDueRetries(
    userId: string,
    limit = 50,
  ) {
    this.validateIntegerRange(
      limit,
      1,
      100,
      'limit',
    );

    const now = new Date();

    return this.prisma.agentTask.findMany({
      where: {
        userId,

        status: 'RETRY_PENDING',

        nextRetryAt: {
          lte: now,
        },

        OR: [
          {
            deadlineAt: null,
          },
          {
            deadlineAt: {
              gt: now,
            },
          },
        ],

        user: {
          isActive: true,

          agentPreference: {
            is: {
              isEnabled: true,
            },
          },
        },
      },

      orderBy: [
        {
          nextRetryAt: 'asc',
        },
        {
          createdAt: 'asc',
        },
        {
          id: 'asc',
        },
      ],

      take: limit,
    });
  }

  // ==================================================
  // START SCHEDULED RETRY
  // ==================================================

  async startTaskRetry(
    userId: string,
    taskId: string,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        const task =
          await tx.agentTask.findFirst({
            where: {
              id: taskId,
              userId,
            },
          });

        if (!task) {
          throw new NotFoundException(
            'AI task not found',
          );
        }

        if (
          task.status !== 'RETRY_PENDING'
        ) {
          throw new BadRequestException(
            'Task is not waiting for a retry',
          );
        }

        const now = new Date();

        if (
          !task.nextRetryAt ||
          task.nextRetryAt > now
        ) {
          throw new BadRequestException(
            'Scheduled retry is not due yet',
          );
        }

        if (
          task.retryCount >= task.maxRetries
        ) {
          throw new BadRequestException(
            'Task retry limit exceeded',
          );
        }

        if (
          task.deadlineAt &&
          task.deadlineAt <= now
        ) {
          throw new BadRequestException(
            'Task deadline has expired',
          );
        }

        const user =
          await tx.user.findUnique({
            where: {
              id: userId,
            },

            select: {
              isActive: true,

              agentPreference: {
                select: {
                  isEnabled: true,
                },
              },
            },
          });

        if (
          !user?.isActive ||
          user.agentPreference?.isEnabled === false
        ) {
          throw new BadRequestException(
            'Personal AI agent is unavailable',
          );
        }

        const activeSteps =
          await tx.agentTaskStep.count({
            where: {
              taskId,

              status: {
                in: ['RUNNING', 'WAITING'],
              },
            },
          });

        if (activeSteps > 0) {
          throw new ConflictException(
            'Active execution steps must be resolved before retrying',
          );
        }

        const updated =
          await tx.agentTask.updateMany({
            where: {
              id: taskId,

              userId,

              status: 'RETRY_PENDING',

              retryCount: task.retryCount,

              nextRetryAt: {
                lte: now,
              },
            },

            data: {
              status: 'PLANNING',

              retryCount: {
                increment: 1,
              },

              nextRetryAt: null,

              errorCode: null,

              errorMessage: null,

              startedAt:
                task.startedAt ?? now,
            },
          });

        if (updated.count !== 1) {
          throw new ConflictException(
            'AI task retry has already changed',
          );
        }

        await tx.agentExecutionLog.create({
          data: {
            taskId,

            level: 'INFO',

            eventType: 'TASK_STATUS_CHANGED',

            message:
              'Scheduled task retry started',

            metadata: {
              previousStatus:
                'RETRY_PENDING',

              newStatus:
                'PLANNING',

              retryAttempt:
                task.retryCount + 1,

              maxRetries:
                task.maxRetries,
            },
          },
        });

        return tx.agentTask.findUniqueOrThrow({
          where: {
            id: taskId,
          },
        });
      },

      {
        isolationLevel: 'Serializable',
      },
    );
  }

  // ==================================================
  // RETRIEVE RETRY INFORMATION
  // ==================================================

  async getRetryInformation(
    userId: string,
    taskId: string,
  ) {
    const task =
      await this.findTask(
        userId,
        taskId,
      );

    const now = new Date();

    const remainingRetries = Math.max(
      0,
      task.maxRetries -
        task.retryCount,
    );

    const deadlineExpired =
      task.deadlineAt !== null &&
      task.deadlineAt <= now;

    return {
      taskId: task.id,

      status: task.status,

      retryCount: task.retryCount,

      maxRetries: task.maxRetries,

      remainingRetries,

      nextRetryAt: task.nextRetryAt,

      errorCode: task.errorCode,

      errorMessage: task.errorMessage,

      deadlineExpired,

      isRetryDue:
        task.status === 'RETRY_PENDING' &&
        task.nextRetryAt !== null &&
        task.nextRetryAt <= now &&
        remainingRetries > 0 &&
        !deadlineExpired,
    };
  }

  // ==================================================
  // CREATE EXECUTION LOG
  // ==================================================

  async createExecutionLog(
    userId: string,
    taskId: string,
    data: {
      stepId?: string;

      level?:
        | 'DEBUG'
        | 'INFO'
        | 'WARN'
        | 'ERROR';

      eventType:
        | 'TOOL_CALL_STARTED'
        | 'TOOL_CALL_COMPLETED'
        | 'TOOL_CALL_FAILED'
        | 'APPROVAL_REQUESTED'
        | 'APPROVAL_RECEIVED'
        | 'APPROVAL_REJECTED'
        | 'RESPONSE_RECEIVED'
        | 'VALIDATION_FAILED'
        | 'GENERAL';

      message: string;

      metadata?: Prisma.InputJsonValue;

      durationMs?: number;
    },
  ) {
    const message =
      data.message.trim();

    if (
      !message ||
      message.length > 2000
    ) {
      throw new BadRequestException(
        'Invalid execution log message',
      );
    }

    if (data.durationMs !== undefined) {
      this.validateIntegerRange(
        data.durationMs,
        0,
        2147483647,
        'durationMs',
      );
    }

    const allowedEventTypes = [
      'TOOL_CALL_STARTED',
      'TOOL_CALL_COMPLETED',
      'TOOL_CALL_FAILED',
      'APPROVAL_REQUESTED',
      'APPROVAL_RECEIVED',
      'APPROVAL_REJECTED',
      'RESPONSE_RECEIVED',
      'VALIDATION_FAILED',
      'GENERAL',
    ];

    if (
      !allowedEventTypes.includes(
        data.eventType,
      )
    ) {
      throw new BadRequestException(
        'Invalid execution log event type',
      );
    }

    return this.prisma.$transaction(
      async (tx) => {
        const task =
          await tx.agentTask.findFirst({
            where: {
              id: taskId,
              userId,
            },

            select: {
              id: true,
            },
          });

        if (!task) {
          throw new NotFoundException(
            'AI task not found',
          );
        }

        if (data.stepId !== undefined) {
          const step =
            await tx.agentTaskStep.findFirst({
              where: {
                id: data.stepId,
                taskId,
              },

              select: {
                id: true,
              },
            });

          if (!step) {
            throw new NotFoundException(
              'Execution step not found in this task',
            );
          }
        }

        return tx.agentExecutionLog.create({
          data: {
            taskId,

            stepId: data.stepId,

            level: data.level ?? 'INFO',

            eventType: data.eventType,

            message,

            metadata: data.metadata,

            durationMs: data.durationMs,
          },
        });
      },

      {
        isolationLevel: 'Serializable',
      },
    );
  }

  // ==================================================
  // RETRIEVE EXECUTION LOGS
  // ==================================================

  async findExecutionLogs(
    userId: string,
    taskId: string,
    filters: {
      stepId?: string;

      level?:
        | 'DEBUG'
        | 'INFO'
        | 'WARN'
        | 'ERROR';

      eventType?:
        import('../generated/prisma/client.js')
          .AgentLogEventType;

      skip?: number;

      take?: number;
    } = {},
  ) {
    const skip =
      filters.skip ?? 0;

    const take =
      filters.take ?? 50;

    this.validateIntegerRange(
      skip,
      0,
      1000000,
      'skip',
    );

    this.validateIntegerRange(
      take,
      1,
      100,
      'take',
    );

    return this.prisma.$transaction(
      async (tx) => {
        const task =
          await tx.agentTask.findFirst({
            where: {
              id: taskId,
              userId,
            },

            select: {
              id: true,
            },
          });

        if (!task) {
          throw new NotFoundException(
            'AI task not found',
          );
        }

        const where = {
          taskId,

          stepId: filters.stepId,

          level: filters.level,

          eventType: filters.eventType,
        };

        const total =
          await tx.agentExecutionLog.count({
            where,
          });

        const logs =
          await tx.agentExecutionLog.findMany({
            where,

            orderBy: [
              {
                createdAt: 'asc',
              },
              {
                id: 'asc',
              },
            ],

            skip,

            take,
          });

        return {
          taskId,

          total,

          skip,

          take,

          logs,
        };
      },

      {
        isolationLevel: 'RepeatableRead',
      },
    );
  }

  // ==================================================
  // RETRIEVE EXECUTION LOG SUMMARY
  // ==================================================

  async getExecutionLogSummary(
    userId: string,
    taskId: string,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        const task =
          await tx.agentTask.findFirst({
            where: {
              id: taskId,
              userId,
            },

            select: {
              id: true,
            },
          });

        if (!task) {
          throw new NotFoundException(
            'AI task not found',
          );
        }

        const grouped =
          await tx.agentExecutionLog.groupBy({
            by: ['level'],

            where: {
              taskId,
            },

            _count: {
              _all: true,
            },
          });

        const counts = {
          DEBUG: 0,
          INFO: 0,
          WARN: 0,
          ERROR: 0,
        };

        for (const group of grouped) {
          counts[group.level] =
            group._count._all;
        }

        const duration =
          await tx.agentExecutionLog.aggregate({
            where: {
              taskId,
            },

            _sum: {
              durationMs: true,
            },

            _avg: {
              durationMs: true,
            },

            _max: {
              durationMs: true,
            },
          });

        return {
          taskId,

          totalLogs:
            counts.DEBUG +
            counts.INFO +
            counts.WARN +
            counts.ERROR,

          counts,

          totalLoggedDurationMs:
            duration._sum.durationMs ?? 0,

          averageLoggedDurationMs:
            duration._avg.durationMs ?? 0,

          maximumLoggedDurationMs:
            duration._max.durationMs ?? 0,
        };
      },

      {
        isolationLevel: 'RepeatableRead',
      },
    );
  }


}