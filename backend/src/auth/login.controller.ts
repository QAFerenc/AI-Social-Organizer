import { Public } from './public.decorator.js';
import {
  Controller,
  Post,
  Body,
  Headers,
  Res,
  Header,
  HttpCode,
  HttpStatus,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';

import type {
  Response,
  CookieOptions,
} from 'express';

import { LoginService } from './login.service.js';
import { LoginDto } from './dto/login.dto.js';
import type {
  AuthenticationTokens,
} from './session.service.js';

const REFRESH_COOKIE = 'aso_refresh_token';

@Controller('auth')
export class LoginController {
  constructor(
    private readonly loginService: LoginService,
  ) {}

  private cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/auth',
    };
  }

  private validateOrigin(origin?: string): void {
    const allowedOrigin =
      process.env.FRONTEND_URL ??
      'http://localhost:5173';

    if (origin !== allowedOrigin) {
      throw new ForbiddenException(
        'Invalid request origin',
      );
    }
  }

  private readRefreshToken(
    cookieHeader?: string,
  ): string {
    if (
      typeof cookieHeader !== 'string' ||
      cookieHeader.length > 8192
    ) {
      throw new UnauthorizedException(
        'Invalid or expired session',
      );
    }

    const matches = cookieHeader
      .split(';')
      .map((part) => part.trim())
      .filter((part) =>
        part.startsWith(`${REFRESH_COOKIE}=`),
      );

    if (matches.length !== 1) {
      throw new UnauthorizedException(
        'Invalid or expired session',
      );
    }

    const token = matches[0].slice(
      REFRESH_COOKIE.length + 1,
    );

    if (!/^[a-f0-9]{64}$/.test(token)) {
      throw new UnauthorizedException(
        'Invalid or expired session',
      );
    }

    return token;
  }

  private readAccessToken(
    authorization?: string,
  ): string {
    if (
      typeof authorization !== 'string' ||
      authorization.length > 4103
    ) {
      throw new UnauthorizedException(
        'Invalid authorization header',
      );
    }

    const match =
      /^Bearer ([^\s]+)$/i.exec(authorization);

    if (!match) {
      throw new UnauthorizedException(
        'Invalid authorization header',
      );
    }

    return match[1];
  }

  private sendTokens(
    response: Response,
    tokens: AuthenticationTokens,
  ) {
    response.cookie(
      REFRESH_COOKIE,
      tokens.refreshToken,
      {
        ...this.cookieOptions(),
        expires: tokens.refreshExpiresAt,
      },
    );

    return {
      accessToken: tokens.accessToken,
      tokenType: 'Bearer',
      expiresIn: tokens.expiresIn,
    };
  }

  @Header('Cache-Control', 'no-store')
  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Headers('origin') origin: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.validateOrigin(origin);

    const tokens =
      await this.loginService.login(dto);

    return this.sendTokens(response, tokens);
  }

  @Header('Cache-Control', 'no-store')
  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Headers('cookie') cookie: string | undefined,
    @Headers('origin') origin: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.validateOrigin(origin);

    const refreshToken =
      this.readRefreshToken(cookie);

    const tokens =
      await this.loginService.refresh(refreshToken);

    return this.sendTokens(response, tokens);
  }

  @Header('Cache-Control', 'no-store')
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Headers('authorization')
    authorization: string | undefined,
    @Headers('origin') origin: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    this.validateOrigin(origin);

    await this.loginService.logout(
      this.readAccessToken(authorization),
    );

    response.clearCookie(
      REFRESH_COOKIE,
      this.cookieOptions(),
    );
  }

  @Header('Cache-Control', 'no-store')
  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logoutAll(
    @Headers('authorization')
    authorization: string | undefined,
    @Headers('origin') origin: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    this.validateOrigin(origin);

    await this.loginService.logoutAll(
      this.readAccessToken(authorization),
    );

    response.clearCookie(
      REFRESH_COOKIE,
      this.cookieOptions(),
    );
  }
}
