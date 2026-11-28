/*
  Warnings:

  - A unique constraint covering the columns `[bookingId,userId]` on the table `CalendarEvent` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "BookingType" AS ENUM ('PERSONAL', 'GROUP', 'EXTERNAL');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('DRAFT', 'PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLATION_PENDING', 'CANCELLED', 'RESCHEDULING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "ParticipantStatus" AS ENUM ('INVITED', 'ACCEPTED', 'DECLINED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "BookingAction" AS ENUM ('CREATED', 'INVITATION_SENT', 'PARTICIPANT_ACCEPTED', 'PARTICIPANT_DECLINED', 'PARTICIPANT_WITHDRAWN', 'CONFIRMED', 'CANCELLATION_REQUESTED', 'CANCELLED', 'RESCHEDULING_REQUESTED', 'RESCHEDULED', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "BookingActorType" AS ENUM ('USER', 'AI_AGENT', 'SYSTEM', 'EXTERNAL');

-- AlterTable
ALTER TABLE "CalendarEvent" ADD COLUMN     "bookingId" UUID;

-- CreateTable
CREATE TABLE "Booking" (
    "id" UUID NOT NULL,
    "organizerId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "location" TEXT,
    "type" "BookingType" NOT NULL,
    "status" "BookingStatus" NOT NULL DEFAULT 'DRAFT',
    "startTime" TIMESTAMPTZ(3),
    "endTime" TIMESTAMPTZ(3),
    "proposedStartTime" TIMESTAMPTZ(3),
    "proposedEndTime" TIMESTAMPTZ(3),
    "externalProviderName" TEXT,
    "externalProviderEmail" TEXT,
    "externalReference" TEXT,
    "cancellationReason" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingParticipant" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "ParticipantStatus" NOT NULL DEFAULT 'INVITED',
    "isRequired" BOOLEAN NOT NULL DEFAULT true,
    "responseNote" TEXT,
    "invitedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),
    "withdrawnAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingHistory" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "actorId" UUID,
    "actorType" "BookingActorType" NOT NULL,
    "action" "BookingAction" NOT NULL,
    "previousStatus" "BookingStatus",
    "newStatus" "BookingStatus",
    "description" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Booking_organizerId_status_idx" ON "Booking"("organizerId", "status");

-- CreateIndex
CREATE INDEX "Booking_status_startTime_idx" ON "Booking"("status", "startTime");

-- CreateIndex
CREATE INDEX "BookingParticipant_userId_status_idx" ON "BookingParticipant"("userId", "status");

-- CreateIndex
CREATE INDEX "BookingParticipant_bookingId_status_idx" ON "BookingParticipant"("bookingId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "BookingParticipant_bookingId_userId_key" ON "BookingParticipant"("bookingId", "userId");

-- CreateIndex
CREATE INDEX "BookingHistory_bookingId_createdAt_idx" ON "BookingHistory"("bookingId", "createdAt");

-- CreateIndex
CREATE INDEX "BookingHistory_actorId_idx" ON "BookingHistory"("actorId");

-- CreateIndex
CREATE INDEX "BookingHistory_action_idx" ON "BookingHistory"("action");

-- CreateIndex
CREATE UNIQUE INDEX "CalendarEvent_bookingId_userId_key" ON "CalendarEvent"("bookingId", "userId");

-- AddForeignKey
ALTER TABLE "CalendarEvent" ADD CONSTRAINT "CalendarEvent_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_organizerId_fkey" FOREIGN KEY ("organizerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingParticipant" ADD CONSTRAINT "BookingParticipant_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingParticipant" ADD CONSTRAINT "BookingParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingHistory" ADD CONSTRAINT "BookingHistory_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingHistory" ADD CONSTRAINT "BookingHistory_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
