import {
  Injectable,
  BadRequestException,
} from '@nestjs/common';

import {
  expandBusyPeriod,
  validateQueryRange,
  validateTimeRange,
} from './calendar-time.js';

import type {
  RecurringBusyPeriod,
  TimeInterval,
} from './calendar-time.js';

export interface AvailabilityEvent
  extends TimeInterval {
  status: 'CONFIRMED' | 'TENTATIVE' | 'CANCELLED';
  isBusy: boolean;
}

export interface AvailabilityInput {
  startTime: Date;
  endTime: Date;
  events: readonly AvailabilityEvent[];
  busyPeriods: readonly RecurringBusyPeriod[];
  minimumDurationMinutes?: number;
}

export interface AvailabilityResult {
  startTime: Date;
  endTime: Date;
  busyIntervals: TimeInterval[];
  freeIntervals: TimeInterval[];
}

@Injectable()
export class AvailabilityService {
  clipInterval(
    interval: TimeInterval,
    rangeStart: Date,
    rangeEnd: Date,
  ): TimeInterval | null {
    validateTimeRange(
      interval.startTime,
      interval.endTime,
    );

    validateTimeRange(
      rangeStart,
      rangeEnd,
    );

    const start = Math.max(
      interval.startTime.getTime(),
      rangeStart.getTime(),
    );

    const end = Math.min(
      interval.endTime.getTime(),
      rangeEnd.getTime(),
    );

    if (start >= end) {
      return null;
    }

    return {
      startTime: new Date(start),
      endTime: new Date(end),
    };
  }

  mergeIntervals(
    intervals: readonly TimeInterval[],
  ): TimeInterval[] {
    const sorted = intervals
      .map((interval) => {
        validateTimeRange(
          interval.startTime,
          interval.endTime,
        );

        return {
          startTime: new Date(
            interval.startTime.getTime(),
          ),
          endTime: new Date(
            interval.endTime.getTime(),
          ),
        };
      })
      .sort(
        (first, second) =>
          first.startTime.getTime() -
          second.startTime.getTime(),
      );

    const merged: TimeInterval[] = [];

    for (const interval of sorted) {
      const previous =
        merged[merged.length - 1];

      if (
        !previous ||
        interval.startTime > previous.endTime
      ) {
        merged.push(interval);
        continue;
      }

      if (interval.endTime > previous.endTime) {
        previous.endTime = new Date(
          interval.endTime.getTime(),
        );
      }
    }

    return merged;
  }

  calculateBusyIntervals(
    input: AvailabilityInput,
  ): TimeInterval[] {
    validateQueryRange(
      input.startTime,
      input.endTime,
    );

    const intervals: TimeInterval[] = [];

    for (const event of input.events) {
      if (
        !event.isBusy ||
        event.status === 'CANCELLED'
      ) {
        continue;
      }

      const clipped = this.clipInterval(
        event,
        input.startTime,
        input.endTime,
      );

      if (clipped) {
        intervals.push(clipped);
      }
    }

    for (const period of input.busyPeriods) {
      if (!period.isActive) {
        continue;
      }

      intervals.push(
        ...expandBusyPeriod(
          period,
          input.startTime,
          input.endTime,
        ),
      );
    }

    return this.mergeIntervals(intervals);
  }

  calculateAvailability(
    input: AvailabilityInput,
  ): AvailabilityResult {
    validateQueryRange(
      input.startTime,
      input.endTime,
    );

    const minimumDuration =
      input.minimumDurationMinutes ?? 1;

    if (
      !Number.isInteger(minimumDuration) ||
      minimumDuration < 1 ||
      minimumDuration > 44_640
    ) {
      throw new BadRequestException(
        'Invalid minimum duration',
      );
    }

    const minimumMilliseconds =
      minimumDuration * 60_000;

    const busyIntervals =
      this.calculateBusyIntervals(input);

    const freeIntervals: TimeInterval[] = [];

    let cursor = input.startTime.getTime();

    const addFreeInterval = (
      start: number,
      end: number,
    ): void => {
      if (
        end > start &&
        end - start >= minimumMilliseconds
      ) {
        freeIntervals.push({
          startTime: new Date(start),
          endTime: new Date(end),
        });
      }
    };

    for (const interval of busyIntervals) {
      addFreeInterval(
        cursor,
        interval.startTime.getTime(),
      );

      cursor = Math.max(
        cursor,
        interval.endTime.getTime(),
      );
    }

    addFreeInterval(
      cursor,
      input.endTime.getTime(),
    );

    return {
      startTime: new Date(
        input.startTime.getTime(),
      ),
      endTime: new Date(
        input.endTime.getTime(),
      ),
      busyIntervals,
      freeIntervals,
    };
  }

  hasConflict(
    input: AvailabilityInput,
  ): boolean {
    return (
      this.calculateBusyIntervals(input).length > 0
    );
  }
}