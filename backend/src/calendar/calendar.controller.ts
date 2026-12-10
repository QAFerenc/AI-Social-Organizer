import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Query,
  Param,
  Header,
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
  BadRequestException,
} from '@nestjs/common';

import {
  CurrentUser,
} from '../auth/current-user.decorator.js';

import type {
  AuthenticatedUser,
} from '../auth/authenticated-user.js';

import {
  CalendarManagementService,
} from './calendar-management.service.js';

import {
  CalendarRangeDto,
  AvailabilityQueryDto,
  CreateCalendarEventDto,
  UpdateCalendarEventDto,
  CreateBusyPeriodDto,
  UpdateBusyPeriodDto,
} from './dto/calendar.dto.js';

import {
  validateQueryRange,
  validateBusyPeriod,
} from './calendar-time.js';

@Controller('calendar')
export class CalendarController {
  constructor(
    private readonly calendar: CalendarManagementService,
  ) {}

  private parseRange(query: CalendarRangeDto) {
    const startTime = new Date(query.startTime);
    const endTime = new Date(query.endTime);

    validateQueryRange(startTime, endTime);

    return { startTime, endTime };
  }

  private assertNonEmptyUpdate(
    input: object,
  ): void {
    if (
      !Object.values(input).some(
        (value) => value !== undefined,
      )
    ) {
      throw new BadRequestException(
        'At least one field must be provided',
      );
    }
  }

  @Get('events')
  @Header('Cache-Control', 'no-store')
  async listEvents(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: CalendarRangeDto,
  ) {
    const range = this.parseRange(query);

    return this.calendar.listEvents(
      actor.userId,
      range.startTime,
      range.endTime,
    );
  }

  @Get('events/:id')
  @Header('Cache-Control', 'no-store')
  async getEvent(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe())
    eventId: string,
  ) {
    return this.calendar.getEvent(
      actor.userId,
      eventId,
    );
  }

  @Post('events')
  @Header('Cache-Control', 'no-store')
  async createEvent(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() input: CreateCalendarEventDto,
  ) {
    const range = this.parseRange(input);

    return this.calendar.createEvent(
      actor.userId,
      {
        title: input.title,
        description: input.description,
        location: input.location,
        isBusy: input.isBusy,
        ...range,
      },
    );
  }

  @Patch('events/:id')
  @Header('Cache-Control', 'no-store')
  async updateEvent(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe())
    eventId: string,
    @Body() input: UpdateCalendarEventDto,
  ) {
    this.assertNonEmptyUpdate(input);

    const startTime =
      input.startTime === undefined
        ? undefined
        : new Date(input.startTime);

    const endTime =
      input.endTime === undefined
        ? undefined
        : new Date(input.endTime);

    if (startTime && endTime) {
      validateQueryRange(startTime, endTime);
    }

    return this.calendar.updateEvent(
      actor.userId,
      eventId,
      {
        title: input.title,
        description: input.description,
        location: input.location,
        isBusy: input.isBusy,
        startTime,
        endTime,
      },
    );
  }

  @Delete('events/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header('Cache-Control', 'no-store')
  async cancelEvent(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe())
    eventId: string,
  ): Promise<void> {
    await this.calendar.cancelEvent(
      actor.userId,
      eventId,
    );
  }

  @Get('busy-periods')
  @Header('Cache-Control', 'no-store')
  async listBusyPeriods(
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.calendar.listBusyPeriods(
      actor.userId,
    );
  }

  @Post('busy-periods')
  @Header('Cache-Control', 'no-store')
  async createBusyPeriod(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() input: CreateBusyPeriodDto,
  ) {
    validateBusyPeriod({
      dayOfWeek: input.dayOfWeek,
      startMinute: input.startMinute,
      endMinute: input.endMinute,
      timezone: input.timezone,
      isActive: true,
    });

    return this.calendar.createBusyPeriod(
      actor.userId,
      {
        title: input.title,
        dayOfWeek: input.dayOfWeek,
        startMinute: input.startMinute,
        endMinute: input.endMinute,
        timezone: input.timezone,
      },
    );
  }

  @Patch('busy-periods/:id')
  @Header('Cache-Control', 'no-store')
  async updateBusyPeriod(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe())
    periodId: string,
    @Body() input: UpdateBusyPeriodDto,
  ) {
    this.assertNonEmptyUpdate(input);

    if (
      input.startMinute !== undefined &&
      input.endMinute !== undefined &&
      input.startMinute >= input.endMinute
    ) {
      throw new BadRequestException(
        'Invalid recurring busy period',
      );
    }

    return this.calendar.updateBusyPeriod(
      actor.userId,
      periodId,
      {
        title: input.title,
        dayOfWeek: input.dayOfWeek,
        startMinute: input.startMinute,
        endMinute: input.endMinute,
        timezone: input.timezone,
      },
    );
  }

  @Delete('busy-periods/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header('Cache-Control', 'no-store')
  async deactivateBusyPeriod(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe())
    periodId: string,
  ): Promise<void> {
    await this.calendar.deactivateBusyPeriod(
      actor.userId,
      periodId,
    );
  }

  @Get('availability')
  @Header('Cache-Control', 'no-store')
  async getAvailability(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: AvailabilityQueryDto,
  ) {
    const range = this.parseRange(query);

    return this.calendar.getAvailability(
      actor.userId,
      range.startTime,
      range.endTime,
      query.minimumDurationMinutes ?? 1,
    );
  }

  @Get('conflicts')
  @Header('Cache-Control', 'no-store')
  async checkConflict(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: CalendarRangeDto,
  ) {
    const range = this.parseRange(query);

    return this.calendar.checkConflict(
      actor.userId,
      range.startTime,
      range.endTime,
    );
  }
}
