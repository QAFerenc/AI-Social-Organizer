import {
  beforeAll,
  afterAll,
  describe,
  expect,
  it,
} from 'vitest';

import { randomUUID } from 'node:crypto';

import { PrismaService } from '../prisma/prisma.service.js';
import { CalendarService } from './calendar.service.js';

describe('CalendarService Integration', () => {
  let prisma: PrismaService;
  let service: CalendarService;

  let userId: string;
  let otherUserId: string;
  let eventId: string;
  let busyPeriodId: string;

  const email = `calendar-${randomUUID()}@example.com`;
  const otherEmail = `calendar-${randomUUID()}@example.com`;

  const startTime = new Date('2026-12-01T18:00:00Z');
  const endTime = new Date('2026-12-01T19:00:00Z');

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();

    service = new CalendarService(prisma);

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: 'integration-test-only',
        firstName: 'Calendar',
        lastName: 'Tester',
        timezone: 'Europe/Budapest',
      },
    });

    userId = user.id;

    const otherUser = await prisma.user.create({
      data: {
        email: otherEmail,
        passwordHash: 'integration-test-only',
        firstName: 'Other',
        lastName: 'Tester',
      },
    });

    otherUserId = otherUser.id;
  });

  afterAll(async () => {
    if (!prisma) return;

    try {
      await prisma.user.deleteMany({
        where: {
          email: {
            in: [email, otherEmail],
          },
        },
      });
    } finally {
      await prisma.$disconnect();
    }
  });

  it('IT-009: should create and persist an event', async () => {
    const event = await service.createEvent({
      userId,
      title: 'Swimming',
      description: 'One hour swimming',
      location: 'Swimming pool',
      startTime,
      endTime,
    });

    eventId = event.id;

    expect(event.id).toBeDefined();
    expect(event.userId).toBe(userId);
    expect(event.title).toBe('Swimming');

    const persisted = await prisma.calendarEvent.findUnique({
      where: { id: eventId },
    });

    expect(persisted).not.toBeNull();
    expect(persisted?.title).toBe('Swimming');
    expect(persisted?.startTime).toEqual(startTime);
    expect(persisted?.endTime).toEqual(endTime);
  });

  it('IT-010: should retrieve user events', async () => {
    const events = await service.findEvents(userId);

    expect(events.length).toBeGreaterThan(0);

    expect(
      events.every(event => event.userId === userId),
    ).toBe(true);

    expect(
      events.some(event => event.id === eventId),
    ).toBe(true);
  });

  it('IT-011: should retrieve a specific event', async () => {
    const event = await service.findEvent(userId, eventId);

    expect(event).not.toBeNull();
    expect(event?.id).toBe(eventId);
    expect(event?.title).toBe('Swimming');
  });

  it('IT-012: should cancel an event', async () => {
    const event = await service.cancelEvent(
      userId,
      eventId,
    );

    expect(event.status).toBe('CANCELLED');

    const persisted = await prisma.calendarEvent.findUnique({
      where: { id: eventId },
    });

    expect(persisted?.status).toBe('CANCELLED');
  });

  it('IT-013: should create a recurring busy period', async () => {
    const busyPeriod = await service.createBusyPeriod({
      userId,
      title: 'Working hours',
      dayOfWeek: 'MONDAY',
      startMinute: 540,
      endMinute: 1020,
      timezone: 'Europe/Budapest',
    });

    busyPeriodId = busyPeriod.id;

    expect(busyPeriod.id).toBeDefined();
    expect(busyPeriod.userId).toBe(userId);
    expect(busyPeriod.startMinute).toBe(540);
    expect(busyPeriod.endMinute).toBe(1020);
    expect(busyPeriod.isActive).toBe(true);

    const persisted = await prisma.busyPeriod.findUnique({
      where: { id: busyPeriodId },
    });

    expect(persisted?.title).toBe('Working hours');
  });

  it('IT-014: should retrieve active busy periods', async () => {
    const periods = await service.findBusyPeriods(userId);

    expect(periods.length).toBeGreaterThan(0);

    expect(
      periods.every(period =>
        period.userId === userId && period.isActive,
      ),
    ).toBe(true);

    expect(
      periods.some(period => period.id === busyPeriodId),
    ).toBe(true);
  });

  it('IT-015: should deactivate a busy period', async () => {
    const period = await service.deactivateBusyPeriod(
      userId,
      busyPeriodId,
    );

    expect(period.isActive).toBe(false);

    const activePeriods =
      await service.findBusyPeriods(userId);

    expect(
      activePeriods.some(period =>
        period.id === busyPeriodId,
      ),
    ).toBe(false);
  });

  it('IT-016: should prevent cross-user event access', async () => {
    const event = await service.findEvent(
      otherUserId,
      eventId,
    );

    expect(event).toBeNull();

    const events = await service.findEvents(otherUserId);

    expect(
      events.some(event => event.id === eventId),
    ).toBe(false);
  });

  it('IT-017: should prevent cross-user cancellation', async () => {
    await expect(
      service.cancelEvent(otherUserId, eventId),
    ).rejects.toMatchObject({
      code: 'P2025',
    });
  });

  it('IT-018: should reject nonexistent user IDs', async () => {
    await expect(
      service.createEvent({
        userId: randomUUID(),
        title: 'Invalid appointment',
        startTime,
        endTime,
      }),
    ).rejects.toMatchObject({
      code: 'P2003',
    });
  });

  it('IT-019: should apply default event properties', async () => {
    const event = await service.createEvent({
      userId,
      title: 'Default properties test',
      startTime,
      endTime,
    });

    expect(event.status).toBe('CONFIRMED');
    expect(event.source).toBe('MANUAL');
    expect(event.isBusy).toBe(true);
    expect(event.createdAt).toBeInstanceOf(Date);
    expect(event.updatedAt).toBeInstanceOf(Date);
  });

  it('IT-020: should prevent cross-user busy period updates', async () => {
    await expect(
      service.deactivateBusyPeriod(
        otherUserId,
        busyPeriodId,
      ),
    ).rejects.toMatchObject({
      code: 'P2025',
    });
  });
});