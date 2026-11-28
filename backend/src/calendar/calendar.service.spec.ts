import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CalendarService } from './calendar.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('CalendarService', () => {
  let service: CalendarService;

  const mockPrismaService = {
    calendarEvent: {
      create: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    busyPeriod: {
      create: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
  };

  const userId = '11111111-1111-4111-8111-111111111111';
  const eventId = '22222222-2222-4222-8222-222222222222';
  const busyPeriodId = '33333333-3333-4333-8333-333333333333';

  const eventData = {
    userId,
    title: 'Swimming',
    startTime: new Date('2026-12-01T18:00:00Z'),
    endTime: new Date('2026-12-01T19:00:00Z'),
  };

  const mockEvent = {
    id: eventId,
    ...eventData,
    status: 'CONFIRMED',
    source: 'MANUAL',
    isBusy: true,
  };

  const busyPeriodData = {
    userId,
    title: 'Working hours',
    dayOfWeek: 'MONDAY' as const,
    startMinute: 540,
    endMinute: 1020,
    timezone: 'Europe/Budapest',
  };

  const mockBusyPeriod = {
    id: busyPeriodId,
    ...busyPeriodData,
    isActive: true,
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          CalendarService,
          {
            provide: PrismaService,
            useValue: mockPrismaService,
          },
        ],
      }).compile();

    service = module.get<CalendarService>(CalendarService);
  });

  it('UT-013: should create a calendar event', async () => {
    mockPrismaService.calendarEvent.create
      .mockResolvedValue(mockEvent);

    const result = await service.createEvent(eventData);

    expect(result).toEqual(mockEvent);

    expect(mockPrismaService.calendarEvent.create)
      .toHaveBeenCalledWith({
        data: eventData,
      });
  });

  it('UT-014: should retrieve user events', async () => {
    mockPrismaService.calendarEvent.findMany
      .mockResolvedValue([mockEvent]);

    const result = await service.findEvents(userId);

    expect(result).toEqual([mockEvent]);

    expect(mockPrismaService.calendarEvent.findMany)
      .toHaveBeenCalledWith({
        where: { userId },
        orderBy: { startTime: 'asc' },
      });
  });

  it('UT-015: should retrieve a specific event', async () => {
    mockPrismaService.calendarEvent.findFirst
      .mockResolvedValue(mockEvent);

    const result = await service.findEvent(userId, eventId);

    expect(result).toEqual(mockEvent);

    expect(mockPrismaService.calendarEvent.findFirst)
      .toHaveBeenCalledWith({
        where: {
          id: eventId,
          userId,
        },
      });
  });

  it('UT-016: should cancel an event', async () => {
    mockPrismaService.calendarEvent.update
      .mockResolvedValue({
        ...mockEvent,
        status: 'CANCELLED',
      });

    const result = await service.cancelEvent(userId, eventId);

    expect(result.status).toBe('CANCELLED');

    expect(mockPrismaService.calendarEvent.update)
      .toHaveBeenCalledWith({
        where: {
          id: eventId,
          userId,
        },
        data: {
          status: 'CANCELLED',
        },
      });
  });

  it('UT-017: should create a busy period', async () => {
    mockPrismaService.busyPeriod.create
      .mockResolvedValue(mockBusyPeriod);

    const result = await service.createBusyPeriod(
      busyPeriodData,
    );

    expect(result).toEqual(mockBusyPeriod);

    expect(mockPrismaService.busyPeriod.create)
      .toHaveBeenCalledWith({
        data: busyPeriodData,
      });
  });

  it('UT-018: should retrieve active busy periods', async () => {
    mockPrismaService.busyPeriod.findMany
      .mockResolvedValue([mockBusyPeriod]);

    const result = await service.findBusyPeriods(userId);

    expect(result).toEqual([mockBusyPeriod]);

    expect(mockPrismaService.busyPeriod.findMany)
      .toHaveBeenCalledWith({
        where: {
          userId,
          isActive: true,
        },
        orderBy: [
          { dayOfWeek: 'asc' },
          { startMinute: 'asc' },
        ],
      });
  });

  it('UT-019: should deactivate a busy period', async () => {
    mockPrismaService.busyPeriod.update
      .mockResolvedValue({
        ...mockBusyPeriod,
        isActive: false,
      });

    const result = await service.deactivateBusyPeriod(
      userId,
      busyPeriodId,
    );

    expect(result.isActive).toBe(false);

    expect(mockPrismaService.busyPeriod.update)
      .toHaveBeenCalledWith({
        where: {
          id: busyPeriodId,
          userId,
        },
        data: {
          isActive: false,
        },
      });
  });

  it('UT-020: should reject reversed event times', async () => {
    await expect(
      service.createEvent({
        ...eventData,
        startTime: eventData.endTime,
        endTime: eventData.startTime,
      }),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrismaService.calendarEvent.create)
      .not.toHaveBeenCalled();
  });

  it('UT-021: should reject identical event times', async () => {
    await expect(
      service.createEvent({
        ...eventData,
        endTime: eventData.startTime,
      }),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrismaService.calendarEvent.create)
      .not.toHaveBeenCalled();
  });

  it('UT-022: should reject invalid event dates', async () => {
    await expect(
      service.createEvent({
        ...eventData,
        startTime: 'invalid-date',
      }),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrismaService.calendarEvent.create)
      .not.toHaveBeenCalled();
  });

  it('UT-023: should reject negative start minute', async () => {
    await expect(
      service.createBusyPeriod({
        ...busyPeriodData,
        startMinute: -1,
      }),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrismaService.busyPeriod.create)
      .not.toHaveBeenCalled();
  });

  it('UT-024: should reject end minute above 1440', async () => {
    await expect(
      service.createBusyPeriod({
        ...busyPeriodData,
        endMinute: 1441,
      }),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrismaService.busyPeriod.create)
      .not.toHaveBeenCalled();
  });

  it('UT-025: should reject reversed busy period times', async () => {
    await expect(
      service.createBusyPeriod({
        ...busyPeriodData,
        startMinute: 1020,
        endMinute: 540,
      }),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrismaService.busyPeriod.create)
      .not.toHaveBeenCalled();
  });

  it('UT-026: should reject fractional minutes', async () => {
    await expect(
      service.createBusyPeriod({
        ...busyPeriodData,
        startMinute: 540.5,
      }),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrismaService.busyPeriod.create)
      .not.toHaveBeenCalled();
  });
});
