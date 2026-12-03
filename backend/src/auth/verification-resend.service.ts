import { Injectable, HttpException, HttpStatus, ServiceUnavailableException } from '@nestjs/common';
import { UsersService } from '../users/users.service.js';
import { EmailService } from '../email/email.service.js';
import { EmailVerificationService } from './email-verification.service.js';

@Injectable()
export class VerificationResendService {
  constructor(private readonly users: UsersService, private readonly verification: EmailVerificationService, private readonly email: EmailService) {}

  async resend(email: string): Promise<{ message: string }> {
    const response = { message: 'If an eligible account exists, a verification email may be sent.' };
    const user = await this.users.findByEmail(email);
    if (!user || !user.isActive || user.emailVerified) return response;
    try {
      const issued = await this.verification.issueToken(user.id);
      await this.email.sendVerificationEmail(issued.email, issued.token, issued.expiresAt);
    } catch (error) {
      if (error instanceof ServiceUnavailableException) return response;
      if (error instanceof HttpException && [HttpStatus.NOT_FOUND, HttpStatus.CONFLICT, HttpStatus.TOO_MANY_REQUESTS].includes(error.getStatus())) return response;
      throw error;
    }
    return response;
  }
}
