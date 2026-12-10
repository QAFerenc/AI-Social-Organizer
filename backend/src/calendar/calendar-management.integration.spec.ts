import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from 'vitest';

import {
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import { AvailabilityService } from './availability.service.js';
import { CalendarManagementService } from './calendar-management.service.js';
import { BookingsService } from '../bookings/bookings.service.js';

describe('Calendar management PostgreSQL integration', () => {
  let prisma: PrismaService;
  let calendar: CalendarManagementService;
  let bookings: BookingsService;

  let userA: string;
  let userB: string;

  const testUserIds: string[] = [];

  const startTime =
    new Date('2099-06-15T10:00:00Z');

  const endTime =
    new Date('2099-06-15T11:00:00Z');

  const eventInput = {
    title: 'Integration test appointment',
    startTime,
    endTime,
  };

  const recurringInput = {
    title: 'Integration test working hours',
    dayOfWeek: 'MONDAY' as const,
    startMinute: 540,
    endMinute: 720,
    timezone: 'UTC',
  };

  beforeAll(async () => {
    prisma = new PrismaService();

    await prisma.$connect();

    calendar = new CalendarManagementService(
      prisma,
      new AvailabilityService(),
    );

    bookings = new BookingsService(prisma);
  });

  beforeEach(async () => {
    const first = await prisma.user.create({
      data: {
        email: `calendar-a-${randomUUID()}@example.com`,
        passwordHash: 'integration-test-only',
        firstName: 'Calendar',
        lastName: 'User A',
        timezone: 'UTC',
        emailVerified: true,
        isActive: true,
      },
    });

    userA = first.id;
    testUserIds.push(userA);

    const second = await prisma.user.create({
      data: {
        email: `calendar-b-${randomUUID()}@example.com`,
        passwordHash: 'integration-test-only',
        firstName: 'Calendar',
        lastName: 'User B',
        timezone: 'UTC',
        emailVerified: true,
        isActive: true,
      },
    });

    userB = second.id;
    testUserIds.push(userB);
  });

  async function cleanup(): Promise<void> {
    if (testUserIds.length === 0) {
      return;
    }

    const ids = [...testUserIds];

    await prisma.$transaction(async (tx) => {
      const ownedBookings = await tx.booking.findMany({
        where: {
          organizerId: { in: ids },
        },
        select: { id: true },
      });

      const bookingIds = ownedBookings.map(
        booking => booking.id,
      );

      await tx.calendarEvent.deleteMany({
        where: {
          OR: [
            { userId: { in: ids } },
            { bookingId: { in: bookingIds } },
          ],
        },
      });

      await tx.bookingHistory.deleteMany({
        where: {
          bookingId: { in: bookingIds },
        },
      });

      await tx.bookingParticipant.deleteMany({
        where: {
          bookingId: { in: bookingIds },
        },
      });

      await tx.booking.deleteMany({
        where: {
          id: { in: bookingIds },
        },
      });

      await tx.busyPeriod.deleteMany({
        where: {
          userId: { in: ids },
        },
      });

      await tx.user.deleteMany({
        where: {
          id: { in: ids },
        },
      });
    }, {
      maxWait: 10000,
      timeout: 30000,
    });

    testUserIds.length = 0;
  }

  afterEach(async () => {
    await cleanup();
  }, 60000);

  afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await prisma.$disconnect();
    }
  }, 60000);

  async function createPersonalBooking(
    ownerId: string,
    start = startTime,
    end = endTime,
  ) {
    return bookings.createBooking(ownerId, {
      title: 'Integration test booking',
      type: 'PERSONAL',
      startTime: start,
      endTime: end,
    });
  }

  it('IT-151: persists and retrieves a manual calendar event', async () => {
    const created = await calendar.createEvent(
      userA,
      eventInput,
    );

    const stored = await calendar.getEvent(
      userA,
      created.id,
    );

    expect(stored.userId).toBe(userA);
    expect(stored.title).toBe(eventInput.title);
    expect(stored.startTime).toEqual(startTime);
    expect(stored.endTime).toEqual(endTime);
    expect(stored.status).toBe('CONFIRMED');
    expect(stored.source).toBe('MANUAL');
    expect(stored.isBusy).toBe(true);
  });

  it('IT-152: prevents cross-user event access and modification', async () => {
    const event = await calendar.createEvent(
      userA,
      eventInput,
    );

    await expect(
      calendar.getEvent(userB, event.id),
    ).rejects.toThrow(NotFoundException);

    await expect(
      calendar.updateEvent(userB, event.id, {
        title: 'Unauthorized update',
      }),
    ).rejects.toThrow(NotFoundException);

    await expect(
      calendar.cancelEvent(userB, event.id),
    ).rejects.toThrow(NotFoundException);

    const stored = await calendar.getEvent(
      userA,
      event.id,
    );

    expect(stored.title).toBe(eventInput.title);
    expect(stored.status).toBe('CONFIRMED');
  });

  it('IT-153: isolates calendar event listings by user', async () => {
    const first = await calendar.createEvent(
      userA,
      eventInput,
    );

    const second = await calendar.createEvent(
      userB,
      eventInput,
    );

    const events = await calendar.listEvents(
      userA,
      startTime,
      endTime,
    );

    expect(events.map(event => event.id))
      .toEqual([first.id]);

    expect(events.map(event => event.id))
      .not.toContain(second.id);
  });

  it('IT-154: rejects overlapping manual events without persisting duplicates', async () => {
    await calendar.createEvent(userA, eventInput);

    await expect(
      calendar.createEvent(userA, {
        ...eventInput,
        title: 'Overlapping appointment',
      }),
    ).rejects.toThrow(ConflictException);

    const count = await prisma.calendarEvent.count({
      where: { userId: userA },
    });

    expect(count).toBe(1);
  });

  it('IT-155: permits adjacent calendar events', async () => {
    await calendar.createEvent(userA, eventInput);

    const adjacent = await calendar.createEvent(
      userA,
      {
        title: 'Adjacent appointment',
        startTime: endTime,
        endTime: new Date(
          '2099-06-15T12:00:00Z',
        ),
      },
    );

    expect(adjacent.status).toBe('CONFIRMED');

    const count = await prisma.calendarEvent.count({
      where: { userId: userA },
    });

    expect(count).toBe(2);
  });

  it('IT-156: releases availability when a manual event is cancelled', async () => {
    const event = await calendar.createEvent(
      userA,
      eventInput,
    );

    await calendar.cancelEvent(userA, event.id);

    const stored = await calendar.getEvent(
      userA,
      event.id,
    );

    expect(stored.status).toBe('CANCELLED');
    expect(stored.isBusy).toBe(false);

    const availability = await calendar.getAvailability(
      userA,
      startTime,
      endTime,
    );

    expect(availability.busyIntervals).toEqual([]);

    expect(availability.freeIntervals).toEqual([
      { startTime, endTime },
    ]);
  });

  it('IT-157: persists recurring commitments and blocks overlapping events', async () => {
    const period = await calendar.createBusyPeriod(
      userA,
      recurringInput,
    );

    const periods = await calendar.listBusyPeriods(
      userA,
    );

    expect(periods.map(item => item.id))
      .toContain(period.id);

    await expect(
      calendar.createEvent(userA, eventInput),
    ).rejects.toThrow(ConflictException);

    expect(
      await prisma.calendarEvent.count({
        where: { userId: userA },
      }),
    ).toBe(0);
  });

  it('IT-158: prevents cross-user recurring commitment changes', async () => {
    const period = await calendar.createBusyPeriod(
      userA,
      recurringInput,
    );

    await expect(
      calendar.updateBusyPeriod(userB, period.id, {
        title: 'Unauthorized change',
      }),
    ).rejects.toThrow(NotFoundException);

    await expect(
      calendar.deactivateBusyPeriod(userB, period.id),
    ).rejects.toThrow(NotFoundException);

    const periods = await calendar.listBusyPeriods(
      userB,
    );

    expect(periods).toEqual([]);

    const stored = await prisma.busyPeriod.findUniqueOrThrow({
      where: { id: period.id },
    });

    expect(stored.isActive).toBe(true);
    expect(stored.title).toBe(recurringInput.title);
  });

  it('IT-159: releases recurring availability after deactivation', async () => {
    const period = await calendar.createBusyPeriod(
      userA,
      recurringInput,
    );

    const before = await calendar.checkConflict(
      userA,
      startTime,
      endTime,
    );

    expect(before.hasConflict).toBe(true);

    await calendar.deactivateBusyPeriod(
      userA,
      period.id,
    );

    const after = await calendar.checkConflict(
      userA,
      startTime,
      endTime,
    );

    expect(after.hasConflict).toBe(false);

    const event = await calendar.createEvent(
      userA,
      eventInput,
    );

    expect(event.status).toBe('CONFIRMED');
  });

  it('IT-160: calculates free time from persisted events and recurring commitments', async () => {
    await calendar.createBusyPeriod(
      userA,
      recurringInput,
    );

    await calendar.createEvent(userA, {
      title: 'Afternoon appointment',
      startTime: new Date(
        '2099-06-15T13:00:00Z',
      ),
      endTime: new Date(
        '2099-06-15T14:00:00Z',
      ),
    });

    const result = await calendar.getAvailability(
      userA,
      new Date('2099-06-15T08:00:00Z'),
      new Date('2099-06-15T15:00:00Z'),
    );

    expect(result.busyIntervals).toHaveLength(2);

    expect(result.freeIntervals).toEqual([
      {
        startTime: new Date(
          '2099-06-15T08:00:00Z',
        ),
        endTime: new Date(
          '2099-06-15T09:00:00Z',
        ),
      },
      {
        startTime: new Date(
          '2099-06-15T12:00:00Z',
        ),
        endTime: new Date(
          '2099-06-15T13:00:00Z',
        ),
      },
      {
        startTime: new Date(
          '2099-06-15T14:00:00Z',
        ),
        endTime: new Date(
          '2099-06-15T15:00:00Z',
        ),
      },
    ]);
  });

  it('IT-161: rejects personal booking confirmation during recurring commitments', async () => {
    await calendar.createBusyPeriod(
      userA,
      recurringInput,
    );

    const booking = await createPersonalBooking(userA);

    await expect(
      bookings.confirmBooking(userA, booking.id),
    ).rejects.toThrow(ConflictException);

    const stored = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
    });

    expect(stored.status).toBe('DRAFT');

    expect(
      await prisma.calendarEvent.count({
        where: { bookingId: booking.id },
      }),
    ).toBe(0);

    expect(
      await prisma.bookingHistory.count({
        where: {
          bookingId: booking.id,
          action: 'CONFIRMED',
        },
      }),
    ).toBe(0);
  });

  it('IT-162: checks accepted group participants recurring commitments', async () => {
    await calendar.createBusyPeriod(
      userB,
      recurringInput,
    );

    const booking = await bookings.createBooking(
      userA,
      {
        title: 'Group appointment',
        type: 'GROUP',
        startTime,
        endTime,
      },
    );

    await bookings.inviteParticipant(
      userA,
      booking.id,
      userB,
    );

    await bookings.respondToInvitation(
      userB,
      booking.id,
      true,
    );

    await expect(
      bookings.confirmBooking(userA, booking.id),
    ).rejects.toThrow(ConflictException);

    const stored = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
    });

    expect(stored.status).toBe('PENDING');

    expect(
      await prisma.calendarEvent.count({
        where: { bookingId: booking.id },
      }),
    ).toBe(0);
  });

  it('IT-163: protects confirmed booking calendar events from direct modification', async () => {
    const booking = await createPersonalBooking(userA);

    await bookings.confirmBooking(userA, booking.id);

    const event = await prisma.calendarEvent.findFirstOrThrow({
      where: {
        bookingId: booking.id,
        userId: userA,
      },
    });

    await expect(
      calendar.updateEvent(userA, event.id, {
        title: 'Direct modification',
      }),
    ).rejects.toThrow(ConflictException);

    await expect(
      calendar.cancelEvent(userA, event.id),
    ).rejects.toThrow(ConflictException);

    const stored = await calendar.getEvent(
      userA,
      event.id,
    );

    expect(stored.status).toBe('CONFIRMED');
    expect(stored.isBusy).toBe(true);
  });

  it('IT-164: preserves original reservations when rescheduling conflicts', async () => {
    const originalStart =
      new Date('2099-06-15T15:00:00Z');

    const originalEnd =
      new Date('2099-06-15T16:00:00Z');

    const booking = await createPersonalBooking(
      userA,
      originalStart,
      originalEnd,
    );

    await bookings.confirmBooking(userA, booking.id);

    await calendar.createBusyPeriod(
      userA,
      recurringInput,
    );

    await bookings.requestRescheduling(
      userA,
      booking.id,
      startTime,
      endTime,
    );

    await expect(
      bookings.confirmRescheduling(
        userA,
        booking.id,
      ),
    ).rejects.toThrow(ConflictException);

    const stored = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
    });

    expect(stored.status).toBe('RESCHEDULING');
    expect(stored.startTime).toEqual(originalStart);
    expect(stored.endTime).toEqual(originalEnd);

    const event = await prisma.calendarEvent.findFirstOrThrow({
      where: {
        bookingId: booking.id,
        userId: userA,
      },
    });

    expect(event.startTime).toEqual(originalStart);
    expect(event.endTime).toEqual(originalEnd);
    expect(event.status).toBe('CONFIRMED');
    expect(event.isBusy).toBe(true);
  });

  it('IT-165: prevents simultaneous overlapping booking confirmations', async () => {
    const first = await createPersonalBooking(userA);
    const second = await createPersonalBooking(userA);

    const results = await Promise.allSettled([
      bookings.confirmBooking(userA, first.id),
      bookings.confirmBooking(userA, second.id),
    ]);

    const successful = results.filter(
      result => result.status === 'fulfilled',
    );

    const failed = results.filter(
      result => result.status === 'rejected',
    );

    expect(successful).toHaveLength(1);
    expect(failed).toHaveLength(1);

    const storedBookings = await prisma.booking.findMany({
      where: {
        id: { in: [first.id, second.id] },
      },
    });

    expect(
      storedBookings.filter(
        booking => booking.status === 'CONFIRMED',
      ),
    ).toHaveLength(1);

    expect(
      storedBookings.filter(
        booking => booking.status === 'DRAFT',
      ),
    ).toHaveLength(1);

    const events = await prisma.calendarEvent.findMany({
      where: {
        userId: userA,
        status: 'CONFIRMED',
        isBusy: true,
      },
    });

    expect(events).toHaveLength(1);

    const confirmedBooking = storedBookings.find(
      booking => booking.status === 'CONFIRMED',
    );

    expect(events[0].bookingId)
      .toBe(confirmedBooking?.id);
  }, 60000);
});
