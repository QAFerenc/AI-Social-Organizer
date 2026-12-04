import { Public } from './public.decorator.js';
import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { EmailVerificationService } from './email-verification.service.js';
import { VerificationResendService } from './verification-resend.service.js';
import { VerifyEmailDto, ResendVerificationDto } from './dto/email-verification.dto.js';

@Controller('auth')
export class EmailVerificationController {
  constructor(private readonly verification: EmailVerificationService, private readonly resendService: VerificationResendService) {}

  @Public()
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  verify(@Body() input: VerifyEmailDto) {
    return this.verification.verifyToken(input.token);
  }

  @Public()
  @Post('resend-verification')
  @HttpCode(HttpStatus.ACCEPTED)
  resend(@Body() input: ResendVerificationDto) {
    return this.resendService.resend(input.email);
  }
}
