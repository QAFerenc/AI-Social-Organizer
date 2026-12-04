import { Controller, Get, Header, NotFoundException } from '@nestjs/common';
import { UsersService } from '../users/users.service.js';
import { CurrentUser } from './current-user.decorator.js';
import type { AuthenticatedUser } from './authenticated-user.js';

@Controller('auth')
export class ProfileController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  @Header('Cache-Control', 'no-store')
  async me(@CurrentUser() actor: AuthenticatedUser) {
    const user = await this.users.findById(actor.userId);
    if (!user || !user.isActive || !user.emailVerified) throw new NotFoundException('Account unavailable');
    return { id: user.id, email: user.email, firstName: user.firstName,
      lastName: user.lastName, timezone: user.timezone, emailVerified: user.emailVerified };
  }
}
