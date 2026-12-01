
import {
  Injectable,
  ConflictException,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';

import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { UsersService } from '../users/users.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { PasswordService } from './password.service.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly passwordService: PasswordService,
  ) {}

  async register(input: RegisterDto) {
    const data = plainToInstance(RegisterDto, input);

    const errors = await validate(data, {
      whitelist: true,
      forbidNonWhitelisted: true,
      validationError: {
        target: false,
        value: false,
      },
    });

    if (errors.length > 0) {
      throw new BadRequestException(
        'Invalid registration data',
      );
    }

    const existingUser =
      await this.usersService.findByEmail(data.email);

    if (existingUser) {
      throw new ConflictException(
        'An account with this email already exists',
      );
    }

    const passwordHash =
      await this.hashPassword(data.password);

    try {
      return await this.usersService.create({
        email: data.email,
        passwordHash,
        firstName: data.firstName,
        lastName: data.lastName,
        timezone: data.timezone ?? 'UTC',
        emailVerified: false,
        isActive: true,
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'An account with this email already exists',
        );
      }

      throw error;
    }
  }

  private async hashPassword(
    password: string,
  ): Promise<string> {
    try {
      return await this.passwordService.hashPassword(
        password,
      );
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }

      throw new ServiceUnavailableException(
        'Secure password processing is temporarily unavailable',
      );
    }
  }
}
