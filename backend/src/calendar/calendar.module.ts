import { Module } from '@nestjs/common';

import {
  CalendarService,
} from './calendar.service.js';

import {
  AvailabilityService,
} from './availability.service.js';

import {
  CalendarManagementService,
} from './calendar-management.service.js';

import {
  CalendarController,
} from './calendar.controller.js';

@Module({
  controllers: [
    CalendarController,
  ],
  providers: [
    CalendarService,
    AvailabilityService,
    CalendarManagementService,
  ],
  exports: [
    CalendarService,
    AvailabilityService,
    CalendarManagementService,
  ],
})
export class CalendarModule {}
