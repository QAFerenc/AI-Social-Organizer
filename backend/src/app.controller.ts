import { Controller, Get } from '@nestjs/common';
import { Public } from './auth/public.decorator.js';
import { AppService } from './app.service.js';
import { PrismaService } from './prisma/prisma.service.js';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    private readonly prisma: PrismaService,
  ) {}

  @Public()
  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Public()
  @Get('health')
  getHealth() {
    return {
      status: 'UP',
      application: 'AI Social Organizer',
      version: '1.0.0',
      backend: 'NestJS',
      timestamp: new Date().toISOString(),
    };
  }

  @Public()
  @Get('health/database')
  async getDatabaseHealth() {
    await this.prisma.$queryRaw`SELECT 1`;

    return {
      status: 'UP',
      database: 'PostgreSQL',
      provider: 'Neon',
      orm: 'Prisma',
      timestamp: new Date().toISOString(),
    };
  }
}
