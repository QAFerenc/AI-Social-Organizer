
import {
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';

import * as nodemailer from 'nodemailer';

import {
  createEmailVerificationMessage,
} from './email-verification.template.js';

interface EmailConfiguration {
  host: string;
  port: number;
  username: string;
  password: string;
  from: string;
  frontendUrl: string;
}

export interface SendEmailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

@Injectable()
export class EmailService {
  private configuration?: EmailConfiguration;

  private transporter?: ReturnType<
    typeof nodemailer.createTransport
  >;

  private loadConfiguration(): EmailConfiguration {
    if (this.configuration) {
      return this.configuration;
    }

    const host = process.env.SMTP_HOST?.trim();
    const port = Number(process.env.SMTP_PORT ?? '587');
    const username = process.env.SMTP_USER?.trim();
    const password = process.env.SMTP_PASSWORD;
    const from = process.env.SMTP_FROM?.trim();
    const frontendUrl = process.env.FRONTEND_URL?.trim();

    if (
      !host ||
      !username ||
      !password ||
      !from ||
      !frontendUrl ||
      ![465, 587].includes(port)
    ) {
      throw new ServiceUnavailableException(
        'Email delivery is not configured',
      );
    }

    let url: URL;

    try {
      url = new URL(frontendUrl);
    } catch {
      throw new ServiceUnavailableException(
        'Email delivery is not configured',
      );
    }

    const isLocalDevelopment =
      process.env.NODE_ENV !== 'production' &&
      ['localhost', '127.0.0.1'].includes(url.hostname);

    if (
      (
        url.protocol !== 'https:' &&
        !(
          isLocalDevelopment &&
          url.protocol === 'http:'
        )
      ) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/'
    ) {
      throw new ServiceUnavailableException(
        'Email delivery is not configured',
      );
    }

    this.configuration = {
      host,
      port,
      username,
      password,
      from,
      frontendUrl: url.origin,
    };

    return this.configuration;
  }

  private getTransporter() {
    if (this.transporter) {
      return this.transporter;
    }

    const config = this.loadConfiguration();

    this.transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.port === 465,
      requireTLS: config.port === 587,

      auth: {
        user: config.username,
        pass: config.password,
      },

      tls: {
        rejectUnauthorized: true,
        minVersion: 'TLSv1.2',
      },

      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,

      disableFileAccess: true,
      disableUrlAccess: true,

      logger: false,
      debug: false,
    });

    return this.transporter;
  }

  async verifyConnection(): Promise<boolean> {
    try {
      await this.getTransporter().verify();
      return true;
    } catch {
      throw new ServiceUnavailableException(
        'Email delivery is temporarily unavailable',
      );
    }
  }

  async sendEmail(
    input: SendEmailInput,
  ): Promise<void> {
    const config = this.loadConfiguration();

    try {
      const result =
        await this.getTransporter().sendMail({
          from: config.from,
          to: input.to,
          subject: input.subject,
          text: input.text,
          html: input.html,
        });

      if (
        result.accepted.length === 0 ||
        result.rejected.length > 0
      ) {
        throw new Error('Recipient rejected');
      }
    } catch {
      throw new ServiceUnavailableException(
        'Email delivery is temporarily unavailable',
      );
    }
  }

  createVerificationUrl(token: string): string {
    if (!/^[a-f0-9]{64}$/.test(token)) {
      throw new Error(
        'Invalid verification token format',
      );
    }

    const config = this.loadConfiguration();

    const url = new URL(
      '/verify-email',
      config.frontendUrl,
    );

    url.hash = new URLSearchParams({
      token,
    }).toString();

    return url.toString();
  }

  async sendVerificationEmail(
    email: string,
    token: string,
    expiresAt: Date,
  ): Promise<void> {
    const verificationUrl =
      this.createVerificationUrl(token);

    const message =
      createEmailVerificationMessage(
        verificationUrl,
        expiresAt,
      );

    await this.sendEmail({
      to: email,
      ...message,
    });
  }
}
