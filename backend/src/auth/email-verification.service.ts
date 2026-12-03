import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';

import { randomBytes, createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';

export const EMAIL_VERIFICATION_CONFIG = Object.freeze({
  tokenBytes: 32,
  tokenLifetimeMs: 24 * 60 * 60 * 1000,
  resendCooldownMs: 60 * 1000,
  rateLimitWindowMs: 60 * 60 * 1000,
  maximumTokensPerHour: 5,
});

export interface IssuedVerificationToken {
  token: string;
  email: string;
  expiresAt: Date;
}

export function createVerificationToken() {
  const token = randomBytes(EMAIL_VERIFICATION_CONFIG.tokenBytes).toString('hex');
  const tokenHash = createHash('sha256').update(token, 'utf8').digest('hex');
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + EMAIL_VERIFICATION_CONFIG.tokenLifetimeMs);
  return { token, tokenHash, createdAt, expiresAt };
}

@Injectable()
export class EmailVerificationService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  generateToken(): string {
    return randomBytes(
      EMAIL_VERIFICATION_CONFIG.tokenBytes,
    ).toString('hex');
  }

  hashToken(token: string): string {
    return createHash('sha256')
      .update(token, 'utf8')
      .digest('hex');
  }

  isValidTokenFormat(token: unknown): token is string {
    return (
      typeof token === 'string' &&
      /^[a-f0-9]{64}$/.test(token)
    );
  }

  private isTransactionConflict(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2034'
    );
  }

  async issueToken(
    userId: string,
  ): Promise<IssuedVerificationToken> {
    const token = this.generateToken();
    const tokenHash = this.hashToken(token);

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const now = new Date();

          const user = await tx.user.findUnique({
            where: { id: userId },
            select: {
              id: true,
              email: true,
              emailVerified: true,
              isActive: true,
            },
          });

          if (!user || !user.isActive) {
            throw new NotFoundException(
              'Account not available',
            );
          }

          if (user.emailVerified) {
            throw new ConflictException(
              'Email is already verified',
            );
          }

          const latestToken =
            await tx.emailVerificationToken.findFirst({
              where: { userId },
              orderBy: { createdAt: 'desc' },
              select: { createdAt: true },
            });

          if (
            latestToken &&
            now.getTime() -
              latestToken.createdAt.getTime() <
              EMAIL_VERIFICATION_CONFIG.resendCooldownMs
          ) {
            throw new HttpException(
              'Please wait before requesting another token',
              HttpStatus.TOO_MANY_REQUESTS,
            );
          }

          const windowStart = new Date(
            now.getTime() -
              EMAIL_VERIFICATION_CONFIG.rateLimitWindowMs,
          );

          const recentTokenCount =
            await tx.emailVerificationToken.count({
              where: {
                userId,
                createdAt: {
                  gte: windowStart,
                },
              },
            });

          if (
            recentTokenCount >=
            EMAIL_VERIFICATION_CONFIG.maximumTokensPerHour
          ) {
            throw new HttpException(
              'Verification request limit exceeded',
              HttpStatus.TOO_MANY_REQUESTS,
            );
          }

          const expiresAt = new Date(
            now.getTime() +
              EMAIL_VERIFICATION_CONFIG.tokenLifetimeMs,
          );

          await tx.emailVerificationToken.updateMany({
            where: {
              userId,
              consumedAt: null,
              revokedAt: null,
            },
            data: {
              revokedAt: now,
            },
          });

          await tx.emailVerificationToken.create({
            data: {
              userId,
              email: user.email,
              tokenHash,
              createdAt: now,
              expiresAt,
            },
          });

          return {
            token,
            email: user.email,
            expiresAt,
          };
        },
        {
          isolationLevel: 'Serializable',
        },
      );
    } catch (error) {
      if (this.isTransactionConflict(error)) {
        throw new ConflictException(
          'Concurrent verification request. Please retry.',
        );
      }

      throw error;
    }
  }

  async verifyToken(
    token: string,
  ): Promise<{ emailVerified: true }> {
    if (!this.isValidTokenFormat(token)) {
      throw new BadRequestException(
        'Invalid or expired verification token',
      );
    }

    const tokenHash = this.hashToken(token);

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const now = new Date();

          const record =
            await tx.emailVerificationToken.findUnique({
              where: { tokenHash },
              include: {
                user: {
                  select: {
                    id: true,
                    email: true,
                    emailVerified: true,
                    isActive: true,
                  },
                },
              },
            });

          if (
            !record ||
            record.consumedAt !== null ||
            record.revokedAt !== null ||
            record.expiresAt <= now ||
            !record.user.isActive ||
            record.user.emailVerified ||
            record.email !== record.user.email
          ) {
            throw new BadRequestException(
              'Invalid or expired verification token',
            );
          }

          const consumed =
            await tx.emailVerificationToken.updateMany({
              where: {
                id: record.id,
                consumedAt: null,
                revokedAt: null,
                expiresAt: { gt: now },
              },
              data: {
                consumedAt: now,
              },
            });

          if (consumed.count !== 1) {
            throw new BadRequestException(
              'Invalid or expired verification token',
            );
          }

          const updated = await tx.user.updateMany({
            where: {
              id: record.userId,
              email: record.email,
              emailVerified: false,
              isActive: true,
            },
            data: {
              emailVerified: true,
            },
          });

          if (updated.count !== 1) {
            throw new BadRequestException(
              'Invalid or expired verification token',
            );
          }

          await tx.emailVerificationToken.updateMany({
            where: {
              userId: record.userId,
              id: { not: record.id },
              consumedAt: null,
              revokedAt: null,
            },
            data: {
              revokedAt: now,
            },
          });

          return {
            emailVerified: true as const,
          };
        },
        {
          isolationLevel: 'Serializable',
        },
      );
    } catch (error) {
      if (this.isTransactionConflict(error)) {
        throw new ConflictException(
          'Concurrent verification request. Please retry.',
        );
      }

      throw error;
    }
  }
}
