
import { Module } from '@nestjs/common';

import { UsersModule } from '../users/users.module.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';

@Module({
  imports: [UsersModule],
  providers: [
    AuthService,
    PasswordService,
  ],
  exports: [
    AuthService,
    PasswordService,
  ],
})
export class AuthModule {}
