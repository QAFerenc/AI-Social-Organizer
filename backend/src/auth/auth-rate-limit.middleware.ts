import { Injectable } from '@nestjs/common';
import type { NestMiddleware } from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';
import { createHmac } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';

const rules: Record<string, { ip: number; account?: number; seconds: number }> = {
  register: { ip: 10, account: 3, seconds: 3600 },
  login: { ip: 30, account: 5, seconds: 900 },
  refresh: { ip: 60, seconds: 900 },
  'verify-email': { ip: 30, seconds: 900 },
  'resend-verification': { ip: 10, account: 5, seconds: 3600 },
};
@Injectable()
export class AuthRateLimitMiddleware implements NestMiddleware {
  private nextCleanup = 0;
  constructor(private readonly db: PrismaService) {}
  private async consume(key: string, limit: number, seconds: number): Promise<boolean> {
    const rows = await this.db.$queryRaw<{ count: number }[]>`
      INSERT INTO "RateLimitCounter" ("key", "count", "expiresAt")
      VALUES (${key}, 1, CURRENT_TIMESTAMP + ${seconds} * interval '1 second')
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN "RateLimitCounter"."expiresAt" <= CURRENT_TIMESTAMP THEN 1 ELSE "RateLimitCounter"."count" + 1 END,
        "expiresAt" = CASE WHEN "RateLimitCounter"."expiresAt" <= CURRENT_TIMESTAMP THEN EXCLUDED."expiresAt" ELSE "RateLimitCounter"."expiresAt" END
      WHERE "RateLimitCounter"."expiresAt" <= CURRENT_TIMESTAMP OR "RateLimitCounter"."count" < ${limit}
      RETURNING "count"`;
    return rows.length === 1;
  }
  async use(req: Request, res: Response, next: NextFunction): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    const route = req.originalUrl.split('?')[0]!.split('/').filter(Boolean).pop()?.toLowerCase() ?? '';
    const rule = Object.hasOwn(rules, route) ? rules[route] : undefined;
    const secret = process.env.JWT_SECRET;
    if (!rule || !secret || Buffer.byteLength(secret) < 32) { res.status(503).json({ message: 'Authentication temporarily unavailable' }); return; }
    const key = (scope: string, value: string) => createHmac('sha256', secret).update(JSON.stringify(['rate-limit', route, scope, value])).digest('hex');
    try {
      if (Date.now() >= this.nextCleanup) {
        this.nextCleanup = Date.now() + 60000;
        await this.db.$executeRaw`DELETE FROM "RateLimitCounter" WHERE "key" IN (SELECT "key" FROM "RateLimitCounter" WHERE "expiresAt" <= CURRENT_TIMESTAMP ORDER BY "expiresAt" LIMIT 500)`;
      }
      let allowed = await this.consume(key('ip', req.ip ?? req.socket.remoteAddress ?? 'unknown'), rule.ip, rule.seconds);
      const email: unknown = req.body?.email;
      if (allowed && rule.account && typeof email === 'string' && email.length <= 254) {
        allowed = await this.consume(key('account', email.trim().toLowerCase()), rule.account, rule.seconds);
      }
      if (!allowed) { res.setHeader('Retry-After', String(rule.seconds)); res.status(429).json({ message: 'Too many requests' }); return; }
    } catch { res.status(503).json({ message: 'Authentication temporarily unavailable' }); return; }
    next();
  }
}
