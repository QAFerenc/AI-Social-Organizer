import {
  Injectable,
  UnauthorizedException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomBytes, createHash } from 'node:crypto';
import { AUTH_CONFIG } from './auth.config.js';

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  type: 'access';
}

@Injectable()
export class TokenService {
  private readonly jwtService = new JwtService();

  private getSecret(): string {
    const secret = process.env.JWT_SECRET;

    if (
      !secret ||
      Buffer.byteLength(secret, 'utf8') <
        AUTH_CONFIG.minimumJwtSecretBytes
    ) {
      throw new ServiceUnavailableException(
        'Authentication is not configured',
      );
    }

    return secret;
  }

  generateRefreshToken(): string {
    return randomBytes(
      AUTH_CONFIG.refreshTokenBytes,
    ).toString('hex');
  }

  isValidRefreshToken(token: unknown): token is string {
    return (
      typeof token === 'string' &&
      /^[a-f0-9]{64}$/.test(token)
    );
  }

  hashRefreshToken(token: string): string {
    if (!this.isValidRefreshToken(token)) {
      throw new UnauthorizedException('Invalid session');
    }

    return createHash('sha256')
      .update(token, 'utf8')
      .digest('hex');
  }

  async createAccessToken(
    userId: string,
    sessionId: string,
  ): Promise<string> {
    const payload: AccessTokenPayload = {
      sub: userId,
      sid: sessionId,
      type: 'access',
    };

    return this.jwtService.signAsync(payload, {
      secret: this.getSecret(),
      algorithm: AUTH_CONFIG.algorithm,
      expiresIn: AUTH_CONFIG.accessTokenLifetimeSeconds,
      issuer: AUTH_CONFIG.issuer,
      audience: AUTH_CONFIG.audience,
    });
  }

  async verifyAccessToken(
    token: string,
  ): Promise<AccessTokenPayload> {
    const secret = this.getSecret();

    try {
      if (
        typeof token !== 'string' ||
        token.length === 0 ||
        token.length > 4096
      ) {
        throw new Error('Invalid token');
      }

      const payload =
        await this.jwtService.verifyAsync<
          AccessTokenPayload & { exp?: number }
        >(token, {
          secret,
          algorithms: [AUTH_CONFIG.algorithm],
          issuer: AUTH_CONFIG.issuer,
          audience: AUTH_CONFIG.audience,
        });

      if (
        payload.type !== 'access' ||
        typeof payload.sub !== 'string' ||
        typeof payload.sid !== 'string' ||
        !payload.sub ||
        !payload.sid ||
        !Number.isInteger(payload.exp)
      ) {
        throw new Error('Invalid token payload');
      }

      return {
        sub: payload.sub,
        sid: payload.sid,
        type: 'access',
      };
    } catch {
      throw new UnauthorizedException(
        'Invalid or expired access token',
      );
    }
  }
}