import { ServiceUnavailableException } from '@nestjs/common';
import {
  Injectable,
  BadRequestException,
} from '@nestjs/common';

import * as argon2 from 'argon2';
import { randomBytes } from 'node:crypto';

export const PASSWORD_CONFIG = Object.freeze({
  minimumLength: 12,
  maximumLength: 128,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
  hashLength: 32,
  saltLength: 16,
  version: 0x13,
});

@Injectable()
export class PasswordService {
  private static active = 0;
  private async bounded<T>(work: () => Promise<T>): Promise<T> {
    if (PasswordService.active >= 2) throw new ServiceUnavailableException('Secure password processing is temporarily unavailable');
    PasswordService.active++;
    try { return await work(); } finally { PasswordService.active--; }
  }
  private readonly options = {
    type: argon2.argon2id,
    memoryCost: PASSWORD_CONFIG.memoryCost,
    timeCost: PASSWORD_CONFIG.timeCost,
    parallelism: PASSWORD_CONFIG.parallelism,
    hashLength: PASSWORD_CONFIG.hashLength,
    version: PASSWORD_CONFIG.version,
  } as const;

  private validatePassword(password: string): void {
    if (typeof password !== 'string') {
      throw new BadRequestException(
        'Password must be a string',
      );
    }

    const length = Array.from(password).length;

    if (
      length < PASSWORD_CONFIG.minimumLength ||
      length > PASSWORD_CONFIG.maximumLength
    ) {
      throw new BadRequestException(
        'Password must contain between 12 and 128 characters',
      );
    }
  }

  async hashPassword(password: string): Promise<string> {
    this.validatePassword(password);

    return this.bounded(() => argon2.hash(password, {
      ...this.options,
      salt: randomBytes(PASSWORD_CONFIG.saltLength),
    }));
  }

  async verifyPassword(
    password: string,
    passwordHash: string,
  ): Promise<boolean> {
    if (
      typeof password !== 'string' ||
      typeof passwordHash !== 'string' ||
      password.length === 0 ||
      Array.from(password).length >
        PASSWORD_CONFIG.maximumLength ||
      passwordHash.length > 512 ||
      !passwordHash.startsWith('$argon2id$')
    ) {
      return false;
    }

    try {
      return await this.bounded(() => argon2.verify(passwordHash, password));
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      return false;
    }
  }

  needsRehash(passwordHash: string): boolean {
    if (
      typeof passwordHash !== 'string' ||
      passwordHash.length > 512 ||
      !passwordHash.startsWith('$argon2id$')
    ) {
      return true;
    }

    try {
      return argon2.needsRehash(
        passwordHash,
        this.options,
      );
    } catch {
      return true;
    }
  }
}
