import {
  Injectable,
  BadRequestException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';

@Injectable()
export class CalendarService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  async createEvent(
    data: Prisma.CalendarEventUncheckedCreateInput,
  ) {
    const start = new Date(data.startTime);
    const end = new Date(data.endTime);

    if (
      !Number.isFinite(start.getTime()) ||
      !Number.isFinite(end.getTime()) ||
      start >= end
    ) {
      throw new BadRequestException(
        'Invalid event time range',
      );
    }

    return this.prisma.calendarEvent.create({
      data,
    });
  }

  async findEvents(userId: string) {
    return this.prisma.calendarEvent.findMany({
      where: { userId },
      orderBy: {
        startTime: 'asc',
      },
    });
  }

  async findEvent(userId: string, eventId: string) {
    return this.prisma.calendarEvent.findFirst({
      where: {
        id: eventId,
        userId,
      },
    });
  }

  async cancelEvent(userId: string, eventId: string) {
    return this.prisma.calendarEvent.update({
      where: {
        id: eventId,
        userId,
      },
      data: {
        status: 'CANCELLED',
      },
    });
  }

  async createBusyPeriod(
    data: Prisma.BusyPeriodUncheckedCreateInput,
  ) {
    if (
      !Number.isInteger(data.startMinute) ||
      !Number.isInteger(data.endMinute) ||
      data.startMinute < 0 ||
      data.endMinute > 1440 ||
      data.startMinute >= data.endMinute
    ) {
      throw new BadRequestException(
        'Invalid busy period time range',
      );
    }

    return this.prisma.busyPeriod.create({
      data,
    });
  }

  async findBusyPeriods(userId: string) {
    return this.prisma.busyPeriod.findMany({
      where: {
        userId,
        isActive: true,
      },
      orderBy: [
        { dayOfWeek: 'asc' },
        { startMinute: 'asc' },
      ],
    });
  }

  async deactivateBusyPeriod(
    userId: string,
    busyPeriodId: string,
  ) {
    return this.prisma.busyPeriod.update({
      where: {
        id: busyPeriodId,
        userId,
      },
      data: {
        isActive: false,
      },
    });
  }
}