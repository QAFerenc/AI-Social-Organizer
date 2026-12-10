import {
  IsString,
  IsBoolean,
  IsInt,
  IsIn,
  IsISO8601,
  IsTimeZone,
  MaxLength,
  MinLength,
  Min,
  Max,
  Matches,
  ValidateIf,
} from 'class-validator';

import { Transform } from 'class-transformer';

import {
  DAYS_OF_WEEK,
} from '../calendar-time.js';

import type {
  Weekday,
} from '../calendar-time.js';

const TIMESTAMP =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

export class CalendarRangeDto {
  @IsString()
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(TIMESTAMP)
  startTime!: string;

  @IsString()
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(TIMESTAMP)
  endTime!: string;
}

export class AvailabilityQueryDto
  extends CalendarRangeDto {
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) =>
    typeof value === 'string' &&
    /^\d+$/.test(value)
      ? Number(value)
      : value,
  )
  @IsInt()
  @Min(1)
  @Max(44640)
  minimumDurationMinutes?: number;
}

export class CreateCalendarEventDto
  extends CalendarRangeDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @Matches(/\S/)
  title!: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(4000)
  description?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(500)
  location?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  isBusy?: boolean;
}

export class UpdateCalendarEventDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @Matches(/\S/)
  title?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(4000)
  description?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(500)
  location?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(TIMESTAMP)
  startTime?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(TIMESTAMP)
  endTime?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  isBusy?: boolean;
}

export class CreateBusyPeriodDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @Matches(/\S/)
  title!: string;

  @IsIn([...DAYS_OF_WEEK])
  dayOfWeek!: Weekday;

  @IsInt()
  @Min(0)
  @Max(1439)
  startMinute!: number;

  @IsInt()
  @Min(1)
  @Max(1440)
  endMinute!: number;

  @IsString()
  @MaxLength(100)
  @IsTimeZone()
  timezone!: string;
}

export class UpdateBusyPeriodDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @Matches(/\S/)
  title?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsIn([...DAYS_OF_WEEK])
  dayOfWeek?: Weekday;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(1439)
  startMinute?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(1440)
  endMinute?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(100)
  @IsTimeZone()
  timezone?: string;
}
