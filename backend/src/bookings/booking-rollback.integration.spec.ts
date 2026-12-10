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

import { PrismaService } from '../prisma/prisma.service.js';
import { BookingsService } from './bookings.service.js';

import type { Prisma } from '../generated/prisma/client.js';

describe('Booking transaction rollback integration', () => {
  let prisma: PrismaService;
  let bookings: BookingsService;
  let userId: string;

  const testUserIds: string[] = [];

  const startTime =
    new Date('2099-06-15T10:00:00Z');

  const endTime =
    new Date('2099-06-15T11:00:00Z');

  const proposedStart =
    new Date('2099-06-16T14:00:00Z');

  const proposedEnd =
    new Date('2099-06-16T15:00:00Z');

  const injectedError =
    new Error('Injected transaction rollback failure');

  beforeAll(async () => {
    prisma = new PrismaService();

    await prisma.$connect();

    bookings = new BookingsService(prisma);
  });

  beforeEach(async () => {
    const user = await prisma.user.create({
      data: {
        email: `rollback-${randomUUID()}@example.com`,
        passwordHash: 'integration-test-only',
        firstName: 'Rollback',
        lastName: 'Test',
        timezone: 'UTC',
        emailVerified: true,
        isActive: true,
      },
    });

    userId = user.id;
    testUserIds.push(userId);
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

  async function createBooking() {
    return bookings.createBooking(userId, {
      title: 'Rollback test appointment',
      type: 'PERSONAL',
      startTime,
      endTime,
    });
  }

  function createFailingBookingService(
    afterWrites: (
      tx: Prisma.TransactionClient,
    ) => Promise<void>,
  ): BookingsService {
    const failingPrisma = new Proxy(prisma, {
      get(target, property, receiver) {
        if (property === '$transaction') {
          return async <T>(
            operation: (
              tx: Prisma.TransactionClient,
            ) => Promise<T>,
          ) => {
            return target.$transaction(async (tx) => {
              await operation(tx);

              await afterWrites(tx);

              throw injectedError;
            }, {
              isolationLevel: 'Serializable',
              maxWait: 5000,
              timeout: 15000,
            });
          };
        }

        return Reflect.get(
          target,
          property,
          receiver,
        );
      },
    });

    return new BookingsService(failingPrisma);
  }

  it('IT-166: rolls back booking confirmation after database writes', async () => {
    const booking = await createBooking();

    const historyBefore =
      await prisma.bookingHistory.count({
        where: { bookingId: booking.id },
      });

    let writesVerified = false;

    const failingBookings =
      createFailingBookingService(async (tx) => {
        const stored =
          await tx.booking.findUniqueOrThrow({
            where: { id: booking.id },
          });

        expect(stored.status).toBe('CONFIRMED');

        const eventCount =
          await tx.calendarEvent.count({
            where: { bookingId: booking.id },
          });

        expect(eventCount).toBe(1);

        const historyCount =
          await tx.bookingHistory.count({
            where: { bookingId: booking.id },
          });

        expect(historyCount).toBe(historyBefore + 1);

        writesVerified = true;
      });

    await expect(
      failingBookings.confirmBooking(
        userId,
        booking.id,
      ),
    ).rejects.toBe(injectedError);

    expect(writesVerified).toBe(true);

    const stored =
      await prisma.booking.findUniqueOrThrow({
        where: { id: booking.id },
      });

    expect(stored.status).toBe('DRAFT');
    expect(stored.confirmedAt).toBeNull();

    expect(
      await prisma.calendarEvent.count({
        where: { bookingId: booking.id },
      }),
    ).toBe(0);

    expect(
      await prisma.bookingHistory.count({
        where: { bookingId: booking.id },
      }),
    ).toBe(historyBefore);

    await bookings.confirmBooking(
      userId,
      booking.id,
    );

    const recovered =
      await prisma.booking.findUniqueOrThrow({
        where: { id: booking.id },
      });

    expect(recovered.status).toBe('CONFIRMED');
  });

  it('IT-167: rolls back rescheduling after database writes', async () => {
    const booking = await createBooking();

    await bookings.confirmBooking(
      userId,
      booking.id,
    );

    await bookings.requestRescheduling(
      userId,
      booking.id,
      proposedStart,
      proposedEnd,
    );

    const historyBefore =
      await prisma.bookingHistory.count({
        where: { bookingId: booking.id },
      });

    let writesVerified = false;

    const failingBookings =
      createFailingBookingService(async (tx) => {
        const stored =
          await tx.booking.findUniqueOrThrow({
            where: { id: booking.id },
          });

        expect(stored.status).toBe('CONFIRMED');
        expect(stored.startTime).toEqual(proposedStart);
        expect(stored.endTime).toEqual(proposedEnd);

        const event =
          await tx.calendarEvent.findFirstOrThrow({
            where: {
              bookingId: booking.id,
              userId,
            },
          });

        expect(event.startTime).toEqual(proposedStart);
        expect(event.endTime).toEqual(proposedEnd);

        const historyCount =
          await tx.bookingHistory.count({
            where: { bookingId: booking.id },
          });

        expect(historyCount).toBe(historyBefore + 1);

        writesVerified = true;
      });

    await expect(
      failingBookings.confirmRescheduling(
        userId,
        booking.id,
      ),
    ).rejects.toBe(injectedError);

    expect(writesVerified).toBe(true);

    const stored =
      await prisma.booking.findUniqueOrThrow({
        where: { id: booking.id },
      });

    expect(stored.status).toBe('RESCHEDULING');
    expect(stored.startTime).toEqual(startTime);
    expect(stored.endTime).toEqual(endTime);

    expect(stored.proposedStartTime)
      .toEqual(proposedStart);

    expect(stored.proposedEndTime)
      .toEqual(proposedEnd);

    const event =
      await prisma.calendarEvent.findFirstOrThrow({
        where: {
          bookingId: booking.id,
          userId,
        },
      });

    expect(event.startTime).toEqual(startTime);
    expect(event.endTime).toEqual(endTime);
    expect(event.status).toBe('CONFIRMED');
    expect(event.isBusy).toBe(true);

    expect(
      await prisma.bookingHistory.count({
        where: { bookingId: booking.id },
      }),
    ).toBe(historyBefore);

    await bookings.confirmRescheduling(
      userId,
      booking.id,
    );

    const recovered =
      await prisma.booking.findUniqueOrThrow({
        where: { id: booking.id },
      });

    expect(recovered.status).toBe('CONFIRMED');
    expect(recovered.startTime).toEqual(proposedStart);
    expect(recovered.endTime).toEqual(proposedEnd);
  });
});
