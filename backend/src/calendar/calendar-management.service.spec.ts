import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

import {
  CalendarManagementService,
} from './calendar-management.service.js';

import {
  AvailabilityService,
} from './availability.service.js';

import type {
  PrismaService,
} from '../prisma/prisma.service.js';

describe('CalendarManagementService', () => {
  const userId =
    '11111111-1111-4111-8111-111111111111';

  const eventId =
    '22222222-2222-4222-8222-222222222222';

  const periodId =
    '33333333-3333-4333-8333-333333333333';

  const startTime =
    new Date('2026-12-07T08:00:00Z');

  const endTime =
    new Date('2026-12-07T09:00:00Z');

  const eventInput = {
    title: 'Swimming',
    startTime,
    endTime,
  };

  const existingEvent = {
    ...eventInput,
    id: eventId,
    userId,
    bookingId: null,
    description: null,
    location: null,
    isBusy: true,
    source: 'MANUAL',
    status: 'CONFIRMED',
  };

  const periodInput = {
    title: 'Working hours',
    dayOfWeek: 'MONDAY' as const,
    startMinute: 540,
    endMinute: 1020,
    timezone: 'Europe/Budapest',
  };

  const existingPeriod = {
    ...periodInput,
    id: periodId,
    userId,
    isActive: true,
  };

  const tx = {
    calendarEvent: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },

    busyPeriod: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  };

  const prisma = {
    ...tx,
    $transaction: vi.fn(),
  };

  let service: CalendarManagementService;

  beforeEach(() => {
    vi.resetAllMocks();

    prisma.$transaction.mockImplementation(
      async (
        operation: (
          client: typeof tx,
        ) => Promise<unknown>,
      ) => operation(tx),
    );

    tx.calendarEvent.findMany
      .mockResolvedValue([]);

    tx.busyPeriod.findMany
      .mockResolvedValue([]);

    tx.calendarEvent.findFirst
      .mockResolvedValue(existingEvent);

    tx.busyPeriod.findFirst
      .mockResolvedValue(existingPeriod);

    tx.calendarEvent.create
      .mockResolvedValue(existingEvent);

    tx.calendarEvent.update
      .mockResolvedValue(existingEvent);

    tx.busyPeriod.create
      .mockResolvedValue(existingPeriod);

    tx.busyPeriod.update
      .mockResolvedValue(existingPeriod);

    service = new CalendarManagementService(
      prisma as unknown as PrismaService,
      new AvailabilityService(),
    );
  });

  it('UT-357: creates a validated manual event', async () => {
    await service.createEvent(
      userId,
      {
        ...eventInput,
        title: '  Swimming  ',
      },
    );

    expect(tx.calendarEvent.create)
      .toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId,
          title: 'Swimming',
          source: 'MANUAL',
          status: 'CONFIRMED',
          isBusy: true,
        }),
      });

    expect(prisma.$transaction)
      .toHaveBeenCalledWith(
        expect.any(Function),
        expect.objectContaining({
          isolationLevel: 'Serializable',
        }),
      );
  });

  it('UT-358: rejects invalid titles', async () => {
    for (const title of [
      '',
      '   ',
      'a'.repeat(201),
    ]) {
      await expect(
        service.createEvent(
          userId,
          { ...eventInput, title },
        ),
      ).rejects.toThrow(BadRequestException);
    }

    expect(tx.calendarEvent.create)
      .not.toHaveBeenCalled();
  });

  it('UT-359: rejects invalid event ranges', async () => {
    await expect(
      service.createEvent(userId, {
        ...eventInput,
        endTime: startTime,
      }),
    ).rejects.toThrow(BadRequestException);

    expect(tx.calendarEvent.create)
      .not.toHaveBeenCalled();
  });

  it('UT-360: rejects overlapping busy events', async () => {
    tx.calendarEvent.findMany
      .mockResolvedValue([existingEvent]);

    await expect(
      service.createEvent(userId, eventInput),
    ).rejects.toThrow(ConflictException);

    expect(tx.calendarEvent.create)
      .not.toHaveBeenCalled();
  });

  it('UT-361: rejects recurring commitment conflicts', async () => {
    tx.busyPeriod.findMany
      .mockResolvedValue([existingPeriod]);

    await expect(
      service.createEvent(userId, eventInput),
    ).rejects.toThrow(ConflictException);

    expect(tx.calendarEvent.create)
      .not.toHaveBeenCalled();
  });

  it('UT-362: allows nonbusy calendar entries', async () => {
    await service.createEvent(userId, {
      ...eventInput,
      isBusy: false,
    });

    expect(tx.calendarEvent.findMany)
      .not.toHaveBeenCalled();

    expect(tx.calendarEvent.create)
      .toHaveBeenCalledWith({
        data: expect.objectContaining({
          isBusy: false,
        }),
      });
  });

  it('UT-363: retrieves events using ownership and date filters', async () => {
    await service.listEvents(
      userId,
      startTime,
      endTime,
    );

    expect(tx.calendarEvent.findMany)
      .toHaveBeenCalledWith({
        where: {
          userId,
          status: { not: 'CANCELLED' },
          startTime: { lt: endTime },
          endTime: { gt: startTime },
        },
        orderBy: [
          { startTime: 'asc' },
          { id: 'asc' },
        ],
      });
  });

  it('UT-364: retrieves an owned event', async () => {
    expect(
      await service.getEvent(userId, eventId),
    ).toEqual(existingEvent);

    expect(tx.calendarEvent.findFirst)
      .toHaveBeenCalledWith({
        where: {
          id: eventId,
          userId,
        },
      });
  });

  it('UT-365: hides nonexistent or foreign events', async () => {
    tx.calendarEvent.findFirst
      .mockResolvedValue(null);

    await expect(
      service.getEvent(userId, eventId),
    ).rejects.toThrow(NotFoundException);
  });

  it('UT-366: updates event metadata', async () => {
    await service.updateEvent(
      userId,
      eventId,
      {
        title: 'Updated swimming',
        location: 'Swimming pool',
      },
    );

    expect(tx.calendarEvent.update)
      .toHaveBeenCalledWith({
        where: {
          id: eventId,
          userId,
          bookingId: null,
        },
        data: expect.objectContaining({
          title: 'Updated swimming',
          location: 'Swimming pool',
        }),
      });

    expect(tx.calendarEvent.findMany)
      .not.toHaveBeenCalled();
  });

  it('UT-367: excludes the current event from rescheduling checks', async () => {
    const newStart =
      new Date('2026-12-07T10:00:00Z');

    const newEnd =
      new Date('2026-12-07T11:00:00Z');

    await service.updateEvent(
      userId,
      eventId,
      {
        startTime: newStart,
        endTime: newEnd,
      },
    );

    expect(tx.calendarEvent.findMany)
      .toHaveBeenCalledWith({
        where: expect.objectContaining({
          userId,
          id: { not: eventId },
          startTime: { lt: newEnd },
          endTime: { gt: newStart },
        }),
      });
  });

  it('UT-368: rejects conflicting event rescheduling', async () => {
    const newStart =
      new Date('2026-12-07T10:00:00Z');

    const newEnd =
      new Date('2026-12-07T11:00:00Z');

    tx.calendarEvent.findMany
      .mockResolvedValue([
        {
          ...existingEvent,
          startTime: newStart,
          endTime: newEnd,
        },
      ]);

    await expect(
      service.updateEvent(
        userId,
        eventId,
        {
          startTime: newStart,
          endTime: newEnd,
        },
      ),
    ).rejects.toThrow(ConflictException);

    expect(tx.calendarEvent.update)
      .not.toHaveBeenCalled();
  });

  it('UT-369: protects booking-related event updates', async () => {
    tx.calendarEvent.findFirst
      .mockResolvedValue({
        ...existingEvent,
        bookingId: 'booking-id',
      });

    await expect(
      service.updateEvent(
        userId,
        eventId,
        { title: 'Changed' },
      ),
    ).rejects.toThrow(ConflictException);

    expect(tx.calendarEvent.update)
      .not.toHaveBeenCalled();
  });

  it('UT-370: rejects modification of cancelled events', async () => {
    tx.calendarEvent.findFirst
      .mockResolvedValue({
        ...existingEvent,
        status: 'CANCELLED',
      });

    await expect(
      service.updateEvent(
        userId,
        eventId,
        { title: 'Changed' },
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('UT-371: cancels an owned event', async () => {
    await service.cancelEvent(
      userId,
      eventId,
    );

    expect(tx.calendarEvent.update)
      .toHaveBeenCalledWith({
        where: {
          id: eventId,
          userId,
          bookingId: null,
        },
        data: {
          status: 'CANCELLED',
          isBusy: false,
        },
      });
  });

  it('UT-372: protects booking-related event cancellation', async () => {
    tx.calendarEvent.findFirst
      .mockResolvedValue({
        ...existingEvent,
        bookingId: 'booking-id',
      });

    await expect(
      service.cancelEvent(userId, eventId),
    ).rejects.toThrow(ConflictException);

    expect(tx.calendarEvent.update)
      .not.toHaveBeenCalled();
  });

  it('UT-373: makes repeated cancellation idempotent', async () => {
    const cancelled = {
      ...existingEvent,
      status: 'CANCELLED',
      isBusy: false,
    };

    tx.calendarEvent.findFirst
      .mockResolvedValue(cancelled);

    expect(
      await service.cancelEvent(userId, eventId),
    ).toEqual(cancelled);

    expect(tx.calendarEvent.update)
      .not.toHaveBeenCalled();
  });

  it('UT-374: creates a validated recurring commitment', async () => {
    await service.createBusyPeriod(
      userId,
      periodInput,
    );

    expect(tx.busyPeriod.create)
      .toHaveBeenCalledWith({
        data: {
          userId,
          ...periodInput,
          isActive: true,
        },
      });
  });

  it('UT-375: rejects invalid recurring commitments', async () => {
    await expect(
      service.createBusyPeriod(userId, {
        ...periodInput,
        timezone: 'Invalid/Timezone',
      }),
    ).rejects.toThrow(BadRequestException);

    expect(tx.busyPeriod.create)
      .not.toHaveBeenCalled();
  });

  it('UT-376: retrieves only owned active commitments', async () => {
    await service.listBusyPeriods(userId);

    expect(tx.busyPeriod.findMany)
      .toHaveBeenCalledWith({
        where: {
          userId,
          isActive: true,
        },
        orderBy: [
          { dayOfWeek: 'asc' },
          { startMinute: 'asc' },
          { id: 'asc' },
        ],
      });
  });

  it('UT-377: modifies a recurring commitment', async () => {
    await service.updateBusyPeriod(
      userId,
      periodId,
      {
        startMinute: 480,
        endMinute: 960,
      },
    );

    expect(tx.busyPeriod.update)
      .toHaveBeenCalledWith({
        where: {
          id: periodId,
          userId,
        },
        data: expect.objectContaining({
          startMinute: 480,
          endMinute: 960,
          timezone: 'Europe/Budapest',
        }),
      });
  });

  it('UT-378: prevents modification of foreign commitments', async () => {
    tx.busyPeriod.findFirst
      .mockResolvedValue(null);

    await expect(
      service.updateBusyPeriod(
        userId,
        periodId,
        { title: 'Changed' },
      ),
    ).rejects.toThrow(NotFoundException);

    expect(tx.busyPeriod.update)
      .not.toHaveBeenCalled();
  });

  it('UT-379: deactivates an owned commitment', async () => {
    await service.deactivateBusyPeriod(
      userId,
      periodId,
    );

    expect(tx.busyPeriod.update)
      .toHaveBeenCalledWith({
        where: {
          id: periodId,
          userId,
        },
        data: {
          isActive: false,
        },
      });
  });

  it('UT-380: calculates database-backed availability and conflicts', async () => {
    tx.busyPeriod.findMany
      .mockResolvedValue([existingPeriod]);

    const result =
      await service.getAvailability(
        userId,
        startTime,
        endTime,
      );

    expect(result.freeIntervals)
      .toEqual([]);

    expect(result.busyIntervals)
      .toEqual([{ startTime, endTime }]);

    expect(
      await service.checkConflict(
        userId,
        startTime,
        endTime,
      ),
    ).toEqual({
      hasConflict: true,
    });

    expect(prisma.$transaction)
      .toHaveBeenCalledWith(
        expect.any(Function),
        expect.objectContaining({
          isolationLevel: 'RepeatableRead',
        }),
      );
  });

  it('UT-381: retries serialization conflicts with a bounded limit', async () => {
    prisma.$transaction
      .mockRejectedValueOnce({
        code: 'P2034',
      });

    await service.createEvent(
      userId,
      eventInput,
    );

    expect(prisma.$transaction)
      .toHaveBeenCalledTimes(2);

    prisma.$transaction.mockClear();

    prisma.$transaction
      .mockRejectedValue({
        code: 'P2034',
      });

    await expect(
      service.createEvent(userId, eventInput),
    ).rejects.toThrow(ConflictException);

    expect(prisma.$transaction)
      .toHaveBeenCalledTimes(3);
  });
});
