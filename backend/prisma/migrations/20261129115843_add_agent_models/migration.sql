-- CreateEnum
CREATE TYPE "AgentAutonomyLevel" AS ENUM ('ASSISTED', 'SEMI_AUTONOMOUS', 'AUTONOMOUS');

-- CreateEnum
CREATE TYPE "TransportMode" AS ENUM ('ANY', 'WALKING', 'CYCLING', 'PUBLIC_TRANSPORT', 'DRIVING');

-- CreateEnum
CREATE TYPE "AgentTaskType" AS ENUM ('PERSONAL_APPOINTMENT', 'GROUP_EVENT', 'EXTERNAL_BOOKING', 'PROVIDER_SEARCH', 'CALENDAR_MANAGEMENT', 'COMMUNICATION', 'RESCHEDULING', 'CANCELLATION', 'GENERAL');

-- CreateEnum
CREATE TYPE "AgentTaskStatus" AS ENUM ('PENDING', 'PLANNING', 'RUNNING', 'WAITING_FOR_APPROVAL', 'WAITING_FOR_RESPONSE', 'RETRY_PENDING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AgentTaskPriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "AgentStepType" AS ENUM ('ANALYSIS', 'PLANNING', 'SEARCH', 'CALENDAR_CHECK', 'NEGOTIATION', 'COMMUNICATION', 'TOOL_CALL', 'APPROVAL', 'BOOKING', 'VALIDATION', 'REPLANNING', 'REPORTING', 'GENERAL');

-- CreateEnum
CREATE TYPE "AgentStepStatus" AS ENUM ('PENDING', 'RUNNING', 'WAITING', 'COMPLETED', 'FAILED', 'SKIPPED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AgentLogLevel" AS ENUM ('DEBUG', 'INFO', 'WARN', 'ERROR');

-- CreateEnum
CREATE TYPE "AgentLogEventType" AS ENUM ('TASK_CREATED', 'TASK_STATUS_CHANGED', 'PLAN_CREATED', 'PLAN_UPDATED', 'STEP_CREATED', 'STEP_STARTED', 'STEP_COMPLETED', 'STEP_FAILED', 'TOOL_CALL_STARTED', 'TOOL_CALL_COMPLETED', 'TOOL_CALL_FAILED', 'APPROVAL_REQUESTED', 'APPROVAL_RECEIVED', 'APPROVAL_REJECTED', 'RESPONSE_RECEIVED', 'RETRY_SCHEDULED', 'TASK_COMPLETED', 'TASK_FAILED', 'TASK_CANCELLED', 'VALIDATION_FAILED', 'GENERAL');

-- CreateTable
CREATE TABLE "AgentPreference" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "preferredLanguage" TEXT NOT NULL DEFAULT 'en',
    "autonomyLevel" "AgentAutonomyLevel" NOT NULL DEFAULT 'ASSISTED',
    "defaultDurationMinutes" INTEGER NOT NULL DEFAULT 60,
    "minimumNoticeMinutes" INTEGER NOT NULL DEFAULT 1440,
    "maximumSearchDistanceKm" INTEGER NOT NULL DEFAULT 10,
    "preferredTransport" "TransportMode" NOT NULL DEFAULT 'ANY',
    "maximumSearchResults" INTEGER NOT NULL DEFAULT 10,
    "maximumNegotiationAttempts" INTEGER NOT NULL DEFAULT 3,
    "allowExternalCommunication" BOOLEAN NOT NULL DEFAULT false,
    "allowAutomaticBooking" BOOLEAN NOT NULL DEFAULT false,
    "requireHumanApproval" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AgentPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentTask" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "originalRequest" TEXT NOT NULL,
    "taskType" "AgentTaskType" NOT NULL DEFAULT 'GENERAL',
    "status" "AgentTaskStatus" NOT NULL DEFAULT 'PENDING',
    "priority" "AgentTaskPriority" NOT NULL DEFAULT 'NORMAL',
    "context" JSONB,
    "plan" JSONB,
    "planVersion" INTEGER NOT NULL DEFAULT 0,
    "result" JSONB,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "maxRetries" INTEGER NOT NULL DEFAULT 3,
    "nextRetryAt" TIMESTAMPTZ(3),
    "deadlineAt" TIMESTAMPTZ(3),
    "startedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "failedAt" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AgentTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentTaskStep" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "planVersion" INTEGER NOT NULL,
    "sequenceNumber" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "stepType" "AgentStepType" NOT NULL,
    "status" "AgentStepStatus" NOT NULL DEFAULT 'PENDING',
    "toolName" TEXT,
    "input" JSONB,
    "output" JSONB,
    "errorMessage" TEXT,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AgentTaskStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentExecutionLog" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "stepId" UUID,
    "level" "AgentLogLevel" NOT NULL DEFAULT 'INFO',
    "eventType" "AgentLogEventType" NOT NULL,
    "message" TEXT NOT NULL,
    "metadata" JSONB,
    "durationMs" INTEGER,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentExecutionLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AgentPreference_userId_key" ON "AgentPreference"("userId");

-- CreateIndex
CREATE INDEX "AgentTask_userId_status_idx" ON "AgentTask"("userId", "status");

-- CreateIndex
CREATE INDEX "AgentTask_status_priority_createdAt_idx" ON "AgentTask"("status", "priority", "createdAt");

-- CreateIndex
CREATE INDEX "AgentTask_status_nextRetryAt_idx" ON "AgentTask"("status", "nextRetryAt");

-- CreateIndex
CREATE INDEX "AgentTask_status_deadlineAt_idx" ON "AgentTask"("status", "deadlineAt");

-- CreateIndex
CREATE INDEX "AgentTaskStep_taskId_status_idx" ON "AgentTaskStep"("taskId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AgentTaskStep_taskId_planVersion_sequenceNumber_key" ON "AgentTaskStep"("taskId", "planVersion", "sequenceNumber");

-- CreateIndex
CREATE INDEX "AgentExecutionLog_taskId_createdAt_idx" ON "AgentExecutionLog"("taskId", "createdAt");

-- CreateIndex
CREATE INDEX "AgentExecutionLog_stepId_idx" ON "AgentExecutionLog"("stepId");

-- CreateIndex
CREATE INDEX "AgentExecutionLog_level_createdAt_idx" ON "AgentExecutionLog"("level", "createdAt");

-- AddForeignKey
ALTER TABLE "AgentPreference" ADD CONSTRAINT "AgentPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentTask" ADD CONSTRAINT "AgentTask_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentTaskStep" ADD CONSTRAINT "AgentTaskStep_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "AgentTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentExecutionLog" ADD CONSTRAINT "AgentExecutionLog_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "AgentTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentExecutionLog" ADD CONSTRAINT "AgentExecutionLog_stepId_fkey" FOREIGN KEY ("stepId") REFERENCES "AgentTaskStep"("id") ON DELETE SET NULL ON UPDATE CASCADE;
