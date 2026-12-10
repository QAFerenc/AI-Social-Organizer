import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import type { BookingType } from '../generated/prisma/client.js';

import type { Prisma } from '../generated/prisma/client.js';
import { expandBusyPeriod, validateQueryRange } from '../calendar/calendar-time.js';

export interface CreateBookingInput {
  title: string;
  description?: string;
  location?: string;
  type: BookingType;
  startTime?: Date;
  endTime?: Date;
  externalProviderName?: string;
  externalProviderEmail?: string;
}

@Injectable()
export class BookingsService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  private async schedulingTransaction<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        return await this.prisma.$transaction(operation, {
          isolationLevel: 'Serializable',
          maxWait: 5000,
          timeout: 15000,
        });
      } catch (error) {
        if (
          typeof error !== 'object' ||
          error === null ||
          !('code' in error) ||
          error.code !== 'P2034'
        ) {
          throw error;
        }

        if (attempt === 3) {
          throw new ConflictException(
            'Scheduling conflict. Please try again.',
          );
        }
      }
    }

    throw new ConflictException(
      'Scheduling conflict. Please try again.',
    );
  }



  private async assertRecurringAvailability(
    tx: Prisma.TransactionClient,
    userIds: string[],
    startTime: Date,
    endTime: Date,
  ): Promise<void> {
    validateQueryRange(startTime, endTime);

    const periods = await tx.busyPeriod.findMany({
      where: {
        userId: { in: userIds },
        isActive: true,
      },
    });

    if (periods.some(period =>
      expandBusyPeriod(period, startTime, endTime).length > 0,
    )) {
      throw new ConflictException(
        'One or more participants are unavailable',
      );
    }
  }

  private validateTimeRange(
    startTime?: Date,
    endTime?: Date,
  ): void {
    if (!startTime && !endTime) {
      return;
    }

    if (
      !startTime ||
      !endTime ||
      !Number.isFinite(startTime.getTime()) ||
      !Number.isFinite(endTime.getTime()) ||
      startTime >= endTime
    ) {
      throw new BadRequestException(
        'Invalid booking time range',
      );
    }
  }

  async createBooking(
    organizerId: string,
    data: CreateBookingInput,
  ) {
    if (!data.title.trim()) {
      throw new BadRequestException(
        'Booking title is required',
      );
    }

    this.validateTimeRange(
      data.startTime,
      data.endTime,
    );

    return this.prisma.$transaction(async (tx) => {
      const booking = await tx.booking.create({
        data: {
          organizerId,
          title: data.title.trim(),
          description: data.description,
          location: data.location,
          type: data.type,
          startTime: data.startTime,
          endTime: data.endTime,
          externalProviderName:
            data.externalProviderName,
          externalProviderEmail:
            data.externalProviderEmail,
          status: 'DRAFT',
        },
      });

      await tx.bookingHistory.create({
        data: {
          bookingId: booking.id,
          actorId: organizerId,
          actorType: 'USER',
          action: 'CREATED',
          newStatus: 'DRAFT',
          description: 'Booking created',
        },
      });

      return booking;
    });
  }

  async findBookings(userId: string) {
    return this.prisma.booking.findMany({
      where: {
        OR: [
          { organizerId: userId },
          {
            participants: {
              some: { userId },
            },
          },
        ],
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  async findBooking(
    userId: string,
    bookingId: string,
  ) {
    const booking =
      await this.prisma.booking.findFirst({
        where: {
          id: bookingId,
          OR: [
            { organizerId: userId },
            {
              participants: {
                some: { userId },
              },
            },
          ],
        },
      });

    if (!booking) {
      throw new NotFoundException(
        'Booking not found',
      );
    }

    return booking;
  }


async inviteParticipant(
  organizerId: string,
  bookingId: string,
  participantId: string,
  isRequired = true,
) {
  if (organizerId === participantId) {
    throw new BadRequestException(
      'The organizer cannot invite themselves',
    );
  }

  return this.prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
    });

    if (!booking) {
      throw new NotFoundException(
        'Booking not found',
      );
    }

    if (booking.organizerId !== organizerId) {
      throw new ForbiddenException(
        'Only the organizer can invite participants',
      );
    }

    if (booking.type !== 'GROUP') {
      throw new BadRequestException(
        'Only group bookings support invitations',
      );
    }

    if (
      booking.status !== 'DRAFT' &&
      booking.status !== 'PENDING'
    ) {
      throw new BadRequestException(
        'Booking does not accept new participants',
      );
    }

    const user = await tx.user.findUnique({
      where: { id: participantId },
    });

    if (!user || !user.isActive) {
      throw new NotFoundException(
        'Active participant not found',
      );
    }

    const existingParticipant =
      await tx.bookingParticipant.findUnique({
        where: {
          bookingId_userId: {
            bookingId,
            userId: participantId,
          },
        },
      });

    if (existingParticipant) {
      throw new ConflictException(
        'Participant has already been invited',
      );
    }

    const participant =
      await tx.bookingParticipant.create({
        data: {
          bookingId,
          userId: participantId,
          isRequired,
          status: 'INVITED',
        },
      });

    await tx.booking.update({
      where: { id: bookingId },
      data: {
        status: 'PENDING',
      },
    });

    await tx.bookingHistory.create({
      data: {
        bookingId,
        actorId: organizerId,
        actorType: 'USER',
        action: 'INVITATION_SENT',
        previousStatus: booking.status,
        newStatus: 'PENDING',
        description: 'Participant invited',
        metadata: {
          participantId,
          isRequired,
        },
      },
    });

    return participant;
  }, {
    isolationLevel: 'Serializable',
  });
}


async respondToInvitation(
  userId: string,
  bookingId: string,
  accepted: boolean,
  responseNote?: string,
) {
  return this.prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
    });

    if (!booking) {
      throw new NotFoundException(
        'Booking not found',
      );
    }

    if (booking.status !== 'PENDING') {
      throw new BadRequestException(
        'Booking does not accept responses',
      );
    }

    const participant =
      await tx.bookingParticipant.findUnique({
        where: {
          bookingId_userId: {
            bookingId,
            userId,
          },
        },
      });

    if (!participant) {
      throw new ForbiddenException(
        'User has not been invited',
      );
    }

    if (participant.status !== 'INVITED') {
      throw new ConflictException(
        'Invitation has already been answered',
      );
    }

    const updatedParticipant =
      await tx.bookingParticipant.update({
        where: { id: participant.id },
        data: {
          status: accepted
            ? 'ACCEPTED'
            : 'DECLINED',
          responseNote,
          respondedAt: new Date(),
        },
      });

    await tx.bookingHistory.create({
      data: {
        bookingId,
        actorId: userId,
        actorType: 'USER',
        action: accepted
          ? 'PARTICIPANT_ACCEPTED'
          : 'PARTICIPANT_DECLINED',
        previousStatus: booking.status,
        newStatus: booking.status,
        description: accepted
          ? 'Participant accepted invitation'
          : 'Participant declined invitation',
        metadata: {
          participantId: participant.id,
          isRequired: participant.isRequired,
        },
      },
    });

    return updatedParticipant;
  }, {
    isolationLevel: 'Serializable',
  });
}





async withdrawParticipant(
  userId: string,
  bookingId: string,
  reason?: string,
) {
  return this.prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
    });

    if (!booking) {
      throw new NotFoundException(
        'Booking not found',
      );
    }

    if (
      booking.status !== 'PENDING' &&
      booking.status !== 'CONFIRMED'
    ) {
      throw new BadRequestException(
        'Withdrawal is not allowed',
      );
    }

    const participant =
      await tx.bookingParticipant.findUnique({
        where: {
          bookingId_userId: {
            bookingId,
            userId,
          },
        },
      });

    if (!participant) {
      throw new ForbiddenException(
        'User is not a participant',
      );
    }

    if (participant.status !== 'ACCEPTED') {
      throw new BadRequestException(
        'Only accepted participants can withdraw',
      );
    }

    const updatedParticipant =
      await tx.bookingParticipant.update({
        where: { id: participant.id },
        data: {
          status: 'WITHDRAWN',
          withdrawnAt: new Date(),
          responseNote: reason,
        },
      });

    await tx.calendarEvent.updateMany({
      where: {
        bookingId,
        userId,
      },
      data: {
        status: 'CANCELLED',
        isBusy: false,
      },
    });

    await tx.bookingHistory.create({
      data: {
        bookingId,
        actorId: userId,
        actorType: 'USER',
        action: 'PARTICIPANT_WITHDRAWN',
        previousStatus: booking.status,
        newStatus: booking.status,
        description: 'Participant withdrew',
        metadata: {
          participantId: participant.id,
          isRequired: participant.isRequired,
        },
      },
    });

    return updatedParticipant;
  }, {
    isolationLevel: 'Serializable',
  });
}



async confirmBooking(
  organizerId: string,
  bookingId: string,
) {
  return this.schedulingTransaction(async (tx)  => {
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
      include: {
        participants: true,
      },
    });

    if (!booking) {
      throw new NotFoundException(
        'Booking not found',
      );
    }

    if (booking.organizerId !== organizerId) {
      throw new ForbiddenException(
        'Only the organizer can confirm the booking',
      );
    }

    if (
      booking.status !== 'DRAFT' &&
      booking.status !== 'PENDING'
    ) {
      throw new BadRequestException(
        'Booking cannot be confirmed',
      );
    }

    if (booking.type === 'EXTERNAL') {
      throw new BadRequestException(
        'External bookings require provider confirmation',
      );
    }

    const startTime = booking.startTime;
    const endTime = booking.endTime;

    if (!startTime || !endTime) {
      throw new BadRequestException(
        'Booking times are required',
      );
    }

    this.validateTimeRange(startTime, endTime);

    if (startTime <= new Date()) {
      throw new BadRequestException(
        'Booking must be in the future',
      );
    }

    const acceptedParticipants =
      booking.participants.filter(
        (participant) =>
          participant.status === 'ACCEPTED',
      );

    if (booking.type === 'GROUP') {
      if (acceptedParticipants.length === 0) {
        throw new BadRequestException(
          'At least one participant must accept',
        );
      }

      const requiredParticipantsNotAccepted =
        booking.participants.some(
          (participant) =>
            participant.isRequired &&
            participant.status !== 'ACCEPTED',
        );

      if (requiredParticipantsNotAccepted) {
        throw new BadRequestException(
          'All required participants must accept',
        );
      }
    }

    const userIds = [
      ...new Set([
        organizerId,
        ...acceptedParticipants.map(
          (participant) => participant.userId,
        ),
      ]),
    ];

    const activeUsers = await tx.user.count({
      where: {
        id: { in: userIds },
        isActive: true,
      },
    });

    if (activeUsers !== userIds.length) {
      throw new ConflictException(
        'One or more users are inactive',
      );
    }

    await this.assertRecurringAvailability(
      tx, userIds, startTime, endTime,
    );

    const conflictingEvent =
      await tx.calendarEvent.findFirst({
        where: {
          userId: {
            in: userIds,
          },
          isBusy: true,
          status: {
            in: ['CONFIRMED', 'TENTATIVE'],
          },
          startTime: {
            lt: endTime,
          },
          endTime: {
            gt: startTime,
          },
        },
      });

    if (conflictingEvent) {
      throw new ConflictException(
        'One or more participants are unavailable',
      );
    }

    const updatedBooking =
      await tx.booking.update({
        where: {
          id: bookingId,
        },
        data: {
          status: 'CONFIRMED',
          confirmedAt: new Date(),
        },
      });

    await tx.calendarEvent.createMany({
      data: userIds.map((userId) => ({
        userId,
        bookingId,
        title: booking.title,
        description: booking.description,
        location: booking.location,
        startTime,
        endTime,
        status: 'CONFIRMED',
        source: 'MANUAL',
        isBusy: true,
      })),
    });

    await tx.bookingHistory.create({
      data: {
        bookingId,
        actorId: organizerId,
        actorType: 'USER',
        action: 'CONFIRMED',
        previousStatus: booking.status,
        newStatus: 'CONFIRMED',
        description: 'Booking confirmed',
        metadata: {
          calendarEventsCreated: userIds.length,
          acceptedParticipantCount:
            acceptedParticipants.length,
        },
      },
    });

    return updatedBooking;
    });
}



async cancelBooking(
  organizerId: string,
  bookingId: string,
  reason?: string,
) {
  return this.prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
    });

    if (!booking) {
      throw new NotFoundException(
        'Booking not found',
      );
    }

    if (booking.organizerId !== organizerId) {
      throw new ForbiddenException(
        'Only the organizer can cancel the booking',
      );
    }

    if (booking.type === 'EXTERNAL') {
      throw new BadRequestException(
        'External bookings require a cancellation request',
      );
    }

    if (
      booking.status !== 'DRAFT' &&
      booking.status !== 'PENDING' &&
      booking.status !== 'CONFIRMED' &&
      booking.status !== 'RESCHEDULING'
    ) {
      throw new BadRequestException(
        'Booking cannot be cancelled',
      );
    }

    const updatedBooking = await tx.booking.update({
      where: { id: bookingId },
      data: {
        status: 'CANCELLED',
        cancellationReason: reason,
        cancelledAt: new Date(),
        proposedStartTime: null,
        proposedEndTime: null,
      },
    });

    const updatedEvents =
      await tx.calendarEvent.updateMany({
        where: {
          bookingId,
          status: {
            not: 'CANCELLED',
          },
        },
        data: {
          status: 'CANCELLED',
          isBusy: false,
        },
      });

    await tx.bookingHistory.create({
      data: {
        bookingId,
        actorId: organizerId,
        actorType: 'USER',
        action: 'CANCELLED',
        previousStatus: booking.status,
        newStatus: 'CANCELLED',
        description: 'Booking cancelled',
        metadata: {
          calendarEventsCancelled:
            updatedEvents.count,
        },
      },
    });

    return updatedBooking;
  }, {
    isolationLevel: 'Serializable',
  });
}

async requestCancellation(
  organizerId: string,
  bookingId: string,
  reason?: string,
) {
  return this.prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
    });

    if (!booking) {
      throw new NotFoundException(
        'Booking not found',
      );
    }

    if (booking.organizerId !== organizerId) {
      throw new ForbiddenException(
        'Only the organizer can request cancellation',
      );
    }

    if (booking.type !== 'EXTERNAL') {
      throw new BadRequestException(
        'Use cancelBooking for internal bookings',
      );
    }

    if (
      booking.status !== 'CONFIRMED' &&
      booking.status !== 'RESCHEDULING'
    ) {
      throw new BadRequestException(
        'Cancellation cannot be requested',
      );
    }

    const updatedBooking = await tx.booking.update({
      where: { id: bookingId },
      data: {
        status: 'CANCELLATION_PENDING',
        cancellationReason: reason,
      },
    });

    await tx.bookingHistory.create({
      data: {
        bookingId,
        actorId: organizerId,
        actorType: 'USER',
        action: 'CANCELLATION_REQUESTED',
        previousStatus: booking.status,
        newStatus: 'CANCELLATION_PENDING',
        description:
          'External cancellation requested',
      },
    });

    return updatedBooking;
  }, {
    isolationLevel: 'Serializable',
  });
}




async requestRescheduling(
  organizerId: string,
  bookingId: string,
  proposedStartTime: Date,
  proposedEndTime: Date,
) {
  this.validateTimeRange(
    proposedStartTime,
    proposedEndTime,
  );

  if (proposedStartTime <= new Date()) {
    throw new BadRequestException(
      'Proposed appointment must be in the future',
    );
  }

  return this.prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
    });

    if (!booking) {
      throw new NotFoundException(
        'Booking not found',
      );
    }

    if (booking.organizerId !== organizerId) {
      throw new ForbiddenException(
        'Only the organizer can request rescheduling',
      );
    }

    if (booking.status !== 'CONFIRMED') {
      throw new BadRequestException(
        'Only confirmed bookings can be rescheduled',
      );
    }

    if (
      booking.startTime?.getTime() ===
        proposedStartTime.getTime() &&
      booking.endTime?.getTime() ===
        proposedEndTime.getTime()
    ) {
      throw new BadRequestException(
        'Proposed times are unchanged',
      );
    }

    const updatedBooking = await tx.booking.update({
      where: { id: bookingId },
      data: {
        status: 'RESCHEDULING',
        proposedStartTime,
        proposedEndTime,
      },
    });

    await tx.bookingHistory.create({
      data: {
        bookingId,
        actorId: organizerId,
        actorType: 'USER',
        action: 'RESCHEDULING_REQUESTED',
        previousStatus: booking.status,
        newStatus: 'RESCHEDULING',
        description: 'Rescheduling requested',
        metadata: {
          proposedStartTime:
            proposedStartTime.toISOString(),
          proposedEndTime:
            proposedEndTime.toISOString(),
        },
      },
    });

    return updatedBooking;
  }, {
    isolationLevel: 'Serializable',
  });
}
 


async confirmRescheduling(
  organizerId: string,
  bookingId: string,
) {
  return this.schedulingTransaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
    });

    if (!booking) {
      throw new NotFoundException(
        'Booking not found',
      );
    }

    if (booking.organizerId !== organizerId) {
      throw new ForbiddenException(
        'Only the organizer can confirm rescheduling',
      );
    }

    if (booking.status !== 'RESCHEDULING') {
      throw new BadRequestException(
        'Booking is not being rescheduled',
      );
    }

    if (booking.type === 'EXTERNAL') {
      throw new BadRequestException(
        'External rescheduling requires provider confirmation',
      );
    }

    if (booking.type === 'GROUP') {
      throw new BadRequestException(
        'Group rescheduling requires renewed participant consent',
      );
    }

    const startTime = booking.proposedStartTime;
    const endTime = booking.proposedEndTime;

    if (!startTime || !endTime) {
      throw new BadRequestException(
        'Proposed appointment times are missing',
      );
    }

    this.validateTimeRange(startTime, endTime);

    if (startTime <= new Date()) {
      throw new BadRequestException(
        'Proposed appointment must be in the future',
      );
    }

    const activeEvents =
      await tx.calendarEvent.findMany({
        where: {
          bookingId,
          status: 'CONFIRMED',
        },
      });

    if (activeEvents.length === 0) {
      throw new ConflictException(
        'No active calendar events found',
      );
    }

    const userIds = [
      ...new Set(
        activeEvents.map((event) => event.userId),
      ),
    ];

    const activeUsers = await tx.user.count({
      where: {
        id: { in: userIds },
        isActive: true,
      },
    });

    if (activeUsers !== userIds.length) {
      throw new ConflictException(
        'One or more users are inactive',
      );
    }

    await this.assertRecurringAvailability(
      tx, userIds, startTime, endTime,
    );

    const conflictingEvent =
      await tx.calendarEvent.findFirst({
        where: {
          userId: {
            in: userIds,
          },
          OR: [
            { bookingId: null },
            {
              bookingId: {
                not: bookingId,
              },
            },
          ],
          isBusy: true,
          status: {
            in: ['CONFIRMED', 'TENTATIVE'],
          },
          startTime: {
            lt: endTime,
          },
          endTime: {
            gt: startTime,
          },
        },
      });

    if (conflictingEvent) {
      throw new ConflictException(
        'Proposed appointment conflicts with an existing event',
      );
    }

    const updatedBooking = await tx.booking.update({
      where: { id: bookingId },
      data: {
        status: 'CONFIRMED',
        startTime,
        endTime,
        proposedStartTime: null,
        proposedEndTime: null,
      },
    });

    const updatedEvents =
      await tx.calendarEvent.updateMany({
        where: {
          bookingId,
          status: 'CONFIRMED',
        },
        data: {
          startTime,
          endTime,
        },
      });

    await tx.bookingHistory.create({
      data: {
        bookingId,
        actorId: organizerId,
        actorType: 'USER',
        action: 'RESCHEDULED',
        previousStatus: booking.status,
        newStatus: 'CONFIRMED',
        description: 'Booking rescheduled',
        metadata: {
          previousStartTime:
            booking.startTime?.toISOString() ?? null,
          previousEndTime:
            booking.endTime?.toISOString() ?? null,
          newStartTime: startTime.toISOString(),
          newEndTime: endTime.toISOString(),
          calendarEventsUpdated: updatedEvents.count,
        },
      },
    });

    return updatedBooking;
   });
}


async findBookingHistory(
  userId: string,
  bookingId: string,
) {
  return this.prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: {
        id: bookingId,
      },
      select: {
        id: true,
        organizerId: true,
      },
    });

    if (!booking) {
      throw new NotFoundException(
        'Booking not found',
      );
    }

    if (booking.organizerId !== userId) {
      throw new ForbiddenException(
        'Only the organizer can access the full booking history',
      );
    }

    return tx.bookingHistory.findMany({
      where: {
        bookingId,
      },
      orderBy: [
        { createdAt: 'asc' },
        { id: 'asc' },
      ],
      include: {
        actor: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
          },
        },
      },
    });
  }, {
    isolationLevel: 'RepeatableRead',
  });
}


}