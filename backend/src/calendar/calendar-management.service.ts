import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';

import type {
  Prisma,
} from '../generated/prisma/client.js';

import {
  AvailabilityService,
} from './availability.service.js';

import {
  validateTimeRange,
  validateQueryRange,
  validateBusyPeriod,
} from './calendar-time.js';

import type {
  Weekday,
} from './calendar-time.js';

export interface CreateCalendarEventInput {
  title: string;
  description?: string;
  location?: string;
  startTime: Date;
  endTime: Date;
  isBusy?: boolean;
}

export type UpdateCalendarEventInput =
  Partial<CreateCalendarEventInput>;

export interface CreateRecurringPeriodInput {
  title: string;
  dayOfWeek: Weekday;
  startMinute: number;
  endMinute: number;
  timezone: string;
}

export type UpdateRecurringPeriodInput =
  Partial<CreateRecurringPeriodInput>;

@Injectable()
export class CalendarManagementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly availability: AvailabilityService,
  ) {}

  private validateTitle(title: string): string {
    if (
      typeof title !== 'string' ||
      !title.trim() ||
      title.trim().length > 200
    ) {
      throw new BadRequestException(
        'Title must contain 1 to 200 characters',
      );
    }

    return title.trim();
  }

  private validateOptionalText(
    value: string | undefined,
    maximumLength: number,
  ): string | undefined {
    if (value === undefined) {
      return undefined;
    }

    if (
      typeof value !== 'string' ||
      value.length > maximumLength
    ) {
      throw new BadRequestException(
        'Invalid text field',
      );
    }

    return value.trim();
  }

  private validateBusyFlag(
    value: boolean | undefined,
  ): void {
    if (
      value !== undefined &&
      typeof value !== 'boolean'
    ) {
      throw new BadRequestException(
        'Invalid busy flag',
      );
    }
  }

  private async transaction<T>(
    operation: (
      tx: Prisma.TransactionClient,
    ) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.prisma.$transaction(
          operation,
          {
            isolationLevel: 'Serializable',
            maxWait: 5000,
            timeout: 15000,
          },
        );
      } catch (error) {
        const code = (
          error as { code?: string } | null
        )?.code;

        if (code !== 'P2034') {
          throw error;
        }

        if (attempt === 2) {
          throw new ConflictException(
            'Calendar changed concurrently. Please retry.',
          );
        }
      }
    }

    throw new ConflictException(
      'Calendar transaction failed',
    );
  }

  private async loadAvailability(
    tx: Prisma.TransactionClient,
    userId: string,
    startTime: Date,
    endTime: Date,
    excludedEventId?: string,
  ) {
    validateQueryRange(startTime, endTime);

    const events =
      await tx.calendarEvent.findMany({
        where: {
          userId,
          isBusy: true,
          status: {
            in: ['CONFIRMED', 'TENTATIVE'],
          },
          startTime: { lt: endTime },
          endTime: { gt: startTime },
          ...(excludedEventId
            ? {
                id: {
                  not: excludedEventId,
                },
              }
            : {}),
        },
      });

    const busyPeriods =
      await tx.busyPeriod.findMany({
        where: {
          userId,
          isActive: true,
        },
      });

    return {
      startTime,
      endTime,
      events,
      busyPeriods,
    };
  }

  private async assertAvailable(
    tx: Prisma.TransactionClient,
    userId: string,
    startTime: Date,
    endTime: Date,
    excludedEventId?: string,
  ): Promise<void> {
    const input = await this.loadAvailability(
      tx,
      userId,
      startTime,
      endTime,
      excludedEventId,
    );

    if (this.availability.hasConflict(input)) {
      throw new ConflictException(
        'The requested time is unavailable',
      );
    }
  }

  async listEvents(
    userId: string,
    startTime: Date,
    endTime: Date,
  ) {
    validateQueryRange(startTime, endTime);

    return this.prisma.calendarEvent.findMany({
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
  }

  async getEvent(
    userId: string,
    eventId: string,
  ) {
    const event =
      await this.prisma.calendarEvent.findFirst({
        where: {
          id: eventId,
          userId,
        },
      });

    if (!event) {
      throw new NotFoundException(
        'Calendar event not found',
      );
    }

    return event;
  }

  async createEvent(
    userId: string,
    input: CreateCalendarEventInput,
  ) {
    const title = this.validateTitle(input.title);

    const description = this.validateOptionalText(
      input.description,
      4000,
    );

    const location = this.validateOptionalText(
      input.location,
      500,
    );

    validateQueryRange(
      input.startTime,
      input.endTime,
    );

    this.validateBusyFlag(input.isBusy);

    const isBusy = input.isBusy ?? true;

    return this.transaction(async (tx) => {
      if (isBusy) {
        await this.assertAvailable(
          tx,
          userId,
          input.startTime,
          input.endTime,
        );
      }

      return tx.calendarEvent.create({
        data: {
          userId,
          title,
          description,
          location,
          startTime: input.startTime,
          endTime: input.endTime,
          isBusy,
          source: 'MANUAL',
          status: 'CONFIRMED',
        },
      });
    });
  }

  async updateEvent(
    userId: string,
    eventId: string,
    input: UpdateCalendarEventInput,
  ) {
    this.validateBusyFlag(input.isBusy);

    return this.transaction(async (tx) => {
      const existing =
        await tx.calendarEvent.findFirst({
          where: {
            id: eventId,
            userId,
          },
        });

      if (!existing) {
        throw new NotFoundException(
          'Calendar event not found',
        );
      }

      if (existing.bookingId !== null) {
        throw new ConflictException(
          'Booking-related events must be modified through the booking workflow',
        );
      }

      if (existing.status === 'CANCELLED') {
        throw new ConflictException(
          'Cancelled events cannot be modified',
        );
      }

      const title =
        input.title === undefined
          ? existing.title
          : this.validateTitle(input.title);

      const description =
        input.description === undefined
          ? existing.description
          : this.validateOptionalText(
              input.description,
              4000,
            );

      const location =
        input.location === undefined
          ? existing.location
          : this.validateOptionalText(
              input.location,
              500,
            );

      const startTime =
        input.startTime ?? existing.startTime;

      const endTime =
        input.endTime ?? existing.endTime;

      const isBusy =
        input.isBusy ?? existing.isBusy;

      validateQueryRange(startTime, endTime);

      const schedulingChanged =
        startTime.getTime() !==
          existing.startTime.getTime() ||
        endTime.getTime() !==
          existing.endTime.getTime() ||
        isBusy !== existing.isBusy;

      if (isBusy && schedulingChanged) {
        await this.assertAvailable(
          tx,
          userId,
          startTime,
          endTime,
          eventId,
        );
      }

      return tx.calendarEvent.update({
        where: {
          id: eventId,
          userId,
          bookingId: null,
        },
        data: {
          title,
          description,
          location,
          startTime,
          endTime,
          isBusy,
        },
      });
    });
  }

  async cancelEvent(
    userId: string,
    eventId: string,
  ) {
    return this.transaction(async (tx) => {
      const existing =
        await tx.calendarEvent.findFirst({
          where: {
            id: eventId,
            userId,
          },
        });

      if (!existing) {
        throw new NotFoundException(
          'Calendar event not found',
        );
      }

      if (existing.bookingId !== null) {
        throw new ConflictException(
          'Booking-related events must be cancelled through the booking workflow',
        );
      }

      if (existing.status === 'CANCELLED') {
        return existing;
      }

      return tx.calendarEvent.update({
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
  }

  async listBusyPeriods(userId: string) {
    return this.prisma.busyPeriod.findMany({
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
  }

  async createBusyPeriod(
    userId: string,
    input: CreateRecurringPeriodInput,
  ) {
    const title = this.validateTitle(input.title);

    validateBusyPeriod({
      ...input,
      isActive: true,
    });

    return this.transaction(async (tx) => {
      return tx.busyPeriod.create({
        data: {
          userId,
          title,
          dayOfWeek: input.dayOfWeek,
          startMinute: input.startMinute,
          endMinute: input.endMinute,
          timezone: input.timezone,
          isActive: true,
        },
      });
    });
  }

  async updateBusyPeriod(
    userId: string,
    periodId: string,
    input: UpdateRecurringPeriodInput,
  ) {
    return this.transaction(async (tx) => {
      const existing =
        await tx.busyPeriod.findFirst({
          where: {
            id: periodId,
            userId,
          },
        });

      if (!existing) {
        throw new NotFoundException(
          'Recurring commitment not found',
        );
      }

      if (!existing.isActive) {
        throw new ConflictException(
          'Inactive commitments cannot be modified',
        );
      }

      const data = {
        title:
          input.title === undefined
            ? existing.title
            : this.validateTitle(input.title),

        dayOfWeek:
          input.dayOfWeek ?? existing.dayOfWeek,

        startMinute:
          input.startMinute ?? existing.startMinute,

        endMinute:
          input.endMinute ?? existing.endMinute,

        timezone:
          input.timezone ?? existing.timezone,
      };

      validateBusyPeriod({
        ...data,
        isActive: true,
      });

      return tx.busyPeriod.update({
        where: {
          id: periodId,
          userId,
        },
        data,
      });
    });
  }

  async deactivateBusyPeriod(
    userId: string,
    periodId: string,
  ) {
    return this.transaction(async (tx) => {
      const existing =
        await tx.busyPeriod.findFirst({
          where: {
            id: periodId,
            userId,
          },
        });

      if (!existing) {
        throw new NotFoundException(
          'Recurring commitment not found',
        );
      }

      if (!existing.isActive) {
        return existing;
      }

      return tx.busyPeriod.update({
        where: {
          id: periodId,
          userId,
        },
        data: {
          isActive: false,
        },
      });
    });
  }

  async getAvailability(
    userId: string,
    startTime: Date,
    endTime: Date,
    minimumDurationMinutes = 1,
  ) {
    validateTimeRange(startTime, endTime);

    return this.prisma.$transaction(
      async (tx) => {
        const input =
          await this.loadAvailability(
            tx,
            userId,
            startTime,
            endTime,
          );

        return this.availability
          .calculateAvailability({
            ...input,
            minimumDurationMinutes,
          });
      },
      {
        isolationLevel: 'RepeatableRead',
        timeout: 15000,
      },
    );
  }

  async checkConflict(
    userId: string,
    startTime: Date,
    endTime: Date,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        const input =
          await this.loadAvailability(
            tx,
            userId,
            startTime,
            endTime,
          );

        return {
          hasConflict:
            this.availability.hasConflict(input),
        };
      },
      {
        isolationLevel: 'RepeatableRead',
        timeout: 15000,
      },
    );
  }
}
