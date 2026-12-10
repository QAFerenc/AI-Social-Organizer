import 'reflect-metadata';

import {
  describe,
  it,
  expect,
  vi,
  beforeAll,
  afterAll,
  beforeEach,
} from 'vitest';

import {
  ValidationPipe,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';

import type {
  INestApplication,
} from '@nestjs/common';

import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';

import request from 'supertest';

import {
  AuthGuard,
} from '../auth/auth.guard.js';

import {
  TokenService,
} from '../auth/token.service.js';

import {
  SessionService,
} from '../auth/session.service.js';

import {
  CalendarController,
} from './calendar.controller.js';

import {
  CalendarManagementService,
} from './calendar-management.service.js';

describe('Calendar HTTP API', () => {
  let app: INestApplication;

  const userId = randomUUID();
  const sessionId = randomUUID();
  const eventId = randomUUID();
  const periodId = randomUUID();
  const otherUserId = randomUUID();

  const range = {
    startTime: '2026-12-07T08:00:00Z',
    endTime: '2026-12-07T09:00:00Z',
  };

  const eventInput = {
    title: 'Swimming',
    ...range,
  };

  const event = {
    id: eventId,
    userId,
    ...eventInput,
    status: 'CONFIRMED',
    source: 'MANUAL',
    isBusy: true,
    bookingId: null,
  };

  const periodInput = {
    title: 'Working hours',
    dayOfWeek: 'MONDAY',
    startMinute: 540,
    endMinute: 1020,
    timezone: 'Europe/Budapest',
  };

  const period = {
    id: periodId,
    userId,
    ...periodInput,
    isActive: true,
  };

  const token = {
    verifyAccessToken: vi.fn(),
  };

  const session = {
    validateSession: vi.fn(),
  };

  const calendar = {
    listEvents: vi.fn(),
    getEvent: vi.fn(),
    createEvent: vi.fn(),
    updateEvent: vi.fn(),
    cancelEvent: vi.fn(),
    listBusyPeriods: vi.fn(),
    createBusyPeriod: vi.fn(),
    updateBusyPeriod: vi.fn(),
    deactivateBusyPeriod: vi.fn(),
    getAvailability: vi.fn(),
    checkConflict: vi.fn(),
  };

  const http = () =>
    request(app.getHttpServer());

  const get = (path: string) =>
    http()
      .get(`/calendar/${path}`)
      .set('Authorization', 'Bearer jwt');

  const post = (path: string) =>
    http()
      .post(`/calendar/${path}`)
      .set('Authorization', 'Bearer jwt');

  const patch = (path: string) =>
    http()
      .patch(`/calendar/${path}`)
      .set('Authorization', 'Bearer jwt');

  const remove = (path: string) =>
    http()
      .delete(`/calendar/${path}`)
      .set('Authorization', 'Bearer jwt');

  beforeAll(async () => {
    const module =
      await Test.createTestingModule({
        controllers: [
          CalendarController,
        ],
        providers: [
          {
            provide: APP_GUARD,
            useClass: AuthGuard,
          },
          {
            provide: TokenService,
            useValue: token,
          },
          {
            provide: SessionService,
            useValue: session,
          },
          {
            provide: CalendarManagementService,
            useValue: calendar,
          },
        ],
      }).compile();

    app = module.createNestApplication();

    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: {
          enableImplicitConversion: false,
        },
        validationError: {
          target: false,
          value: false,
        },
      }),
    );

    await app.init();
  });

  beforeEach(() => {
    vi.resetAllMocks();

    token.verifyAccessToken
      .mockResolvedValue({
        sub: userId,
        sid: sessionId,
      });

    session.validateSession
      .mockResolvedValue(true);

    calendar.listEvents
      .mockResolvedValue([event]);

    calendar.getEvent
      .mockResolvedValue(event);

    calendar.createEvent
      .mockResolvedValue(event);

    calendar.updateEvent
      .mockResolvedValue(event);

    calendar.cancelEvent
      .mockResolvedValue({
        ...event,
        status: 'CANCELLED',
        isBusy: false,
      });

    calendar.listBusyPeriods
      .mockResolvedValue([period]);

    calendar.createBusyPeriod
      .mockResolvedValue(period);

    calendar.updateBusyPeriod
      .mockResolvedValue(period);

    calendar.deactivateBusyPeriod
      .mockResolvedValue({
        ...period,
        isActive: false,
      });

    calendar.getAvailability
      .mockResolvedValue({
        ...range,
        busyIntervals: [],
        freeIntervals: [range],
      });

    calendar.checkConflict
      .mockResolvedValue({
        hasConflict: false,
      });
  });

  afterAll(async () => {
    await app?.close();
  });

  it('API061 - all calendar endpoints require authentication', async () => {
    await http()
      .get('/calendar/events')
      .query(range)
      .expect(401);

    await http()
      .get(`/calendar/events/${eventId}`)
      .expect(401);

    await http()
      .post('/calendar/events')
      .send(eventInput)
      .expect(401);

    await http()
      .patch(`/calendar/events/${eventId}`)
      .send({ title: 'Changed' })
      .expect(401);

    await http()
      .delete(`/calendar/events/${eventId}`)
      .expect(401);

    await http()
      .get('/calendar/busy-periods')
      .expect(401);

    await http()
      .post('/calendar/busy-periods')
      .send(periodInput)
      .expect(401);

    await http()
      .patch(`/calendar/busy-periods/${periodId}`)
      .send({ title: 'Changed' })
      .expect(401);

    await http()
      .delete(`/calendar/busy-periods/${periodId}`)
      .expect(401);

    await http()
      .get('/calendar/availability')
      .query(range)
      .expect(401);

    await http()
      .get('/calendar/conflicts')
      .query(range)
      .expect(401);

    for (const operation of Object.values(calendar)) {
      expect(operation).not.toHaveBeenCalled();
    }
  });

  it('API062 - rejects revoked sessions', async () => {
    session.validateSession
      .mockResolvedValue(false);

    await get('events')
      .query(range)
      .expect(401);

    expect(calendar.listEvents)
      .not.toHaveBeenCalled();
  });

  it('API063 - lists events using authenticated identity', async () => {
    const response = await get('events')
      .query(range)
      .expect(200)
      .expect('Cache-Control', 'no-store');

    expect(response.body).toEqual([event]);

    expect(calendar.listEvents)
      .toHaveBeenCalledWith(
        userId,
        new Date(range.startTime),
        new Date(range.endTime),
      );
  });

  it('API064 - rejects query ownership injection', async () => {
    await get('events')
      .query({
        ...range,
        userId: otherUserId,
      })
      .expect(400);

    expect(calendar.listEvents)
      .not.toHaveBeenCalled();
  });

  it('API065 - rejects missing and excessive query ranges', async () => {
    await get('events')
      .expect(400);

    await get('events')
      .query({
        startTime: '2026-01-01T00:00:00Z',
        endTime: '2026-03-01T00:00:00Z',
      })
      .expect(400);

    expect(calendar.listEvents)
      .not.toHaveBeenCalled();
  });

  it('API066 - retrieves an individual owned event', async () => {
    const response =
      await get(`events/${eventId}`)
        .expect(200)
        .expect('Cache-Control', 'no-store');

    expect(response.body).toEqual(event);

    expect(calendar.getEvent)
      .toHaveBeenCalledWith(
        userId,
        eventId,
      );
  });

  it('API067 - rejects malformed UUID identifiers', async () => {
    await get('events/invalid')
      .expect(400);

    await patch('events/invalid')
      .send({ title: 'Changed' })
      .expect(400);

    await remove('events/invalid')
      .expect(400);

    await patch('busy-periods/invalid')
      .send({ title: 'Changed' })
      .expect(400);

    await remove('busy-periods/invalid')
      .expect(400);

    expect(calendar.getEvent)
      .not.toHaveBeenCalled();

    expect(calendar.updateEvent)
      .not.toHaveBeenCalled();

    expect(calendar.cancelEvent)
      .not.toHaveBeenCalled();

    expect(calendar.updateBusyPeriod)
      .not.toHaveBeenCalled();

    expect(calendar.deactivateBusyPeriod)
      .not.toHaveBeenCalled();
  });

  it('API068 - returns 404 for inaccessible events', async () => {
    calendar.getEvent.mockRejectedValue(
      new NotFoundException(
        'Calendar event not found',
      ),
    );

    await get(`events/${eventId}`)
      .expect(404);
  });

  it('API069 - creates a manual calendar event', async () => {
    const response = await post('events')
      .send(eventInput)
      .expect(201)
      .expect('Cache-Control', 'no-store');

    expect(response.body).toEqual(event);

    expect(calendar.createEvent)
      .toHaveBeenCalledWith(
        userId,
        expect.objectContaining({
          title: eventInput.title,
          startTime: new Date(range.startTime),
          endTime: new Date(range.endTime),
        }),
      );
  });

  it('API070 - rejects internal event property injection', async () => {
    for (const extra of [
      { userId: otherUserId },
      { bookingId: randomUUID() },
      { source: 'AI_AGENT' },
      { status: 'CONFIRMED' },
      { id: randomUUID() },
    ]) {
      await post('events')
        .send({
          ...eventInput,
          ...extra,
        })
        .expect(400);
    }

    expect(calendar.createEvent)
      .not.toHaveBeenCalled();
  });

  it('API071 - rejects invalid event titles and text lengths', async () => {
    for (const changes of [
      { title: '' },
      { title: '   ' },
      { title: 'x'.repeat(201) },
      { description: 'x'.repeat(4001) },
      { location: 'x'.repeat(501) },
    ]) {
      await post('events')
        .send({
          ...eventInput,
          ...changes,
        })
        .expect(400);
    }

    expect(calendar.createEvent)
      .not.toHaveBeenCalled();
  });

  it('API072 - requires valid timestamps with explicit timezone offsets', async () => {
    for (const startTime of [
      'invalid',
      '2026-12-07',
      '2026-12-07T08:00:00',
      '2026-02-30T08:00:00Z',
    ]) {
      await post('events')
        .send({
          ...eventInput,
          startTime,
        })
        .expect(400);
    }

    await post('events')
      .send({
        ...eventInput,
        startTime: '2026-12-07T09:00:00+01:00',
      })
      .expect(201);

    expect(calendar.createEvent)
      .toHaveBeenCalledTimes(1);

    expect(calendar.createEvent)
      .toHaveBeenCalledWith(
        userId,
        expect.objectContaining({
          startTime: new Date(range.startTime),
        }),
      );
  });

  it('API073 - rejects reversed and equal event times', async () => {
    await post('events')
      .send({
        ...eventInput,
        startTime: range.endTime,
        endTime: range.startTime,
      })
      .expect(400);

    await post('events')
      .send({
        ...eventInput,
        endTime: range.startTime,
      })
      .expect(400);

    expect(calendar.createEvent)
      .not.toHaveBeenCalled();
  });

  it('API074 - rejects null and incorrectly typed optional fields', async () => {
    for (const changes of [
      { isBusy: 'false' },
      { isBusy: null },
      { description: null },
      { location: 123 },
    ]) {
      await post('events')
        .send({
          ...eventInput,
          ...changes,
        })
        .expect(400);
    }

    expect(calendar.createEvent)
      .not.toHaveBeenCalled();
  });

  it('API075 - returns 409 for scheduling conflicts', async () => {
    calendar.createEvent.mockRejectedValue(
      new ConflictException(
        'The requested time is unavailable',
      ),
    );

    await post('events')
      .send(eventInput)
      .expect(409);
  });

  it('API076 - updates an event using authenticated identity', async () => {
    await patch(`events/${eventId}`)
      .send({
        title: 'Updated swimming',
        isBusy: false,
      })
      .expect(200)
      .expect('Cache-Control', 'no-store');

    expect(calendar.updateEvent)
      .toHaveBeenCalledWith(
        userId,
        eventId,
        expect.objectContaining({
          title: 'Updated swimming',
          isBusy: false,
        }),
      );
  });

  it('API077 - rejects empty and unauthorized event updates', async () => {
    for (const body of [
      {},
      { userId: otherUserId },
      { bookingId: randomUUID() },
      { status: 'CANCELLED' },
      { title: null },
      { startTime: null },
    ]) {
      await patch(`events/${eventId}`)
        .send(body)
        .expect(400);
    }

    expect(calendar.updateEvent)
      .not.toHaveBeenCalled();
  });

  it('API078 - protects booking-related event modifications', async () => {
    calendar.updateEvent.mockRejectedValue(
      new ConflictException(
        'Booking-related event',
      ),
    );

    calendar.cancelEvent.mockRejectedValue(
      new ConflictException(
        'Booking-related event',
      ),
    );

    await patch(`events/${eventId}`)
      .send({ title: 'Changed' })
      .expect(409);

    await remove(`events/${eventId}`)
      .expect(409);
  });

  it('API079 - cancels an event with an empty 204 response', async () => {
    const response =
      await remove(`events/${eventId}`)
        .expect(204)
        .expect('Cache-Control', 'no-store');

    expect(response.text).toBe('');

    expect(calendar.cancelEvent)
      .toHaveBeenCalledWith(
        userId,
        eventId,
      );
  });

  it('API080 - lists owned recurring commitments', async () => {
    const response =
      await get('busy-periods')
        .expect(200)
        .expect('Cache-Control', 'no-store');

    expect(response.body).toEqual([period]);

    expect(calendar.listBusyPeriods)
      .toHaveBeenCalledWith(userId);
  });

  it('API081 - creates a recurring commitment', async () => {
    const response =
      await post('busy-periods')
        .send(periodInput)
        .expect(201)
        .expect('Cache-Control', 'no-store');

    expect(response.body).toEqual(period);

    expect(calendar.createBusyPeriod)
      .toHaveBeenCalledWith(
        userId,
        periodInput,
      );
  });

  it('API082 - rejects invalid recurring commitments', async () => {
    for (const changes of [
      { dayOfWeek: 'FUNDAY' },
      { startMinute: -1 },
      { startMinute: 540.5 },
      { startMinute: '540' },
      { endMinute: 1441 },
      { endMinute: 540 },
      { timezone: 'Invalid/Timezone' },
      { userId: otherUserId },
      { isActive: false },
    ]) {
      await post('busy-periods')
        .send({
          ...periodInput,
          ...changes,
        })
        .expect(400);
    }

    expect(calendar.createBusyPeriod)
      .not.toHaveBeenCalled();
  });

  it('API083 - updates recurring commitments and rejects invalid changes', async () => {
    await patch(`busy-periods/${periodId}`)
      .send({
        startMinute: 480,
        endMinute: 960,
      })
      .expect(200)
      .expect('Cache-Control', 'no-store');

    expect(calendar.updateBusyPeriod)
      .toHaveBeenCalledWith(
        userId,
        periodId,
        expect.objectContaining({
          startMinute: 480,
          endMinute: 960,
        }),
      );

    for (const body of [
      {},
      { isActive: true },
      { userId: otherUserId },
      { startMinute: null },
      { startMinute: 900, endMinute: 800 },
    ]) {
      await patch(`busy-periods/${periodId}`)
        .send(body)
        .expect(400);
    }

    expect(calendar.updateBusyPeriod)
      .toHaveBeenCalledTimes(1);
  });

  it('API084 - deactivates recurring commitments', async () => {
    const response =
      await remove(`busy-periods/${periodId}`)
        .expect(204)
        .expect('Cache-Control', 'no-store');

    expect(response.text).toBe('');

    expect(calendar.deactivateBusyPeriod)
      .toHaveBeenCalledWith(
        userId,
        periodId,
      );
  });

  it('API085 - exposes availability and conflict calculations', async () => {
    await get('availability')
      .query({
        ...range,
        minimumDurationMinutes: '30',
      })
      .expect(200)
      .expect('Cache-Control', 'no-store');

    expect(calendar.getAvailability)
      .toHaveBeenCalledWith(
        userId,
        new Date(range.startTime),
        new Date(range.endTime),
        30,
      );

    for (const value of [
      '0',
      '-1',
      '1.5',
      '44641',
      'invalid',
    ]) {
      await get('availability')
        .query({
          ...range,
          minimumDurationMinutes: value,
        })
        .expect(400);
    }

    expect(calendar.getAvailability)
      .toHaveBeenCalledTimes(1);

    const response =
      await get('conflicts')
        .query(range)
        .expect(200)
        .expect('Cache-Control', 'no-store');

    expect(response.body).toEqual({
      hasConflict: false,
    });

    expect(calendar.checkConflict)
      .toHaveBeenCalledWith(
        userId,
        new Date(range.startTime),
        new Date(range.endTime),
      );
  });
});
