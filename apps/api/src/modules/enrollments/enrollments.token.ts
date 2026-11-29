import { createHash, randomBytes } from 'node:crypto';

/**
 * Token byte length: 32 random bytes = 256 bits entropy.
 * Base64URL yields 43 chars (no padding).
 */
export const ENROLLMENT_TOKEN_RANDOM_BYTES = 32;

/**
 * Expected token length after Base64URL encoding (43 chars for 32 bytes).
 */
export const ENROLLMENT_TOKEN_LENGTH = 43;

/**
 * Generates a cryptographically secure opaque enrollment access token.
 * 32 random bytes (256 bits entropy) → Base64URL encoding without padding.
 * The raw token is returned to the client; only its SHA-256 digest is stored.
 */
export function generateEnrollmentToken(): string {
  return randomBytes(ENROLLMENT_TOKEN_RANDOM_BYTES).toString('base64url');
}

/**
 * Computes the SHA-256 digest of a token for Redis storage and lookup.
 * The raw token is never persisted; only this digest is used as the key.
 */
export function computeTokenDigest(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Validates that a string is a well-formed Base64URL token (43 chars, valid alphabet).
 * Used for defense-in-depth on input before digest computation.
 */
export function isValidTokenFormat(token: string): boolean {
  if (typeof token !== 'string') {
    return false;
  }
  // Base64URL: A-Z a-z 0-9 - _ (no padding)
  return new RegExp(`^[A-Za-z0-9_-]{${ENROLLMENT_TOKEN_LENGTH}}$`).test(token);
}

/**
 * Scope constants for enrollment access tokens.
 */
export const ENROLLMENT_SCOPE_PROGRESS = 'enrollment:progress';
export const ENROLLMENT_SCOPE_ADVANCE = 'enrollment:advance';

export type EnrollmentScope = typeof ENROLLMENT_SCOPE_PROGRESS | typeof ENROLLMENT_SCOPE_ADVANCE;

export const ENROLLMENT_SCOPES: readonly EnrollmentScope[] = [
  ENROLLMENT_SCOPE_PROGRESS,
  ENROLLMENT_SCOPE_ADVANCE,
] as const;

/**
 * Maximum token lifetime: 24 hours (absolute, no sliding, no refresh).
 * Per ADR-045: tokenExpiresAt = min(issuedAt + 24h, enrollment.expiresAt)
 */
export const ENROLLMENT_TOKEN_MAX_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Maximum active tokens per enrollment (ADR-047).
 */
export const MAX_ACTIVE_ENROLLMENT_TOKENS = 5;

// NOTE: Lua script definitions live in apps/api/src/shared/redis/redis.service.ts
// where they are registered via ioredis defineCommand(). They are NOT duplicated
// here to avoid drift (SEC-07/SEC-09 from security review).
