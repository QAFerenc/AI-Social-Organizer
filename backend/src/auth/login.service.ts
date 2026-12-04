import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { randomBytes } from 'node:crypto';

import { PrismaService } from '../prisma/prisma.service.js';
import { PasswordService } from './password.service.js';
import { SessionService } from './session.service.js';
import { TokenService } from './token.service.js';
import { LoginDto } from './dto/login.dto.js';

@Injectable()
export class LoginService {
  private dummyHashPromise?: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwordService: PasswordService,
    private readonly sessionService: SessionService,
    private readonly tokenService: TokenService,
  ) {}

  private getDummyHash(): Promise<string> {
    if (!this.dummyHashPromise) {
      this.dummyHashPromise = this.passwordService
        .hashPassword(randomBytes(32).toString('hex'))
        .catch((error: unknown) => {
          this.dummyHashPromise = undefined;
          throw error;
        });
    }

    return this.dummyHashPromise;
  }

  async login(input: LoginDto) {
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input)
    ) {
      throw new BadRequestException('Invalid login data');
    }

    const data = plainToInstance(LoginDto, input);

    const errors = await validate(data, {
      whitelist: true,
      forbidNonWhitelisted: true,
      validationError: {
        target: false,
        value: false,
      },
    });

    if (errors.length > 0) {
      throw new BadRequestException('Invalid login data');
    }

    const dummyHash = await this.getDummyHash();

    const user = await this.prisma.user.findUnique({
      where: {
        email: data.email,
      },
      select: {
        id: true,
        passwordHash: true,
        isActive: true,
        emailVerified: true,
      },
    });

    const passwordValid =
      await this.passwordService.verifyPassword(
        data.password,
        user?.passwordHash ?? dummyHash,
      );

    if (
      !user ||
      !passwordValid ||
      !user.isActive ||
      !user.emailVerified
    ) {
      throw new UnauthorizedException(
        'Invalid email or password',
      );
    }

    return this.sessionService.createSession(user.id);
  }

  async refresh(refreshToken: string) {
    return this.sessionService.refreshSession(
      refreshToken,
    );
  }

  private async authenticate(accessToken: string) {
    const payload =
      await this.tokenService.verifyAccessToken(
        accessToken,
      );

    const valid =
      await this.sessionService.validateSession(
        payload.sub,
        payload.sid,
      );

    if (!valid) {
      throw new UnauthorizedException(
        'Invalid or expired session',
      );
    }

    return payload;
  }

  async logout(accessToken: string): Promise<void> {
    const payload =
      await this.authenticate(accessToken);

    await this.sessionService.revokeSession(
      payload.sub,
      payload.sid,
    );
  }

  async logoutAll(accessToken: string): Promise<void> {
    const payload =
      await this.authenticate(accessToken);

    await this.sessionService.revokeAllSessions(
      payload.sub,
    );
  }
}