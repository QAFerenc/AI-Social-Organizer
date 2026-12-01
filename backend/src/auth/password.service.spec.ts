
import 'reflect-metadata';

import { describe, it, expect, beforeAll } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import * as argon2 from 'argon2';

import {
  PasswordService,
  PASSWORD_CONFIG,
} from './password.service.js';

describe('PasswordService', () => {
  const service = new PasswordService();
  const password = 'ExamplePassword2026!';

  let validHash: string;

  beforeAll(async () => {
    validHash = await service.hashPassword(password);
  }, 30000);

  describe('Password hashing', () => {
    it('UT182 - generates an Argon2id hash', () => {
      expect(validHash.startsWith('$argon2id$')).toBe(true);
    });

    it('UT183 - does not return plaintext', () => {
      expect(validHash).not.toBe(password);
      expect(validHash).not.toContain(password);
    });

    it('UT184 - generates unique hashes for identical passwords', async () => {
      const secondHash = await service.hashPassword(password);
      expect(secondHash).not.toBe(validHash);
    });

    it('UT185 - accepts the minimum password length', async () => {
      const hash = await service.hashPassword('a'.repeat(12));
      expect(hash.startsWith('$argon2id$')).toBe(true);
    });

    it('UT186 - accepts the maximum password length', async () => {
      const hash = await service.hashPassword('a'.repeat(128));
      expect(hash.startsWith('$argon2id$')).toBe(true);
    });

    it('UT187 - rejects passwords shorter than 12 characters', async () => {
      await expect(
        service.hashPassword('a'.repeat(11)),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('UT188 - rejects passwords longer than 128 characters', async () => {
      await expect(
        service.hashPassword('a'.repeat(129)),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('UT189 - rejects an empty password', async () => {
      await expect(
        service.hashPassword(''),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('UT190 - rejects non-string passwords', async () => {
      await expect(
        service.hashPassword(123456 as unknown as string),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('UT191 - supports Unicode passwords', async () => {
      const unicodePassword = 'ÁrvíztűrőTükörfúrógép123!';
      const hash = await service.hashPassword(unicodePassword);

      expect(
        await service.verifyPassword(unicodePassword, hash),
      ).toBe(true);
    });

    it('UT192 - preserves password whitespace', async () => {
      const spacedPassword = '  ExamplePassword2026!  ';
      const hash = await service.hashPassword(spacedPassword);

      expect(
        await service.verifyPassword(spacedPassword, hash),
      ).toBe(true);

      expect(
        await service.verifyPassword(spacedPassword.trim(), hash),
      ).toBe(false);
    });
  });

  describe('Password verification', () => {
    it('UT193 - verifies the correct password', async () => {
      expect(
        await service.verifyPassword(password, validHash),
      ).toBe(true);
    });

    it('UT194 - rejects an incorrect password', async () => {
      expect(
        await service.verifyPassword('WrongPassword2026!', validHash),
      ).toBe(false);
    });

    it('UT195 - treats passwords as case sensitive', async () => {
      expect(
        await service.verifyPassword(password.toLowerCase(), validHash),
      ).toBe(false);
    });

    it('UT196 - rejects an empty password', async () => {
      expect(
        await service.verifyPassword('', validHash),
      ).toBe(false);
    });

    it('UT197 - rejects an oversized password', async () => {
      expect(
        await service.verifyPassword('a'.repeat(129), validHash),
      ).toBe(false);
    });

    it('UT198 - rejects an invalid hash', async () => {
      expect(
        await service.verifyPassword(password, 'invalid-hash'),
      ).toBe(false);
    });

    it('UT199 - rejects a malformed Argon2id hash', async () => {
      expect(
        await service.verifyPassword(password, '$argon2id$invalid'),
      ).toBe(false);
    });

    it('UT200 - rejects an oversized hash', async () => {
      expect(
        await service.verifyPassword(
          password,
          '$argon2id$' + 'a'.repeat(513),
        ),
      ).toBe(false);
    });
  });

  describe('Cryptographic configuration', () => {
    it('UT201 - uses the configured memory, time and parallelism', () => {
      expect(validHash).toContain(
        `m=${PASSWORD_CONFIG.memoryCost},` +
        `t=${PASSWORD_CONFIG.timeCost},` +
        `p=${PASSWORD_CONFIG.parallelism}`,
      );
    });

    it('UT202 - uses Argon2 version 19', () => {
      expect(validHash).toContain('$v=19$');
    });

    it('UT203 - uses a 16-byte salt', () => {
      const salt = validHash.split('$')[4];

      expect(Buffer.from(salt, 'base64').length).toBe(
        PASSWORD_CONFIG.saltLength,
      );
    });

    it('UT204 - uses a 32-byte hash', () => {
      const hash = validHash.split('$')[5];

      expect(Buffer.from(hash, 'base64').length).toBe(
        PASSWORD_CONFIG.hashLength,
      );
    });
  });

  describe('Password rehashing', () => {
    it('UT205 - does not require rehashing current hashes', () => {
      expect(service.needsRehash(validHash)).toBe(false);
    });

    it('UT206 - detects outdated hashing parameters', async () => {
      const outdatedHash = await argon2.hash(password, {
        type: argon2.argon2id,
        memoryCost: 19456,
        timeCost: 2,
        parallelism: 1,
      });

      expect(service.needsRehash(outdatedHash)).toBe(true);
    });
  });
});
