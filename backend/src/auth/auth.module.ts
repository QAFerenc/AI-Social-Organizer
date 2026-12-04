import { MiddlewareConsumer, NestModule, RequestMethod } from '@nestjs/common';
import { AuthRateLimitMiddleware } from './auth-rate-limit.middleware.js';
import { AuthController } from './auth.controller.js';
import { LoginController } from './login.controller.js';
import { EmailVerificationController } from './email-verification.controller.js';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './auth.guard.js';
import { ProfileController } from './profile.controller.js';

import { PrismaModule } from '../prisma/prisma.module.js';
import { UsersModule } from '../users/users.module.js';
import { EmailModule } from '../email/email.module.js';

import { VerificationResendService } from './verification-resend.service.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';
import { EmailVerificationService } from './email-verification.service.js';

import { TokenService } from './token.service.js';
import { SessionService } from './session.service.js';
import { LoginService } from './login.service.js';

@Module({
  imports: [
    PrismaModule,
    UsersModule,
    EmailModule,
  ],

  controllers: [ProfileController, AuthController, LoginController, EmailVerificationController],
  providers: [
    AuthRateLimitMiddleware,
    { provide: APP_GUARD, useClass: AuthGuard },
    AuthService,
    PasswordService,
    EmailVerificationService,
    VerificationResendService,
    TokenService,
    SessionService,
    LoginService,
  ],

  exports: [
    AuthService,
    PasswordService,
    EmailVerificationService,
    VerificationResendService,
    TokenService,
    SessionService,
    LoginService,
  ],
})
export class AuthModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(AuthRateLimitMiddleware).forRoutes(
      ...['register', 'login', 'refresh', 'verify-email', 'resend-verification'].map(path => ({ path: `auth/${path}`, method: RequestMethod.POST })),
    );
  }
}
