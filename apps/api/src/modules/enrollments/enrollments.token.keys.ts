import { buildRedisKey } from '#redis/redis-keys.js';

/**
 * Redis key for an enrollment access token record:
 * `neo-bank:enrollments:token:<sha256hex>`
 * The identifier is the SHA-256 digest of the raw token.
 */
export function enrollmentTokenKey(tokenDigest: string): string {
  return buildRedisKey({
    module: 'enrollments',
    feature: 'token',
    resource: 'record',
    identifier: tokenDigest,
  });
}

/**
 * Redis key for the per-enrollment session index (sorted set):
 * `neo-bank:enrollments:sessions:<enrollmentId>`
 * Members are token digests, scores are absolute expiration timestamps (epoch ms).
 * Used for atomic session capacity enforcement (max 5 active tokens).
 */
export function enrollmentSessionsIndexKey(enrollmentId: string): string {
  return buildRedisKey({
    module: 'enrollments',
    feature: 'token',
    resource: 'sessions',
    identifier: enrollmentId,
  });
}
