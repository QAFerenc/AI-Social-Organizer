import { BadRequestException } from '@nestjs/common';

export const MAX_QUERY_DAYS = 31;

const DAY_MS = 86_400_000;

export const DAYS_OF_WEEK = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
] as const;

export type Weekday = (typeof DAYS_OF_WEEK)[number];

export interface TimeInterval {
  startTime: Date;
  endTime: Date;
}

export interface RecurringBusyPeriod {
  dayOfWeek: Weekday;
  startMinute: number;
  endMinute: number;
  timezone: string;
  isActive: boolean;
}

interface NativePlainDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly dayOfWeek: number;

  add(duration: { days: number }): NativePlainDate;
}

interface NativeTemporal {
  Instant: {
    fromEpochMilliseconds(value: number): {
      toZonedDateTimeISO(timezone: string): {
        toPlainDate(): NativePlainDate;
      };
    };
  };

  ZonedDateTime: {
    from(
      fields: {
        timeZone: string;
        year: number;
        month: number;
        day: number;
        hour: number;
        minute: number;
      },
      options: {
        disambiguation: 'earlier' | 'later' | 'compatible';
      },
    ): {
      readonly epochMilliseconds: number;
    };
  };

  PlainDate: {
    compare(
      first: NativePlainDate,
      second: NativePlainDate,
    ): number;
  };
}

function getTemporal(): NativeTemporal {
  const temporal = (
    globalThis as unknown as {
      Temporal?: NativeTemporal;
    }
  ).Temporal;

  if (!temporal) {
    throw new Error(
      'Native Temporal support is required',
    );
  }

  return temporal;
}

export function validateTimeRange(
  startTime: Date,
  endTime: Date,
): void {
  if (
    !(startTime instanceof Date) ||
    !(endTime instanceof Date) ||
    !Number.isFinite(startTime.getTime()) ||
    !Number.isFinite(endTime.getTime()) ||
    startTime >= endTime
  ) {
    throw new BadRequestException(
      'Invalid time range',
    );
  }
}

export function validateQueryRange(
  startTime: Date,
  endTime: Date,
): void {
  validateTimeRange(startTime, endTime);

  if (
    endTime.getTime() - startTime.getTime() >
    MAX_QUERY_DAYS * DAY_MS
  ) {
    throw new BadRequestException(
      `Query range cannot exceed ${MAX_QUERY_DAYS} days`,
    );
  }
}

export function validateTimezone(
  timezone: string,
): void {
  if (
    typeof timezone !== 'string' ||
    timezone.length === 0 ||
    timezone.length > 100 ||
    timezone.trim() !== timezone ||
    /^[+-]/.test(timezone)
  ) {
    throw new BadRequestException(
      'Invalid timezone',
    );
  }

  try {
    new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
    });
  } catch {
    throw new BadRequestException(
      'Invalid timezone',
    );
  }
}

export function validateBusyPeriod(
  period: RecurringBusyPeriod,
): void {
  if (
    !DAYS_OF_WEEK.includes(period.dayOfWeek) ||
    !Number.isInteger(period.startMinute) ||
    !Number.isInteger(period.endMinute) ||
    period.startMinute < 0 ||
    period.endMinute > 1440 ||
    period.startMinute >= period.endMinute
  ) {
    throw new BadRequestException(
      'Invalid recurring busy period',
    );
  }

  validateTimezone(period.timezone);
}

export function intervalsOverlap(
  first: TimeInterval,
  second: TimeInterval,
): boolean {
  validateTimeRange(
    first.startTime,
    first.endTime,
  );

  validateTimeRange(
    second.startTime,
    second.endTime,
  );

  return (
    first.startTime < second.endTime &&
    second.startTime < first.endTime
  );
}

function localMinuteToInstant(
  date: NativePlainDate,
  minute: number,
  timezone: string,
  boundary: 'start' | 'end',
): Date {
  const temporal = getTemporal();

  const targetDate =
    minute === 1440
      ? date.add({ days: 1 })
      : date;

  const normalizedMinute = minute % 1440;

  const fields = {
    timeZone: timezone,
    year: targetDate.year,
    month: targetDate.month,
    day: targetDate.day,
    hour: Math.floor(normalizedMinute / 60),
    minute: normalizedMinute % 60,
  };

  const result = temporal.ZonedDateTime.from(
    fields,
    {
      disambiguation:
        boundary === 'start'
          ? 'earlier'
          : 'later',
    },
  );

  return new Date(result.epochMilliseconds);
}

export function expandBusyPeriod(
  period: RecurringBusyPeriod,
  rangeStart: Date,
  rangeEnd: Date,
): TimeInterval[] {
  validateQueryRange(rangeStart, rangeEnd);
  validateBusyPeriod(period);

  if (!period.isActive) {
    return [];
  }

  const temporal = getTemporal();

  let date = temporal.Instant
    .fromEpochMilliseconds(rangeStart.getTime())
    .toZonedDateTimeISO(period.timezone)
    .toPlainDate()
    .add({ days: -1 });

  const lastDate = temporal.Instant
    .fromEpochMilliseconds(rangeEnd.getTime())
    .toZonedDateTimeISO(period.timezone)
    .toPlainDate()
    .add({ days: 1 });

  const targetDay =
    DAYS_OF_WEEK.indexOf(period.dayOfWeek) + 1;

  const intervals: TimeInterval[] = [];

  while (
    temporal.PlainDate.compare(date, lastDate) <= 0
  ) {
    if (date.dayOfWeek === targetDay) {
      const startTime = localMinuteToInstant(
        date,
        period.startMinute,
        period.timezone,
        'start',
      );

      const endTime = localMinuteToInstant(
        date,
        period.endMinute,
        period.timezone,
        'end',
      );

      if (
        startTime < endTime &&
        startTime < rangeEnd &&
        endTime > rangeStart
      ) {
        intervals.push({
          startTime: new Date(
            Math.max(
              startTime.getTime(),
              rangeStart.getTime(),
            ),
          ),
          endTime: new Date(
            Math.min(
              endTime.getTime(),
              rangeEnd.getTime(),
            ),
          ),
        });
      }
    }

    date = date.add({ days: 1 });
  }

  return intervals;
}
