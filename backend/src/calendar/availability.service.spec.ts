import {
  describe,
  expect,
  it,
} from 'vitest';

import {
  BadRequestException,
} from '@nestjs/common';

import {
  validateTimeRange,
  validateQueryRange,
  validateTimezone,
  validateBusyPeriod,
  intervalsOverlap,
  expandBusyPeriod,
} from './calendar-time.js';

import type {
  RecurringBusyPeriod,
  TimeInterval,
} from './calendar-time.js';

import {
  AvailabilityService,
} from './availability.service.js';

import type {
  AvailabilityEvent,
  AvailabilityInput,
} from './availability.service.js';

describe('Calendar availability foundation', () => {
  const service = new AvailabilityService();

  const date = (value: string): Date =>
    new Date(value);

  const interval = (
    start: string,
    end: string,
  ): TimeInterval => ({
    startTime: date(start),
    endTime: date(end),
  });

  const monday: RecurringBusyPeriod = {
    dayOfWeek: 'MONDAY',
    startMinute: 540,
    endMinute: 1020,
    timezone: 'Europe/Budapest',
    isActive: true,
  };

  const range = interval(
    '2026-12-07T07:00:00Z',
    '2026-12-07T18:00:00Z',
  );

  const event = (
    start: string,
    end: string,
    overrides: Partial<AvailabilityEvent> = {},
  ): AvailabilityEvent => ({
    ...interval(start, end),
    status: 'CONFIRMED',
    isBusy: true,
    ...overrides,
  });

  const input = (
    overrides: Partial<AvailabilityInput> = {},
  ): AvailabilityInput => ({
    ...range,
    events: [],
    busyPeriods: [],
    ...overrides,
  });

  it('UT-332: accepts a valid time range', () => {
    expect(() =>
      validateTimeRange(
        range.startTime,
        range.endTime,
      ),
    ).not.toThrow();
  });

  it('UT-333: rejects invalid dates', () => {
    expect(() =>
      validateTimeRange(
        new Date('invalid'),
        range.endTime,
      ),
    ).toThrow(BadRequestException);
  });

  it('UT-334: rejects reversed and equal times', () => {
    expect(() =>
      validateTimeRange(
        range.endTime,
        range.startTime,
      ),
    ).toThrow(BadRequestException);

    expect(() =>
      validateTimeRange(
        range.startTime,
        range.startTime,
      ),
    ).toThrow(BadRequestException);
  });

  it('UT-335: limits query ranges to 31 days', () => {
    expect(() =>
      validateQueryRange(
        date('2026-01-01T00:00:00Z'),
        date('2026-02-01T00:00:00Z'),
      ),
    ).not.toThrow();

    expect(() =>
      validateQueryRange(
        date('2026-01-01T00:00:00Z'),
        date('2026-02-02T00:00:00Z'),
      ),
    ).toThrow(BadRequestException);
  });

  it('UT-336: validates timezone identifiers', () => {
    expect(() =>
      validateTimezone('Europe/Budapest'),
    ).not.toThrow();

    expect(() =>
      validateTimezone('UTC'),
    ).not.toThrow();

    expect(() =>
      validateTimezone('Invalid/Timezone'),
    ).toThrow(BadRequestException);

    expect(() =>
      validateTimezone('+01:00'),
    ).toThrow(BadRequestException);
  });

  it('UT-337: validates recurring minute boundaries', () => {
    expect(() =>
      validateBusyPeriod({
        ...monday,
        startMinute: 0,
        endMinute: 1440,
      }),
    ).not.toThrow();

    for (const changes of [
      { startMinute: -1 },
      { startMinute: 540.5 },
      { endMinute: 1441 },
      { endMinute: 540 },
    ]) {
      expect(() =>
        validateBusyPeriod({
          ...monday,
          ...changes,
        }),
      ).toThrow(BadRequestException);
    }
  });

  it('UT-338: expands a weekly Monday commitment', () => {
    expect(
      expandBusyPeriod(
        monday,
        range.startTime,
        range.endTime,
      ),
    ).toEqual([
      interval(
        '2026-12-07T08:00:00Z',
        '2026-12-07T16:00:00Z',
      ),
    ]);
  });

  it('UT-339: expands multiple weekly occurrences', () => {
    const result = expandBusyPeriod(
      monday,
      date('2026-12-01T00:00:00Z'),
      date('2026-12-22T00:00:00Z'),
    );

    expect(result).toHaveLength(3);

    expect(
      result.map((item) =>
        item.startTime.toISOString(),
      ),
    ).toEqual([
      '2026-12-07T08:00:00.000Z',
      '2026-12-14T08:00:00.000Z',
      '2026-12-21T08:00:00.000Z',
    ]);
  });

  it('UT-340: excludes nonmatching weekdays', () => {
    expect(
      expandBusyPeriod(
        monday,
        date('2026-12-08T07:00:00Z'),
        date('2026-12-08T18:00:00Z'),
      ),
    ).toEqual([]);
  });

  it('UT-341: ignores inactive recurring periods', () => {
    expect(
      expandBusyPeriod(
        {
          ...monday,
          isActive: false,
        },
        range.startTime,
        range.endTime,
      ),
    ).toEqual([]);
  });

  it('UT-342: preserves local time during winter', () => {
    const result = expandBusyPeriod(
      monday,
      date('2026-01-05T00:00:00Z'),
      date('2026-01-06T00:00:00Z'),
    );

    expect(result).toEqual([
      interval(
        '2026-01-05T08:00:00Z',
        '2026-01-05T16:00:00Z',
      ),
    ]);
  });

  it('UT-343: preserves local time during summer', () => {
    const result = expandBusyPeriod(
      monday,
      date('2026-07-06T00:00:00Z'),
      date('2026-07-07T00:00:00Z'),
    );

    expect(result).toEqual([
      interval(
        '2026-07-06T07:00:00Z',
        '2026-07-06T15:00:00Z',
      ),
    ]);
  });

  it('UT-344: handles spring daylight-saving transition', () => {
    const result = expandBusyPeriod(
      {
        ...monday,
        dayOfWeek: 'SUNDAY',
        startMinute: 60,
        endMinute: 240,
      },
      date('2026-03-29T00:00:00Z'),
      date('2026-03-29T05:00:00Z'),
    );

    expect(result).toEqual([
      interval(
        '2026-03-29T00:00:00Z',
        '2026-03-29T02:00:00Z',
      ),
    ]);
  });

  it('UT-345: handles autumn ambiguous local times', () => {
    const result = expandBusyPeriod(
      {
        ...monday,
        dayOfWeek: 'SUNDAY',
        startMinute: 120,
        endMinute: 180,
      },
      date('2026-10-25T00:00:00Z'),
      date('2026-10-25T05:00:00Z'),
    );

    expect(result).toEqual([
      interval(
        '2026-10-25T00:00:00Z',
        '2026-10-25T02:00:00Z',
      ),
    ]);
  });

  it('UT-346: handles a full local day during DST', () => {
    const result = expandBusyPeriod(
      {
        ...monday,
        dayOfWeek: 'SUNDAY',
        startMinute: 0,
        endMinute: 1440,
      },
      date('2026-03-28T20:00:00Z'),
      date('2026-03-30T00:00:00Z'),
    );

    expect(result).toEqual([
      interval(
        '2026-03-28T23:00:00Z',
        '2026-03-29T22:00:00Z',
      ),
    ]);

    expect(
      result[0]!.endTime.getTime() -
      result[0]!.startTime.getTime(),
    ).toBe(23 * 3_600_000);
  });

  it('UT-347: detects overlapping intervals', () => {
    expect(
      intervalsOverlap(
        interval(
          '2026-12-07T08:00:00Z',
          '2026-12-07T10:00:00Z',
        ),
        interval(
          '2026-12-07T09:00:00Z',
          '2026-12-07T11:00:00Z',
        ),
      ),
    ).toBe(true);
  });

  it('UT-348: allows consecutive appointments', () => {
    expect(
      intervalsOverlap(
        interval(
          '2026-12-07T08:00:00Z',
          '2026-12-07T09:00:00Z',
        ),
        interval(
          '2026-12-07T09:00:00Z',
          '2026-12-07T10:00:00Z',
        ),
      ),
    ).toBe(false);
  });

  it('UT-349: merges overlapping and adjacent intervals', () => {
    const result = service.mergeIntervals([
      interval(
        '2026-12-07T10:00:00Z',
        '2026-12-07T12:00:00Z',
      ),
      interval(
        '2026-12-07T08:00:00Z',
        '2026-12-07T10:00:00Z',
      ),
      interval(
        '2026-12-07T09:00:00Z',
        '2026-12-07T11:00:00Z',
      ),
    ]);

    expect(result).toEqual([
      interval(
        '2026-12-07T08:00:00Z',
        '2026-12-07T12:00:00Z',
      ),
    ]);
  });

  it('UT-350: clips intervals to the requested range', () => {
    expect(
      service.clipInterval(
        interval(
          '2026-12-07T05:00:00Z',
          '2026-12-07T20:00:00Z',
        ),
        range.startTime,
        range.endTime,
      ),
    ).toEqual(range);

    expect(
      service.clipInterval(
        interval(
          '2026-12-07T05:00:00Z',
          '2026-12-07T07:00:00Z',
        ),
        range.startTime,
        range.endTime,
      ),
    ).toBeNull();
  });

  it('UT-351: does not mutate source intervals', () => {
    const original = [
      interval(
        '2026-12-07T08:00:00Z',
        '2026-12-07T10:00:00Z',
      ),
      interval(
        '2026-12-07T09:00:00Z',
        '2026-12-07T12:00:00Z',
      ),
    ];

    service.mergeIntervals(original);

    expect(
      original[0]!.endTime.toISOString(),
    ).toBe('2026-12-07T10:00:00.000Z');
  });

  it('UT-352: returns the entire range when available', () => {
    const result =
      service.calculateAvailability(input());

    expect(result.busyIntervals).toEqual([]);
    expect(result.freeIntervals).toEqual([range]);
  });

  it('UT-353: ignores cancelled and nonbusy events', () => {
    const result =
      service.calculateAvailability(
        input({
          events: [
            event(
              '2026-12-07T08:00:00Z',
              '2026-12-07T09:00:00Z',
              { status: 'CANCELLED' },
            ),
            event(
              '2026-12-07T10:00:00Z',
              '2026-12-07T11:00:00Z',
              { isBusy: false },
            ),
          ],
        }),
      );

    expect(result.busyIntervals).toEqual([]);
    expect(result.freeIntervals).toEqual([range]);
  });

  it('UT-354: combines recurring and individual events', () => {
    const result =
      service.calculateAvailability(
        input({
          busyPeriods: [monday],
          events: [
            event(
              '2026-12-07T15:00:00Z',
              '2026-12-07T17:00:00Z',
              { status: 'TENTATIVE' },
            ),
          ],
        }),
      );

    expect(result.busyIntervals).toEqual([
      interval(
        '2026-12-07T08:00:00Z',
        '2026-12-07T17:00:00Z',
      ),
    ]);

    expect(result.freeIntervals).toEqual([
      interval(
        '2026-12-07T07:00:00Z',
        '2026-12-07T08:00:00Z',
      ),
      interval(
        '2026-12-07T17:00:00Z',
        '2026-12-07T18:00:00Z',
      ),
    ]);
  });

  it('UT-355: filters short free intervals', () => {
    const result =
      service.calculateAvailability(
        input({
          busyPeriods: [monday],
          minimumDurationMinutes: 90,
        }),
      );

    expect(result.freeIntervals).toEqual([
      interval(
        '2026-12-07T16:00:00Z',
        '2026-12-07T18:00:00Z',
      ),
    ]);

    expect(() =>
      service.calculateAvailability(
        input({
          minimumDurationMinutes: 0,
        }),
      ),
    ).toThrow(BadRequestException);
  });

  it('UT-356: detects recurring scheduling conflicts', () => {
    expect(
      service.hasConflict(
        input({
          busyPeriods: [monday],
        }),
      ),
    ).toBe(true);

    expect(
      service.hasConflict(input()),
    ).toBe(false);

    expect(
      service.hasConflict(
        input({
          ...interval(
            '2026-12-07T16:00:00Z',
            '2026-12-07T17:00:00Z',
          ),
          busyPeriods: [monday],
        }),
      ),
    ).toBe(false);
  });
});