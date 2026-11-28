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
  ForbiddenException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import { BookingsService } from './bookings.service.js';

describe('BookingsService integration', () => {
  let prisma: PrismaService;
  let service: BookingsService;

  let organizerId: string;
  let participantId: string;
  let unrelatedUserId: string;

  const testRunId = randomUUID();

  const organizerEmail =
    `booking-organizer-${testRunId}@example.com`;

  const participantEmail =
    `booking-participant-${testRunId}@example.com`;

  const unrelatedUserEmail =
    `booking-unrelated-${testRunId}@example.com`;

  const testEmails = [
    organizerEmail,
    participantEmail,
    unrelatedUserEmail,
  ];

  const startTime =
    new Date('2099-06-15T17:00:00Z');

  const endTime =
    new Date('2099-06-15T19:00:00Z');

  beforeAll(async () => {
    prisma = new PrismaService();

    await prisma.$connect();

    service = new BookingsService(prisma);

    const organizer = await prisma.user.create({
      data: {
        email: organizerEmail,
        passwordHash: 'integration-test-only',
        firstName: 'Test',
        lastName: 'Organizer',
        emailVerified: true,
        isActive: true,
      },
    });

    organizerId = organizer.id;

    const participant = await prisma.user.create({
      data: {
        email: participantEmail,
        passwordHash: 'integration-test-only',
        firstName: 'Test',
        lastName: 'Participant',
        emailVerified: true,
        isActive: true,
      },
    });

    participantId = participant.id;

    const unrelatedUser = await prisma.user.create({
      data: {
        email: unrelatedUserEmail,
        passwordHash: 'integration-test-only',
        firstName: 'Test',
        lastName: 'Unrelated',
        emailVerified: true,
        isActive: true,
      },
    });

    unrelatedUserId = unrelatedUser.id;
  });

  afterAll(async () => {
    if (!prisma) {
      return;
    }

    try {
      const testUsers = await prisma.user.findMany({
        where: {
          email: {
            in: testEmails,
          },
        },
        select: {
          id: true,
        },
      });

      const testUserIds = testUsers.map(
        (user) => user.id,
      );

      const testBookings =
        await prisma.booking.findMany({
          where: {
            organizerId: {
              in: testUserIds,
            },
          },
          select: {
            id: true,
          },
        });

      const testBookingIds = testBookings.map(
        (booking) => booking.id,
      );

      await prisma.$transaction(async (tx) => {
        await tx.calendarEvent.deleteMany({
          where: {
            OR: [
              {
                userId: {
                  in: testUserIds,
                },
              },
              {
                bookingId: {
                  in: testBookingIds,
                },
              },
            ],
          },
        });

        await tx.booking.deleteMany({
          where: {
            id: {
              in: testBookingIds,
            },
          },
        });

        await tx.user.deleteMany({
          where: {
            email: {
              in: testEmails,
            },
          },
        });
      });
    } finally {
      await prisma.$disconnect();
    }
  });

  // IT021
  it('IT021 - should persist a personal booking', async () => {
    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration personal appointment',
        type: 'PERSONAL',
        startTime,
        endTime,
      },
    );

    const storedBooking =
      await prisma.booking.findUniqueOrThrow({
        where: {
          id: booking.id,
        },
      });

    expect(storedBooking.organizerId)
      .toBe(organizerId);

    expect(storedBooking.title)
      .toBe('Integration personal appointment');

    expect(storedBooking.type)
      .toBe('PERSONAL');

    expect(storedBooking.status)
      .toBe('DRAFT');

    expect(storedBooking.startTime)
      .toEqual(startTime);

    expect(storedBooking.endTime)
      .toEqual(endTime);
  });

  // IT022
  it('IT022 - should persist booking creation history', async () => {
    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration history test',
        type: 'GROUP',
      },
    );

    const history =
      await prisma.bookingHistory.findMany({
        where: {
          bookingId: booking.id,
        },
      });

    expect(history).toHaveLength(1);

    expect(history[0]).toEqual(
      expect.objectContaining({
        bookingId: booking.id,
        actorId: organizerId,
        actorType: 'USER',
        action: 'CREATED',
        newStatus: 'DRAFT',
      }),
    );
  });

  // IT023
  it('IT023 - should persist a draft without appointment times', async () => {
    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration future appointment',
        type: 'GROUP',
      },
    );

    const storedBooking =
      await prisma.booking.findUniqueOrThrow({
        where: {
          id: booking.id,
        },
      });

    expect(storedBooking.status)
      .toBe('DRAFT');

    expect(storedBooking.startTime)
      .toBeNull();

    expect(storedBooking.endTime)
      .toBeNull();
  });

  // IT024
  it('IT024 - should retrieve bookings belonging to the organizer', async () => {
    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration retrieval test',
        type: 'PERSONAL',
      },
    );

    const unrelatedBooking =
      await service.createBooking(
        unrelatedUserId,
        {
          title: 'Unrelated user appointment',
          type: 'PERSONAL',
        },
      );

    const bookings = await service.findBookings(
      organizerId,
    );

    expect(
      bookings.some(
        (item) => item.id === booking.id,
      ),
    ).toBe(true);

    expect(
      bookings.some(
        (item) => item.id === unrelatedBooking.id,
      ),
    ).toBe(false);
  });

  // IT025
  it('IT025 - should prevent unrelated users from retrieving a booking', async () => {
    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration authorization test',
        type: 'PERSONAL',
      },
    );

    await expect(
      service.findBooking(
        unrelatedUserId,
        booking.id,
      ),
    ).rejects.toThrow(NotFoundException);

    const accessibleBooking =
      await service.findBooking(
        organizerId,
        booking.id,
      );

    expect(accessibleBooking.id)
      .toBe(booking.id);
  });

  // IT026
  it('IT026 - should reject invalid bookings without persisting them', async () => {
    const countBefore = await prisma.booking.count({
      where: {
        organizerId,
      },
    });

    await expect(
      service.createBooking(
        organizerId,
        {
          title: 'Invalid integration appointment',
          type: 'PERSONAL',
          startTime: endTime,
          endTime: startTime,
        },
      ),
    ).rejects.toThrow(BadRequestException);

    const countAfter = await prisma.booking.count({
      where: {
        organizerId,
      },
    });

    expect(countAfter).toBe(countBefore);
  });


describe('Participant invitations and responses', () => {
  // IT027
  it('IT027 - should persist a participant invitation', async () => {
    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration invitation test',
        type: 'GROUP',
        startTime,
        endTime,
      },
    );

    const invitation = await service.inviteParticipant(
      organizerId,
      booking.id,
      participantId,
      true,
    );

    const storedParticipant =
      await prisma.bookingParticipant.findUniqueOrThrow({
        where: {
          id: invitation.id,
        },
      });

    expect(storedParticipant.bookingId)
      .toBe(booking.id);

    expect(storedParticipant.userId)
      .toBe(participantId);

    expect(storedParticipant.status)
      .toBe('INVITED');

    expect(storedParticipant.isRequired)
      .toBe(true);

    const storedBooking =
      await prisma.booking.findUniqueOrThrow({
        where: {
          id: booking.id,
        },
      });

    expect(storedBooking.status)
      .toBe('PENDING');

    const history =
      await prisma.bookingHistory.findMany({
        where: {
          bookingId: booking.id,
          action: 'INVITATION_SENT',
        },
      });

    expect(history).toHaveLength(1);
  });

  // IT028
  it('IT028 - should prevent duplicate invitations', async () => {
    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration duplicate invitation test',
        type: 'GROUP',
      },
    );

    await service.inviteParticipant(
      organizerId,
      booking.id,
      participantId,
    );

    await expect(
      service.inviteParticipant(
        organizerId,
        booking.id,
        participantId,
      ),
    ).rejects.toThrow(ConflictException);

    const participantCount =
      await prisma.bookingParticipant.count({
        where: {
          bookingId: booking.id,
          userId: participantId,
        },
      });

    expect(participantCount).toBe(1);

    const historyCount =
      await prisma.bookingHistory.count({
        where: {
          bookingId: booking.id,
          action: 'INVITATION_SENT',
        },
      });

    expect(historyCount).toBe(1);
  });

  // IT029
  it('IT029 - should allow invited participants to retrieve bookings', async () => {
    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration participant retrieval test',
        type: 'GROUP',
      },
    );

    await service.inviteParticipant(
      organizerId,
      booking.id,
      participantId,
    );

    const participantBookings =
      await service.findBookings(participantId);

    expect(
      participantBookings.some(
        (item) => item.id === booking.id,
      ),
    ).toBe(true);

    const accessibleBooking =
      await service.findBooking(
        participantId,
        booking.id,
      );

    expect(accessibleBooking.id)
      .toBe(booking.id);

    await expect(
      service.findBooking(
        unrelatedUserId,
        booking.id,
      ),
    ).rejects.toThrow(NotFoundException);
  });

  // IT030
  it('IT030 - should persist participant acceptance', async () => {
    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration acceptance test',
        type: 'GROUP',
        startTime,
        endTime,
      },
    );

    const invitation =
      await service.inviteParticipant(
        organizerId,
        booking.id,
        participantId,
      );

    await service.respondToInvitation(
      participantId,
      booking.id,
      true,
      'I will attend',
    );

    const storedParticipant =
      await prisma.bookingParticipant.findUniqueOrThrow({
        where: {
          id: invitation.id,
        },
      });

    expect(storedParticipant.status)
      .toBe('ACCEPTED');

    expect(storedParticipant.responseNote)
      .toBe('I will attend');

    expect(storedParticipant.respondedAt)
      .toBeInstanceOf(Date);

    const history =
      await prisma.bookingHistory.findMany({
        where: {
          bookingId: booking.id,
          action: 'PARTICIPANT_ACCEPTED',
        },
      });

    expect(history).toHaveLength(1);

    expect(history[0].actorId)
      .toBe(participantId);
  });

  // IT031
  it('IT031 - should persist participant rejection', async () => {
    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration rejection test',
        type: 'GROUP',
      },
    );

    const invitation =
      await service.inviteParticipant(
        organizerId,
        booking.id,
        participantId,
      );

    await service.respondToInvitation(
      participantId,
      booking.id,
      false,
      'I am unavailable',
    );

    const storedParticipant =
      await prisma.bookingParticipant.findUniqueOrThrow({
        where: {
          id: invitation.id,
        },
      });

    expect(storedParticipant.status)
      .toBe('DECLINED');

    expect(storedParticipant.responseNote)
      .toBe('I am unavailable');

    expect(storedParticipant.respondedAt)
      .toBeInstanceOf(Date);

    const history =
      await prisma.bookingHistory.findMany({
        where: {
          bookingId: booking.id,
          action: 'PARTICIPANT_DECLINED',
        },
      });

    expect(history).toHaveLength(1);

    expect(history[0].actorId)
      .toBe(participantId);
  });

  // IT032
  it('IT032 - should persist participant withdrawal', async () => {
    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration withdrawal test',
        type: 'GROUP',
      },
    );

    const invitation =
      await service.inviteParticipant(
        organizerId,
        booking.id,
        participantId,
      );

    await service.respondToInvitation(
      participantId,
      booking.id,
      true,
    );

    await service.withdrawParticipant(
      participantId,
      booking.id,
      'Change of plans',
    );

    const storedParticipant =
      await prisma.bookingParticipant.findUniqueOrThrow({
        where: {
          id: invitation.id,
        },
      });

    expect(storedParticipant.status)
      .toBe('WITHDRAWN');

    expect(storedParticipant.withdrawnAt)
      .toBeInstanceOf(Date);

    expect(storedParticipant.responseNote)
      .toBe('Change of plans');

    const history =
      await prisma.bookingHistory.findMany({
        where: {
          bookingId: booking.id,
          action: 'PARTICIPANT_WITHDRAWN',
        },
      });

    expect(history).toHaveLength(1);

    expect(history[0].actorId)
      .toBe(participantId);

    const storedBooking =
      await prisma.booking.findUniqueOrThrow({
        where: {
          id: booking.id,
        },
      });

    expect(storedBooking.status)
      .toBe('PENDING');
  });
});
describe('Booking confirmation and calendar synchronization', () => {
  // IT033
  it('IT033 - should confirm a personal booking and create a calendar event', async () => {
    const appointmentStart =
      new Date('2099-07-01T10:00:00Z');

    const appointmentEnd =
      new Date('2099-07-01T11:00:00Z');

    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration personal confirmation',
        type: 'PERSONAL',
        startTime: appointmentStart,
        endTime: appointmentEnd,
      },
    );

    await service.confirmBooking(
      organizerId,
      booking.id,
    );

    const storedBooking =
      await prisma.booking.findUniqueOrThrow({
        where: {
          id: booking.id,
        },
      });

    expect(storedBooking.status)
      .toBe('CONFIRMED');

    expect(storedBooking.confirmedAt)
      .toBeInstanceOf(Date);

    const events =
      await prisma.calendarEvent.findMany({
        where: {
          bookingId: booking.id,
        },
      });

    expect(events).toHaveLength(1);

    expect(events[0]).toEqual(
      expect.objectContaining({
        bookingId: booking.id,
        userId: organizerId,
        title: booking.title,
        startTime: appointmentStart,
        endTime: appointmentEnd,
        status: 'CONFIRMED',
        isBusy: true,
      }),
    );
  });

  // IT034
  it('IT034 - should confirm a group booking and synchronize participant calendars', async () => {
    const appointmentStart =
      new Date('2099-07-02T17:00:00Z');

    const appointmentEnd =
      new Date('2099-07-02T19:00:00Z');

    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration group confirmation',
        type: 'GROUP',
        startTime: appointmentStart,
        endTime: appointmentEnd,
      },
    );

    await service.inviteParticipant(
      organizerId,
      booking.id,
      participantId,
      true,
    );

    await service.respondToInvitation(
      participantId,
      booking.id,
      true,
    );

    const confirmed = await service.confirmBooking(
      organizerId,
      booking.id,
    );

    expect(confirmed.status)
      .toBe('CONFIRMED');

    const events =
      await prisma.calendarEvent.findMany({
        where: {
          bookingId: booking.id,
        },
      });

    expect(events).toHaveLength(2);

    expect(events.map((event) => event.userId))
      .toEqual(
        expect.arrayContaining([
          organizerId,
          participantId,
        ]),
      );

    for (const event of events) {
      expect(event.status)
        .toBe('CONFIRMED');

      expect(event.isBusy)
        .toBe(true);

      expect(event.startTime)
        .toEqual(appointmentStart);

      expect(event.endTime)
        .toEqual(appointmentEnd);
    }

    const history =
      await prisma.bookingHistory.findMany({
        where: {
          bookingId: booking.id,
          action: 'CONFIRMED',
        },
      });

    expect(history).toHaveLength(1);

    expect(history[0].metadata).toEqual({
      calendarEventsCreated: 2,
      acceptedParticipantCount: 1,
    });
  });

  // IT035
  it('IT035 - should prevent confirmation without required participant consent', async () => {
    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration required consent',
        type: 'GROUP',
        startTime:
          new Date('2099-07-03T17:00:00Z'),
        endTime:
          new Date('2099-07-03T19:00:00Z'),
      },
    );

    await service.inviteParticipant(
      organizerId,
      booking.id,
      participantId,
      true,
    );

    await service.inviteParticipant(
      organizerId,
      booking.id,
      unrelatedUserId,
      true,
    );

    await service.respondToInvitation(
      participantId,
      booking.id,
      true,
    );

    await service.respondToInvitation(
      unrelatedUserId,
      booking.id,
      false,
    );

    await expect(
      service.confirmBooking(
        organizerId,
        booking.id,
      ),
    ).rejects.toThrow(
      'All required participants must accept',
    );

    const storedBooking =
      await prisma.booking.findUniqueOrThrow({
        where: {
          id: booking.id,
        },
      });

    expect(storedBooking.status)
      .toBe('PENDING');

    expect(storedBooking.confirmedAt)
      .toBeNull();

    const eventCount =
      await prisma.calendarEvent.count({
        where: {
          bookingId: booking.id,
        },
      });

    expect(eventCount).toBe(0);

    const confirmationCount =
      await prisma.bookingHistory.count({
        where: {
          bookingId: booking.id,
          action: 'CONFIRMED',
        },
      });

    expect(confirmationCount).toBe(0);
  });

  // IT036
  it('IT036 - should allow confirmation when an optional participant declines', async () => {
    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration optional consent',
        type: 'GROUP',
        startTime:
          new Date('2099-07-04T17:00:00Z'),
        endTime:
          new Date('2099-07-04T19:00:00Z'),
      },
    );

    await service.inviteParticipant(
      organizerId,
      booking.id,
      participantId,
      true,
    );

    await service.inviteParticipant(
      organizerId,
      booking.id,
      unrelatedUserId,
      false,
    );

    await service.respondToInvitation(
      participantId,
      booking.id,
      true,
    );

    await service.respondToInvitation(
      unrelatedUserId,
      booking.id,
      false,
    );

    const confirmed = await service.confirmBooking(
      organizerId,
      booking.id,
    );

    expect(confirmed.status)
      .toBe('CONFIRMED');

    const events =
      await prisma.calendarEvent.findMany({
        where: {
          bookingId: booking.id,
        },
      });

    expect(events).toHaveLength(2);

    const eventUserIds =
      events.map((event) => event.userId);

    expect(eventUserIds).toContain(organizerId);
    expect(eventUserIds).toContain(participantId);

    expect(eventUserIds)
      .not.toContain(unrelatedUserId);
  });

  // IT037
  it('IT037 - should prevent overlapping bookings', async () => {
    const firstBooking =
      await service.createBooking(
        organizerId,
        {
          title: 'Integration existing appointment',
          type: 'PERSONAL',
          startTime:
            new Date('2099-07-05T10:00:00Z'),
          endTime:
            new Date('2099-07-05T12:00:00Z'),
        },
      );

    await service.confirmBooking(
      organizerId,
      firstBooking.id,
    );

    const secondBooking =
      await service.createBooking(
        organizerId,
        {
          title: 'Integration overlapping appointment',
          type: 'PERSONAL',
          startTime:
            new Date('2099-07-05T11:00:00Z'),
          endTime:
            new Date('2099-07-05T13:00:00Z'),
        },
      );

    await expect(
      service.confirmBooking(
        organizerId,
        secondBooking.id,
      ),
    ).rejects.toThrow(ConflictException);

    const storedFirstBooking =
      await prisma.booking.findUniqueOrThrow({
        where: {
          id: firstBooking.id,
        },
      });

    const storedSecondBooking =
      await prisma.booking.findUniqueOrThrow({
        where: {
          id: secondBooking.id,
        },
      });

    expect(storedFirstBooking.status)
      .toBe('CONFIRMED');

    expect(storedSecondBooking.status)
      .toBe('DRAFT');

    const firstEventCount =
      await prisma.calendarEvent.count({
        where: {
          bookingId: firstBooking.id,
        },
      });

    const secondEventCount =
      await prisma.calendarEvent.count({
        where: {
          bookingId: secondBooking.id,
        },
      });

    expect(firstEventCount).toBe(1);
    expect(secondEventCount).toBe(0);
  });

  // IT038
  it('IT038 - should release participant calendar reservation after withdrawal', async () => {
    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration confirmed withdrawal',
        type: 'GROUP',
        startTime:
          new Date('2099-07-06T17:00:00Z'),
        endTime:
          new Date('2099-07-06T19:00:00Z'),
      },
    );

    const invitation =
      await service.inviteParticipant(
        organizerId,
        booking.id,
        participantId,
        true,
      );

    await service.respondToInvitation(
      participantId,
      booking.id,
      true,
    );

    await service.confirmBooking(
      organizerId,
      booking.id,
    );

    await service.withdrawParticipant(
      participantId,
      booking.id,
      'Unable to attend',
    );

    const storedParticipant =
      await prisma.bookingParticipant.findUniqueOrThrow({
        where: {
          id: invitation.id,
        },
      });

    expect(storedParticipant.status)
      .toBe('WITHDRAWN');

    const participantEvent =
      await prisma.calendarEvent.findFirstOrThrow({
        where: {
          bookingId: booking.id,
          userId: participantId,
        },
      });

    expect(participantEvent.status)
      .toBe('CANCELLED');

    expect(participantEvent.isBusy)
      .toBe(false);

    const organizerEvent =
      await prisma.calendarEvent.findFirstOrThrow({
        where: {
          bookingId: booking.id,
          userId: organizerId,
        },
      });

    expect(organizerEvent.status)
      .toBe('CONFIRMED');

    expect(organizerEvent.isBusy)
      .toBe(true);

    const storedBooking =
      await prisma.booking.findUniqueOrThrow({
        where: {
          id: booking.id,
        },
      });

    expect(storedBooking.status)
      .toBe('CONFIRMED');
  });
});




describe('Booking cancellation and rescheduling', () => {
  // IT039
  it('IT039 - should cancel a confirmed group booking and release all calendar reservations', async () => {
    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration group cancellation',
        type: 'GROUP',
        startTime:
          new Date('2099-08-01T17:00:00Z'),
        endTime:
          new Date('2099-08-01T19:00:00Z'),
      },
    );

    await service.inviteParticipant(
      organizerId,
      booking.id,
      participantId,
    );

    await service.respondToInvitation(
      participantId,
      booking.id,
      true,
    );

    await service.confirmBooking(
      organizerId,
      booking.id,
    );

    await service.cancelBooking(
      organizerId,
      booking.id,
      'Change of plans',
    );

    const storedBooking =
      await prisma.booking.findUniqueOrThrow({
        where: {
          id: booking.id,
        },
      });

    expect(storedBooking.status)
      .toBe('CANCELLED');

    expect(storedBooking.cancellationReason)
      .toBe('Change of plans');

    expect(storedBooking.cancelledAt)
      .toBeInstanceOf(Date);

    const events =
      await prisma.calendarEvent.findMany({
        where: {
          bookingId: booking.id,
        },
      });

    expect(events).toHaveLength(2);

    for (const event of events) {
      expect(event.status)
        .toBe('CANCELLED');

      expect(event.isBusy)
        .toBe(false);
    }

    const history =
      await prisma.bookingHistory.findMany({
        where: {
          bookingId: booking.id,
          action: 'CANCELLED',
        },
      });

    expect(history).toHaveLength(1);

    expect(history[0].metadata).toEqual({
      calendarEventsCancelled: 2,
    });
  });

  // IT040
  it('IT040 - should allow a new booking in a cancelled time slot', async () => {
    const appointmentStart =
      new Date('2099-08-02T10:00:00Z');

    const appointmentEnd =
      new Date('2099-08-02T12:00:00Z');

    const firstBooking =
      await service.createBooking(
        organizerId,
        {
          title: 'Integration original appointment',
          type: 'PERSONAL',
          startTime: appointmentStart,
          endTime: appointmentEnd,
        },
      );

    await service.confirmBooking(
      organizerId,
      firstBooking.id,
    );

    await service.cancelBooking(
      organizerId,
      firstBooking.id,
    );

    const secondBooking =
      await service.createBooking(
        organizerId,
        {
          title: 'Integration replacement appointment',
          type: 'PERSONAL',
          startTime: appointmentStart,
          endTime: appointmentEnd,
        },
      );

    const confirmed =
      await service.confirmBooking(
        organizerId,
        secondBooking.id,
      );

    expect(confirmed.status)
      .toBe('CONFIRMED');

    const activeEvents =
      await prisma.calendarEvent.findMany({
        where: {
          userId: organizerId,
          startTime: appointmentStart,
          endTime: appointmentEnd,
          status: 'CONFIRMED',
          isBusy: true,
        },
      });

    expect(activeEvents).toHaveLength(1);

    expect(activeEvents[0].bookingId)
      .toBe(secondBooking.id);

    const cancelledEvent =
      await prisma.calendarEvent.findFirstOrThrow({
        where: {
          bookingId: firstBooking.id,
        },
      });

    expect(cancelledEvent.status)
      .toBe('CANCELLED');

    expect(cancelledEvent.isBusy)
      .toBe(false);
  });

  // IT041
  it('IT041 - should preserve external calendar reservations while cancellation is pending', async () => {
    const appointmentStart =
      new Date('2099-08-03T09:00:00Z');

    const appointmentEnd =
      new Date('2099-08-03T10:00:00Z');

    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration dental appointment',
        type: 'EXTERNAL',
        startTime: appointmentStart,
        endTime: appointmentEnd,
        externalProviderName: 'Test Dental Clinic',
        externalProviderEmail: 'clinic@example.com',
      },
    );

    // Prepare a previously confirmed external
    // appointment as a database test fixture.
    await prisma.$transaction(async (tx) => {
      await tx.booking.update({
        where: {
          id: booking.id,
        },
        data: {
          status: 'CONFIRMED',
          confirmedAt: new Date(),
          externalReference: 'TEST-EXTERNAL-001',
        },
      });

      await tx.calendarEvent.create({
        data: {
          userId: organizerId,
          bookingId: booking.id,
          title: booking.title,
          startTime: appointmentStart,
          endTime: appointmentEnd,
          status: 'CONFIRMED',
          source: 'EXTERNAL',
          isBusy: true,
        },
      });
    });

    await service.requestCancellation(
      organizerId,
      booking.id,
      'Unable to attend',
    );

    const storedBooking =
      await prisma.booking.findUniqueOrThrow({
        where: {
          id: booking.id,
        },
      });

    expect(storedBooking.status)
      .toBe('CANCELLATION_PENDING');

    expect(storedBooking.cancellationReason)
      .toBe('Unable to attend');

    expect(storedBooking.cancelledAt)
      .toBeNull();

    const event =
      await prisma.calendarEvent.findFirstOrThrow({
        where: {
          bookingId: booking.id,
        },
      });

    expect(event.status)
      .toBe('CONFIRMED');

    expect(event.isBusy)
      .toBe(true);

    const history =
      await prisma.bookingHistory.findMany({
        where: {
          bookingId: booking.id,
          action: 'CANCELLATION_REQUESTED',
        },
      });

    expect(history).toHaveLength(1);

    expect(history[0].newStatus)
      .toBe('CANCELLATION_PENDING');
  });

  // IT042
  it('IT042 - should preserve the original appointment during rescheduling', async () => {
    const originalStart =
      new Date('2099-08-04T10:00:00Z');

    const originalEnd =
      new Date('2099-08-04T11:00:00Z');

    const proposedStart =
      new Date('2099-08-04T14:00:00Z');

    const proposedEnd =
      new Date('2099-08-04T15:00:00Z');

    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration rescheduling request',
        type: 'PERSONAL',
        startTime: originalStart,
        endTime: originalEnd,
      },
    );

    await service.confirmBooking(
      organizerId,
      booking.id,
    );

    await service.requestRescheduling(
      organizerId,
      booking.id,
      proposedStart,
      proposedEnd,
    );

    const storedBooking =
      await prisma.booking.findUniqueOrThrow({
        where: {
          id: booking.id,
        },
      });

    expect(storedBooking.status)
      .toBe('RESCHEDULING');

    expect(storedBooking.startTime)
      .toEqual(originalStart);

    expect(storedBooking.endTime)
      .toEqual(originalEnd);

    expect(storedBooking.proposedStartTime)
      .toEqual(proposedStart);

    expect(storedBooking.proposedEndTime)
      .toEqual(proposedEnd);

    const event =
      await prisma.calendarEvent.findFirstOrThrow({
        where: {
          bookingId: booking.id,
        },
      });

    expect(event.startTime)
      .toEqual(originalStart);

    expect(event.endTime)
      .toEqual(originalEnd);

    expect(event.status)
      .toBe('CONFIRMED');

    expect(event.isBusy)
      .toBe(true);
  });

  // IT043
  it('IT043 - should confirm rescheduling and synchronize the existing calendar event', async () => {
    const originalStart =
      new Date('2099-08-05T10:00:00Z');

    const originalEnd =
      new Date('2099-08-05T11:00:00Z');

    const proposedStart =
      new Date('2099-08-05T14:00:00Z');

    const proposedEnd =
      new Date('2099-08-05T15:00:00Z');

    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration rescheduling confirmation',
        type: 'PERSONAL',
        startTime: originalStart,
        endTime: originalEnd,
      },
    );

    await service.confirmBooking(
      organizerId,
      booking.id,
    );

    const originalEvent =
      await prisma.calendarEvent.findFirstOrThrow({
        where: {
          bookingId: booking.id,
        },
      });

    await service.requestRescheduling(
      organizerId,
      booking.id,
      proposedStart,
      proposedEnd,
    );

    await service.confirmRescheduling(
      organizerId,
      booking.id,
    );

    const storedBooking =
      await prisma.booking.findUniqueOrThrow({
        where: {
          id: booking.id,
        },
      });

    expect(storedBooking.status)
      .toBe('CONFIRMED');

    expect(storedBooking.startTime)
      .toEqual(proposedStart);

    expect(storedBooking.endTime)
      .toEqual(proposedEnd);

    expect(storedBooking.proposedStartTime)
      .toBeNull();

    expect(storedBooking.proposedEndTime)
      .toBeNull();

    const events =
      await prisma.calendarEvent.findMany({
        where: {
          bookingId: booking.id,
        },
      });

    expect(events).toHaveLength(1);

    expect(events[0].id)
      .toBe(originalEvent.id);

    expect(events[0].startTime)
      .toEqual(proposedStart);

    expect(events[0].endTime)
      .toEqual(proposedEnd);

    expect(events[0].status)
      .toBe('CONFIRMED');

    expect(events[0].isBusy)
      .toBe(true);

    const history =
      await prisma.bookingHistory.findMany({
        where: {
          bookingId: booking.id,
          action: 'RESCHEDULED',
        },
      });

    expect(history).toHaveLength(1);

    expect(history[0].metadata).toEqual({
      previousStartTime:
        originalStart.toISOString(),
      previousEndTime:
        originalEnd.toISOString(),
      newStartTime:
        proposedStart.toISOString(),
      newEndTime:
        proposedEnd.toISOString(),
      calendarEventsUpdated: 1,
    });
  });

  // IT044
  it('IT044 - should reject conflicting rescheduling and preserve the original reservation', async () => {
    const originalStart =
      new Date('2099-08-06T10:00:00Z');

    const originalEnd =
      new Date('2099-08-06T11:00:00Z');

    const proposedStart =
      new Date('2099-08-06T14:00:00Z');

    const proposedEnd =
      new Date('2099-08-06T15:00:00Z');

    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration appointment to reschedule',
        type: 'PERSONAL',
        startTime: originalStart,
        endTime: originalEnd,
      },
    );

    await service.confirmBooking(
      organizerId,
      booking.id,
    );

    const conflictingBooking =
      await service.createBooking(
        organizerId,
        {
          title: 'Integration conflicting appointment',
          type: 'PERSONAL',
          startTime: proposedStart,
          endTime: proposedEnd,
        },
      );

    await service.confirmBooking(
      organizerId,
      conflictingBooking.id,
    );

    await service.requestRescheduling(
      organizerId,
      booking.id,
      proposedStart,
      proposedEnd,
    );

    await expect(
      service.confirmRescheduling(
        organizerId,
        booking.id,
      ),
    ).rejects.toThrow(ConflictException);

    const storedBooking =
      await prisma.booking.findUniqueOrThrow({
        where: {
          id: booking.id,
        },
      });

    expect(storedBooking.status)
      .toBe('RESCHEDULING');

    expect(storedBooking.startTime)
      .toEqual(originalStart);

    expect(storedBooking.endTime)
      .toEqual(originalEnd);

    expect(storedBooking.proposedStartTime)
      .toEqual(proposedStart);

    expect(storedBooking.proposedEndTime)
      .toEqual(proposedEnd);

    const event =
      await prisma.calendarEvent.findFirstOrThrow({
        where: {
          bookingId: booking.id,
        },
      });

    expect(event.startTime)
      .toEqual(originalStart);

    expect(event.endTime)
      .toEqual(originalEnd);

    expect(event.isBusy)
      .toBe(true);

    expect(event.status)
      .toBe('CONFIRMED');

    const historyCount =
      await prisma.bookingHistory.count({
        where: {
          bookingId: booking.id,
          action: 'RESCHEDULED',
        },
      });

    expect(historyCount).toBe(0);
  });
});



describe('Booking history, constraints and rollback', () => {
  // IT045
  it('IT045 - should retrieve the complete booking history', async () => {
    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration booking history',
        type: 'GROUP',
        startTime:
          new Date('2099-09-01T17:00:00Z'),
        endTime:
          new Date('2099-09-01T19:00:00Z'),
      },
    );

    await service.inviteParticipant(
      organizerId,
      booking.id,
      participantId,
    );

    await service.respondToInvitation(
      participantId,
      booking.id,
      true,
    );

    await service.confirmBooking(
      organizerId,
      booking.id,
    );

    await service.cancelBooking(
      organizerId,
      booking.id,
      'Integration history cancellation',
    );

    const history =
      await service.findBookingHistory(
        organizerId,
        booking.id,
      );

    expect(history).toHaveLength(5);

    expect(history.map((item) => item.action))
      .toEqual(
        expect.arrayContaining([
          'CREATED',
          'INVITATION_SENT',
          'PARTICIPANT_ACCEPTED',
          'CONFIRMED',
          'CANCELLED',
        ]),
      );

    const acceptance = history.find(
      (item) =>
        item.action === 'PARTICIPANT_ACCEPTED',
    );

    expect(acceptance?.actorId)
      .toBe(participantId);

    expect(acceptance?.actor?.id)
      .toBe(participantId);

    const cancellation = history.find(
      (item) => item.action === 'CANCELLED',
    );

    expect(cancellation?.previousStatus)
      .toBe('CONFIRMED');

    expect(cancellation?.newStatus)
      .toBe('CANCELLED');

    for (let i = 1; i < history.length; i++) {
      expect(history[i].createdAt.getTime())
        .toBeGreaterThanOrEqual(
          history[i - 1].createdAt.getTime(),
        );
    }
  });

  // IT046
  it('IT046 - should prevent unauthorized access to booking history', async () => {
    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration history authorization',
        type: 'GROUP',
      },
    );

    await service.inviteParticipant(
      organizerId,
      booking.id,
      participantId,
    );

    await expect(
      service.findBookingHistory(
        participantId,
        booking.id,
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.findBookingHistory(
        unrelatedUserId,
        booking.id,
      ),
    ).rejects.toThrow(ForbiddenException);

    const history =
      await service.findBookingHistory(
        organizerId,
        booking.id,
      );

    expect(history).toHaveLength(2);
  });

  // IT047
  it('IT047 - should enforce the unique participant database constraint', async () => {
    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration participant constraint',
        type: 'GROUP',
      },
    );

    await service.inviteParticipant(
      organizerId,
      booking.id,
      participantId,
    );

    // Bypass the service validation to test
    // the actual PostgreSQL unique constraint.
    await expect(
      prisma.bookingParticipant.create({
        data: {
          bookingId: booking.id,
          userId: participantId,
          status: 'INVITED',
          isRequired: true,
        },
      }),
    ).rejects.toMatchObject({
      code: 'P2002',
    });

    const participantCount =
      await prisma.bookingParticipant.count({
        where: {
          bookingId: booking.id,
          userId: participantId,
        },
      });

    expect(participantCount).toBe(1);
  });

  // IT048
  it('IT048 - should enforce the unique calendar reservation constraint', async () => {
    const appointmentStart =
      new Date('2099-09-02T10:00:00Z');

    const appointmentEnd =
      new Date('2099-09-02T11:00:00Z');

    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration calendar constraint',
        type: 'PERSONAL',
        startTime: appointmentStart,
        endTime: appointmentEnd,
      },
    );

    await service.confirmBooking(
      organizerId,
      booking.id,
    );

    await expect(
      prisma.calendarEvent.create({
        data: {
          bookingId: booking.id,
          userId: organizerId,
          title: 'Duplicate reservation',
          startTime: appointmentStart,
          endTime: appointmentEnd,
          status: 'CONFIRMED',
          source: 'MANUAL',
          isBusy: true,
        },
      }),
    ).rejects.toMatchObject({
      code: 'P2002',
    });

    const eventCount =
      await prisma.calendarEvent.count({
        where: {
          bookingId: booking.id,
          userId: organizerId,
        },
      });

    expect(eventCount).toBe(1);
  });

  // IT049
  it('IT049 - should enforce booking foreign key integrity', async () => {
    const nonexistentUserId = randomUUID();

    await expect(
      prisma.booking.create({
        data: {
          organizerId: nonexistentUserId,
          title: 'Invalid organizer booking',
          type: 'PERSONAL',
          status: 'DRAFT',
        },
      }),
    ).rejects.toMatchObject({
      code: 'P2003',
    });

    const bookingCount =
      await prisma.booking.count({
        where: {
          organizerId: nonexistentUserId,
        },
      });

    expect(bookingCount).toBe(0);
  });

  // IT050
  it('IT050 - should roll back booking confirmation when calendar creation fails', async () => {
    const appointmentStart =
      new Date('2099-09-03T10:00:00Z');

    const appointmentEnd =
      new Date('2099-09-03T11:00:00Z');

    const booking = await service.createBooking(
      organizerId,
      {
        title: 'Integration transaction rollback',
        type: 'PERSONAL',
        startTime: appointmentStart,
        endTime: appointmentEnd,
      },
    );

    // Create a cancelled calendar event that
    // does not block availability, but will
    // cause a unique constraint violation
    // during booking confirmation.
    const existingEvent =
      await prisma.calendarEvent.create({
        data: {
          bookingId: booking.id,
          userId: organizerId,
          title: 'Rollback test fixture',
          startTime: appointmentStart,
          endTime: appointmentEnd,
          status: 'CANCELLED',
          source: 'MANUAL',
          isBusy: false,
        },
      });

    const historyCountBefore =
      await prisma.bookingHistory.count({
        where: {
          bookingId: booking.id,
        },
      });

    // The service updates the booking first,
    // then attempts calendar event creation.
    // Calendar creation must fail.
    await expect(
      service.confirmBooking(
        organizerId,
        booking.id,
      ),
    ).rejects.toMatchObject({
      code: 'P2002',
    });

    // Verify that the earlier booking update
    // was rolled back by PostgreSQL.
    const storedBooking =
      await prisma.booking.findUniqueOrThrow({
        where: {
          id: booking.id,
        },
      });

    expect(storedBooking.status)
      .toBe('DRAFT');

    expect(storedBooking.confirmedAt)
      .toBeNull();

    // Verify that the original calendar
    // event remains unchanged.
    const storedEvent =
      await prisma.calendarEvent.findUniqueOrThrow({
        where: {
          id: existingEvent.id,
        },
      });

    expect(storedEvent.status)
      .toBe('CANCELLED');

    expect(storedEvent.isBusy)
      .toBe(false);

    const eventCount =
      await prisma.calendarEvent.count({
        where: {
          bookingId: booking.id,
        },
      });

    expect(eventCount).toBe(1);

    // Verify that no confirmation history
    // was committed.
    const historyCountAfter =
      await prisma.bookingHistory.count({
        where: {
          bookingId: booking.id,
        },
      });

    expect(historyCountAfter)
      .toBe(historyCountBefore);

    const confirmationHistoryCount =
      await prisma.bookingHistory.count({
        where: {
          bookingId: booking.id,
          action: 'CONFIRMED',
        },
      });

    expect(confirmationHistoryCount)
      .toBe(0);
  });
});

});