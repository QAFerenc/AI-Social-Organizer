import {
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { TokenService } from './token.service.js';
import { AUTH_CONFIG } from './auth.config.js';

export interface AuthenticationTokens {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
  expiresIn: number;
  refreshExpiresAt: Date;
}

@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokenService: TokenService,
  ) {}

  private isTransactionConflict(
    error: unknown,
  ): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2034'
    );
  }

  async createSession(
    userId: string,
  ): Promise<AuthenticationTokens> {
    const sessionId = randomUUID();

    const refreshToken =
      this.tokenService.generateRefreshToken();

    const refreshTokenHash =
      this.tokenService.hashRefreshToken(refreshToken);

    const now = new Date();

    const expiresAt = new Date(
      now.getTime() +
        AUTH_CONFIG.refreshTokenLifetimeMs,
    );

    const accessToken =
      await this.tokenService.createAccessToken(
        userId,
        sessionId,
      );

    await this.prisma.$transaction(
      async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: {
            id: true,
            isActive: true,
            emailVerified: true,
          },
        });

        if (
          !user ||
          !user.isActive ||
          !user.emailVerified
        ) {
          throw new UnauthorizedException(
            'Invalid account',
          );
        }

        await tx.authSession.create({
          data: {
            id: sessionId,
            userId,
            refreshTokenHash,
            expiresAt,
            lastUsedAt: now,
          },
        });
      },
      { isolationLevel: 'Serializable' },
    );

    return {
      accessToken,
      refreshToken,
      sessionId,
      expiresIn:
        AUTH_CONFIG.accessTokenLifetimeSeconds,
      refreshExpiresAt: expiresAt,
    };
  }

  async refreshSession(
    refreshToken: string,
  ): Promise<AuthenticationTokens> {
    const currentHash =
      this.tokenService.hashRefreshToken(refreshToken);

    const newRefreshToken =
      this.tokenService.generateRefreshToken();

    const newRefreshTokenHash =
      this.tokenService.hashRefreshToken(
        newRefreshToken,
      );

    // Retry serialization conflicts so a concurrent replay is checked against
    // committed token history, rather than silently ignored.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const result = await this.prisma.$transaction(async (tx) => {
          const now = new Date();
          const session = await tx.authSession.findUnique({
            where: { refreshTokenHash: currentHash },
            include: { user: { select: { id: true, isActive: true, emailVerified: true } } },
          });
          if (!session) {
            const consumed = await tx.consumedRefreshToken.findUnique({
              where: { tokenHash: currentHash }, select: { sessionId: true },
            });
            if (consumed) {
              await tx.authSession.updateMany({
                where: { id: consumed.sessionId, revokedAt: null, expiresAt: { gt: now } },
                data: { revokedAt: now },
              });
            }
            // Return normally so revocation commits before HTTP 401.
            return null;
          }
          if (session.revokedAt !== null || session.expiresAt <= now ||
              !session.user.isActive || !session.user.emailVerified) {
            return null;
          }
          const accessToken = await this.tokenService.createAccessToken(session.userId, session.id);
          const updated = await tx.authSession.updateMany({
            where: { id: session.id, refreshTokenHash: currentHash, revokedAt: null, expiresAt: { gt: now } },
            data: { refreshTokenHash: newRefreshTokenHash, lastUsedAt: now },
          });
          if (updated.count !== 1) return null;
          await tx.consumedRefreshToken.create({
            data: { sessionId: session.id, tokenHash: currentHash, consumedAt: now },
          });
          return { accessToken, refreshToken: newRefreshToken, sessionId: session.id,
            expiresIn: AUTH_CONFIG.accessTokenLifetimeSeconds, refreshExpiresAt: session.expiresAt };
        }, { isolationLevel: 'Serializable' });
        if (!result) throw new UnauthorizedException('Invalid or expired session');
        return result;
      } catch (error) {
        if (!this.isTransactionConflict(error)) throw error;
        if (attempt === 2) throw new UnauthorizedException('Invalid or expired session');
      }
    }
    throw new UnauthorizedException('Invalid or expired session');
  }

  async validateSession(
    userId: string,
    sessionId: string,
  ): Promise<boolean> {
    const session =
      await this.prisma.authSession.findFirst({
        where: {
          id: sessionId,
          userId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
          user: {
            isActive: true,
            emailVerified: true,
          },
        },
        select: { id: true },
      });

    return session !== null;
  }

  async revokeSession(
    userId: string,
    sessionId: string,
  ): Promise<void> {
    await this.prisma.authSession.updateMany({
      where: {
        id: sessionId,
        userId,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });
  }

  async revokeAllSessions(
    userId: string,
  ): Promise<number> {
    const result =
      await this.prisma.authSession.updateMany({
        where: {
          userId,
          revokedAt: null,
        },
        data: {
          revokedAt: new Date(),
        },
      });

    return result.count;
  }
}
