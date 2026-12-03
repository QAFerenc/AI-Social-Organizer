import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module.js';
import { UsersModule } from '../users/users.module.js';
import { EmailModule } from '../email/email.module.js';

import { VerificationResendService } from './verification-resend.service.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';
import { EmailVerificationService } from './email-verification.service.js';

@Module({
  imports: [
    PrismaModule,
    UsersModule,
    EmailModule,
  ],

  providers: [
    AuthService,
    PasswordService,
    EmailVerificationService,
    VerificationResendService,
  ],

  exports: [
    AuthService,
    PasswordService,
    EmailVerificationService,
    VerificationResendService,
  ],
})
export class AuthModule {}
