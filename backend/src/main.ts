import helmet from 'helmet';
import type { Request, Response, NextFunction } from 'express';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  const origin = process.env.FRONTEND_URL ?? 'http://localhost:5173';
  const parsed = new URL(origin);
  if (parsed.origin !== origin || (process.env.NODE_ENV === 'production' && (!process.env.FRONTEND_URL || parsed.protocol !== 'https:'))) {
    throw new Error('Invalid FRONTEND_URL');
  }
  app.use(helmet());
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (/^\/(?:auth|calendar)(?:\/|$)/i.test(req.path)) res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.enableCors({
    origin:
      process.env.FRONTEND_URL ??
      'http://localhost:5173',
    credentials: true,
    methods: [
      'GET',
      'POST',
      'PUT',
      'PATCH',
      'DELETE',
      'OPTIONS',
    ],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
    ],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: false,
      },
      validationError: {
        target: false,
        value: false,
      },
    }),
  );

  await app.listen(3000);
}

void bootstrap();
