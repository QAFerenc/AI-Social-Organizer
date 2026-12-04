import { Injectable, UnauthorizedException } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { TokenService } from './token.service.js';
import { SessionService } from './session.service.js';
import { PUBLIC_ROUTE } from './public.decorator.js';
import type { AuthenticatedRequest } from './current-user.decorator.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return false;
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    delete request.authUser;
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, [context.getHandler(), context.getClass()]) === true) return true;
    const header = request.headers.authorization;
    const match = typeof header === 'string' && header.length <= 4103
      ? /^Bearer ([^\s,]+)$/i.exec(header) : null;
    if (!match) throw new UnauthorizedException('Authentication required');
    const payload = await this.tokens.verifyAccessToken(match[1]!);
    if (!UUID.test(payload.sub) || !UUID.test(payload.sid)) {
      throw new UnauthorizedException('Invalid access token');
    }
    if (!(await this.sessions.validateSession(payload.sub, payload.sid))) {
      throw new UnauthorizedException('Invalid or expired session');
    }
    request.authUser = Object.freeze({ userId: payload.sub, sessionId: payload.sid });
    return true;
  }
}
