import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service.js';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
  ) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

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
}