export const AUTH_CONFIG = Object.freeze({
  accessTokenLifetimeSeconds: 15 * 60,
  refreshTokenLifetimeMs: 7 * 24 * 60 * 60 * 1000,
  refreshTokenBytes: 32,
  minimumJwtSecretBytes: 32,
  issuer: 'ai-social-organizer',
  audience: 'ai-social-organizer-api',
  algorithm: 'HS256' as const,
});