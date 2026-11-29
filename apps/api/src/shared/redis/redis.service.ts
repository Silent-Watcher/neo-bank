import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';

import type { RedisConfig } from '#config/redis.config.js';
import { REDIS_CONFIG } from '#config/redis.config.js';

import type { RedisClient } from './inject-redis.decorator.js';
import { REDIS_CLIENT } from './redis.constants.js';

const SCAN_DEFAULT_LIMIT = 100;
const SCAN_DEFAULT_COUNT = 100;

// Lua script integer return codes. ioredis delivers integer replies as
// JavaScript numbers: `stringNumbers` is never enabled (see redis-options.ts)
// and the provider builds exactly one client type, so the reply type is a
// fixed contract — anything else is a programming error and fails fast.
const SCRIPT_SUCCESS = 1;
const SCRIPT_OTP_LOCKED = 3;
const TOKEN_SCRIPT_ISSUED = 1;
const TOKEN_SCRIPT_CAPACITY_EXCEEDED = 2;
const TOKEN_SCRIPT_INVALID = 0;
const TOKEN_SCRIPT_EXPIRED = -1;
const TOKEN_SCRIPT_NOT_FOUND = -2;

/** Narrows an `eval` reply to the script return code (ADR-019 / F4). */
function scriptReply(result: unknown): number {
  if (typeof result !== 'number') {
    throw new Error('Unexpected Redis script reply type.');
  }
  return result;
}

// Narrowing helper for the enrollment token issue script return codes.
function issueTokenReply(result: unknown): number {
  if (result === TOKEN_SCRIPT_ISSUED) {
    return TOKEN_SCRIPT_ISSUED;
  }
  if (result === TOKEN_SCRIPT_CAPACITY_EXCEEDED) {
    return TOKEN_SCRIPT_CAPACITY_EXCEEDED;
  }
  throw new Error('Unexpected enrollment token issue script reply.');
}

// Atomic read-check-delete: the key is removed only when it holds exactly
// the expected value, in a single Lua execution. Running GET and DEL as
// separate commands would leave a window where the key could change (or be
// recreated) between the check and the deletion.
const DELETE_IF_EQUALS_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  redis.call('UNLINK', KEYS[1])
  return 1
end
return 0
`;

// Atomic issue-OTP: checks lockout, then atomically stores the challenge value
// (challenge ID + digest, ADR-019) with SET NX EX.
// KEYS[1] = OTP key, KEYS[2] = lockout key
// ARGV[1] = challenge value, ARGV[2] = OTP TTL seconds
// Returns: 1 = issued (stored), 0 = active OTP already exists, 3 = lockout active
// ENR-SEC-006: Atomic OTP issue script uses SET NX EX which prevents
// overwriting an active OTP. However, the lockout check only EXISTS the
// lockout key. If Redis is under memory pressure and evicts the lockout key
// but keeps the OTP key (different TTLs: lockout=900s, OTP=120s), a new
// OTP could be issued during a lockout window. Production MUST enforce
// `maxmemory-policy noeviction` so neither key is silently evicted. Keys
// should ideally share coordinated TTLs or embed lockout state in OTP value.
const ISSUE_OTP_SCRIPT = `
local otpKey = KEYS[1]
local lockoutKey = KEYS[2]
local otpValue = ARGV[1]
local ttlSeconds = tonumber(ARGV[2])

-- Lockout active: reject issuance without touching any state
if redis.call('EXISTS', lockoutKey) == 1 then
  return 3
end

-- Atomic SET NX EX: only succeeds if no active OTP exists
local ok = redis.call('SET', otpKey, otpValue, 'EX', ttlSeconds, 'NX')
if ok then
  return 1
end
return 0
`;

// Atomic verify resolution with lockout enforcement. The OTP digest
// comparison happens in Node.js (crypto.timingSafeEqual, ADR-018); this script
// receives the Node-side match result and the challenge ID that was verified,
// and performs no digest comparison — the ID is a random, non-secret
// identifier (ADR-019).
// KEYS[1] = OTP key, KEYS[2] = attempts key, KEYS[3] = lockout key
// ARGV[1] = challenge ID observed by the Node-side verification ('' when none)
// ARGV[2] = '1' when the Node-side timing-safe comparison matched, '0' otherwise
// ARGV[3] = max attempts, ARGV[4] = lockout TTL seconds
// Returns: 1 = verified and consumed, 0 = failed (locked, missing/incorrect
// OTP, replaced challenge, or lockout set)
const RESOLVE_OTP_VERIFICATION_SCRIPT = `
local otpKey = KEYS[1]
local attemptsKey = KEYS[2]
local lockoutKey = KEYS[3]
local observedChallengeId = ARGV[1]
local matched = ARGV[2] == '1'
local maxAttempts = tonumber(ARGV[3])
local lockoutTtlSeconds = tonumber(ARGV[4])

-- Lockout active: reject without incrementing attempts (prevents lockout extension via spam)
if redis.call('EXISTS', lockoutKey) == 1 then
  return 0
end

-- Consume only when the stored challenge is exactly the one whose digest the
-- Node-side comparison matched: the stored value's challenge ID must still be
-- the observed one. A replaced challenge (ID mismatch) is never consumed.
local storedValue = redis.call('GET', otpKey)
local challengeIdEnd = storedValue and string.find(storedValue, ':', 1, true)
if storedValue and challengeIdEnd and matched
   and string.sub(storedValue, 1, challengeIdEnd - 1) == observedChallengeId then
  redis.call('UNLINK', otpKey, attemptsKey, lockoutKey)
  return 1
end

-- Attempt counting is conditional on a live challenge (ADR-019): verifying
-- against a missing, expired, or consumed OTP never creates attempts or
-- lockout state, so a lockout can only arise from guesses against a real
-- challenge.
if redis.call('EXISTS', otpKey) == 0 then
  return 0
end

-- Incorrect (or stale-matched) verification of a live challenge: increment attempts
local attempts = redis.call('INCR', attemptsKey)
local attemptsTtl = redis.call('TTL', attemptsKey)
if attemptsTtl <= 0 then
  redis.call('EXPIRE', attemptsKey, lockoutTtlSeconds)
end

-- If max attempts reached, set the lockout and invalidate the OTP
if attempts >= maxAttempts then
  redis.call('SET', lockoutKey, '1', 'EX', lockoutTtlSeconds)
  redis.call('UNLINK', otpKey)
end

return 0
`;

// Atomic OTP send rate limit check and increment for rolling 60-minute window.
// KEYS[1] = rate limit key (sorted set)
// ARGV[1] = current timestamp in milliseconds
// ARGV[2] = window size in milliseconds (3600000 = 60 minutes)
// ARGV[3] = max allowed sends in window (5)
// ARGV[4] = key TTL in seconds (3600 = 60 minutes)
// ARGV[5] = crypto-random suffix for member uniqueness (ENR-SEC-005 fix)
// Returns: 1 = allowed (incremented), 0 = rate limit exceeded
const CHECK_OTP_RATE_LIMIT_SCRIPT = `
local rateLimitKey = KEYS[1]
local now = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])
local maxSends = tonumber(ARGV[3])
local keyTtlSeconds = tonumber(ARGV[4])
local randomSuffix = ARGV[5]

local windowStart = now - windowMs

-- Remove expired entries (older than window)
redis.call('ZREMRANGEBYSCORE', rateLimitKey, '-inf', windowStart)

-- Count current entries in window
local currentCount = redis.call('ZCARD', rateLimitKey)

if currentCount >= maxSends then
  return 0
end

-- Add new entry with current timestamp as score, unique member
-- ENR-SEC-005 fix: use crypto-random suffix from Node (crypto.randomUUID)
-- instead of Lua math.random() for cryptographic security.
local member = now .. ':' .. randomSuffix
redis.call('ZADD', rateLimitKey, now, member)

-- Set/refresh TTL on the key
redis.call('EXPIRE', rateLimitKey, keyTtlSeconds)

return 1
`;

// Atomic enrollment token issuance with session capacity enforcement (ADR-045, ADR-047).
// KEYS[1] = token record key (neo-bank:enrollments:token:<digest>)
// KEYS[2] = session index key (neo-bank:enrollments:sessions:<enrollmentId>)
// ARGV[1] = token digest
// ARGV[2] = enrollmentId
// ARGV[3] = scopes (space-separated)
// ARGV[4] = issuedAtMs (epoch milliseconds)
// ARGV[5] = expiresAtMs (epoch milliseconds)
// ARGV[6] = ttlSeconds (integer)
// ARGV[7] = maxActiveTokens (5)
// ARGV[8] = nowMs (current timestamp in milliseconds)
// Returns: 1 = issued, 2 = capacity exceeded, 0 = Redis error
// ENR-SEC-016: Token issuance script uses ZREMRANGEBYSCORE with nowMs to
// prune expired sessions before counting. The nowMs comes from Node (Date.now()),
// so a single clock source (app server) is used for all timestamps. Deployment
// must synchronize clocks via NTP across Redis + app servers to avoid drift
// that could cause false capacity rejections or premature pruning.
const ISSUE_ENROLLMENT_TOKEN_SCRIPT = `
local tokenKey = KEYS[1]
local sessionIndexKey = KEYS[2]
local tokenDigest = ARGV[1]
local enrollmentId = ARGV[2]
local scopes = ARGV[3]
local issuedAtMs = ARGV[4]
local expiresAtMs = ARGV[5]
local ttlSeconds = tonumber(ARGV[6])
local maxActive = tonumber(ARGV[7])
local nowMs = tonumber(ARGV[8])

-- 1. Clean expired entries from session index (score <= nowMs, matching validation)
redis.call('ZREMRANGEBYSCORE', sessionIndexKey, '-inf', nowMs)

-- 2. Count active tokens
local activeCount = redis.call('ZCARD', sessionIndexKey)

-- 3. Enforce capacity limit (REJECT_NEW policy)
if activeCount >= maxActive then
  return 2
end

-- 4. Store token record with TTL (epoch ms for comparison in validation)
redis.call('HSET', tokenKey,
  'enrollmentId', enrollmentId,
  'scopes', scopes,
  'issuedAtMs', issuedAtMs,
  'expiresAtMs', expiresAtMs
)
redis.call('EXPIRE', tokenKey, ttlSeconds)

-- 5. Add to session index with expiration as score
redis.call('ZADD', sessionIndexKey, expiresAtMs, tokenDigest)

-- 6. Set TTL on session index (max token TTL + buffer)
redis.call('EXPIRE', sessionIndexKey, ttlSeconds + 3600)

return 1
`;

// SECURITY REVIEW [ENR-SEC-004]:
// Weakness: Token validation script only checks Redis TTL + stored expiresAtMs,
// not the enrollment's current DB status. An enrollment in a terminal state
// (EXPIRED, REJECTED, APPROVED) whose token hasn't naturally expired yet
// will still pass validation. Controllers re-check status via the state
// machine, but the guard itself accepts the token. Defense-in-depth gap.
// Hardening: Consider validating enrollment status in the guard after
// fetching the enrollment, or extend the token record with a status field
// that is updated on state transitions (requires cross-store sync).
// Atomic enrollment token validation (ADR-045).
// KEYS[1] = token record key (neo-bank:enrollments:token:<digest>)
// ARGV[1] = required scope (single scope to check)
// ARGV[2] = nowMs (current timestamp in milliseconds)
// Returns:
//   [1, enrollmentId, scopes] = valid (record exists, not expired, has scope)
//   0 = invalid (missing, expired, or insufficient scope)
//  -1 = expired (record exists but expiresAtMs <= nowMs)
//  -2 = not found
const VALIDATE_ENROLLMENT_TOKEN_SCRIPT = `
local tokenKey = KEYS[1]
local requiredScope = ARGV[1]
local nowMs = tonumber(ARGV[2])

local record = redis.call('HMGET', tokenKey, 'enrollmentId', 'scopes', 'expiresAtMs')
if not record[1] then
  return -2  -- not found
end

local enrollmentId = record[1]
local scopes = record[2]
local expiresAtMs = tonumber(record[3])

-- Check absolute expiration (defense in depth beyond Redis TTL)
if expiresAtMs <= nowMs then
  return -1  -- expired (stored expiration passed)
end

-- Check scope
local hasScope = false
for scope in string.gmatch(scopes, '[^%s]+') do
  if scope == requiredScope then
    hasScope = true
    break
  end
end

if not hasScope then
  return 0  -- insufficient scope
end

-- Return enrollment data to eliminate second round-trip
return {1, enrollmentId, scopes}
`;

export interface SetOptions {
  readonly ttlSeconds?: number;
}

export interface ScanKeysOptions {
  /** Maximum number of keys returned; iteration stops once reached. */
  readonly limit?: number;
  /** SCAN COUNT hint per iteration. */
  readonly count?: number;
}

/**
 * Result of an atomic OTP issuance attempt.
 * - `issued`: OTP was stored (no active OTP, no lockout).
 * - `exists`: an active OTP already exists for this identity.
 * - `locked`: a verification lockout is active for this identity.
 */
export type IssueOtpResult = 'issued' | 'exists' | 'locked';

/**
 * Result of an atomic enrollment token issuance attempt.
 * - `issued`: token was stored (capacity available).
 * - `capacity_exceeded`: maximum active tokens (5) already exist for this enrollment.
 * - `redis_error`: Redis error occurred (fail-closed).
 */
export type IssueEnrollmentTokenResult = 'issued' | 'capacity_exceeded' | 'redis_error';

/**
 * Result of an enrollment token validation.
 * - `valid`: token exists, not expired, has required scope.
 * - `expired`: token exists but has expired.
 * - `not_found`: token does not exist.
 * - `insufficient_scope`: token exists but lacks required scope.
 * - `redis_error`: Redis error occurred (fail-closed).
 */
export type ValidateEnrollmentTokenResult =
  | { status: 'valid'; enrollmentId: string; scopes: string[] }
  | { status: 'expired' }
  | { status: 'not_found' }
  | { status: 'insufficient_scope' }
  | { status: 'redis_error' };

/**
 * Application-level interface for Redis operations. Owns the connection
 * lifecycle of the shared ioredis client: it initiates the connection
 * without blocking startup, logs state transitions, and closes the
 * connection gracefully on shutdown.
 *
 * Redis connection settings are mandatory, but the Redis server itself may
 * be unreachable: while it is down, operations fail predictably (bounded
 * timeouts, no offline queue) and the health check reports degradation
 * instead of a dead process.
 *
 * Deliberately not a one-to-one ioredis wrapper: methods exist for what the
 * application needs, not for every Redis command. Direct client access is
 * an escape hatch via {@link InjectRedis}.
 */
// Augment ioredis Redis interface with enrollment token custom commands.
declare module 'ioredis' {
  interface Redis {
    enrollmentTokenIssue(
      tokenKey: string,
      sessionIndexKey: string,
      tokenDigest: string,
      enrollmentId: string,
      scopes: string,
      issuedAt: string,
      expiresAt: string,
      ttlSeconds: number,
      maxActiveTokens: number,
      nowMs: number,
    ): Promise<number>;
    enrollmentTokenValidate(
      tokenKey: string,
      requiredScope: string,
      nowMs: number,
    ): Promise<number>;
    checkOtpRateLimit(
      rateLimitKey: string,
      now: number,
      windowMs: number,
      maxSends: number,
      keyTtlSeconds: number,
      randomSuffix: string,
    ): Promise<number>;
  }
}

@Injectable()
export class RedisService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(RedisService.name);
  private readonly shutdownTimeoutMs: number;
  private lastErrorMessage: string | undefined;
  private hasBeenReady = false;
  private shutdownComplete = false;

  constructor(
    @Inject(REDIS_CLIENT) private readonly client: RedisClient,
    configService: ConfigService,
  ) {
    this.shutdownTimeoutMs = configService.getOrThrow<RedisConfig>(REDIS_CONFIG).shutdownTimeoutMs;

    // Register enrollment token Lua scripts as custom commands (ADR-045, ADR-047).
    // Using defineCommand avoids dynamic eval per call and is the project's
    // established pattern for atomic Lua operations (see RedisIdempotencyStore).
    this.client.defineCommand('enrollmentTokenIssue', {
      numberOfKeys: 2,
      lua: ISSUE_ENROLLMENT_TOKEN_SCRIPT,
    });
    this.client.defineCommand('enrollmentTokenValidate', {
      numberOfKeys: 1,
      lua: VALIDATE_ENROLLMENT_TOKEN_SCRIPT,
    });
    // ENR-SEC-005 fix: register rate-limit script as custom command to avoid eval.
    this.client.defineCommand('checkOtpRateLimit', {
      numberOfKeys: 1,
      lua: CHECK_OTP_RATE_LIMIT_SCRIPT,
    });
  }

  /** Returns the value stored at `key`, or null when the key does not exist. */
  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  /** Stores `value` at `key`, optionally expiring it after `ttlSeconds`. */
  async set(key: string, value: string, options?: SetOptions): Promise<void> {
    if (options?.ttlSeconds !== undefined) {
      await this.client.set(key, value, 'EX', options.ttlSeconds);
      return;
    }
    await this.client.set(key, value);
  }

  /**
   * Atomically stores `value` at `key` with a TTL only if the key does not
   * already exist (Redis `SET NX EX`). Returns `true` if the key was set,
   * `false` if the key already existed (and its TTL was left untouched).
   *
   * This prevents race conditions where concurrent requests could overwrite
   * an existing OTP or extend its expiration.
   */
  async setNxEx(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    const result = await this.client.set(key, value, 'EX', ttlSeconds, 'NX');
    return result === 'OK';
  }

  /**
   * Removes keys asynchronously (`UNLINK`, not `DEL`) so deletion of large
   * keys never blocks the Redis server. Returns the number of keys removed.
   */
  async delete(...keys: string[]): Promise<number> {
    return this.client.unlink(...keys);
  }

  /** Whether `key` exists. */
  async exists(key: string): Promise<boolean> {
    return (await this.client.exists(key)) === 1;
  }

  /** Sets an expiration on `key`; returns false when the key does not exist. */
  async expire(key: string, ttlSeconds: number): Promise<boolean> {
    return (await this.client.expire(key, ttlSeconds)) === 1;
  }

  /** Remaining time to live of `key` in seconds (-1: no expiry, -2: missing key). */
  async ttl(key: string): Promise<number> {
    return this.client.ttl(key);
  }

  /** Atomically increments the integer at `key` by `by` (default 1). */
  async increment(key: string, by = 1): Promise<number> {
    return this.client.incrby(key, by);
  }

  /** Atomically decrements the integer at `key` by `by` (default 1). */
  async decrement(key: string, by = 1): Promise<number> {
    return this.client.incrby(key, -by);
  }

  /**
   * Iterates keys matching a glob-style `pattern` with SCAN (never KEYS,
   * which blocks the server) and returns at most `limit` keys per call.
   */
  async scanKeys(pattern: string, options?: ScanKeysOptions): Promise<string[]> {
    const limit = options?.limit ?? SCAN_DEFAULT_LIMIT;
    const count = options?.count ?? SCAN_DEFAULT_COUNT;

    const keys: string[] = [];
    let cursor = '0';
    do {
      const result = await this.client.scan(cursor, 'MATCH', pattern, 'COUNT', count);
      cursor = result[0];
      keys.push(...result[1]);
    } while (cursor !== '0' && keys.length < limit);

    return keys.slice(0, limit);
  }

  /**
   * Atomically removes `key` when it holds exactly `value`, as a single Lua
   * execution (read, compare, and `UNLINK` together). Returns whether the
   * key existed with the expected value and was consumed. A missing key or a
   * different value leaves Redis untouched and simply returns false.
   */
  async deleteIfEquals(key: string, value: string): Promise<boolean> {
    const result = scriptReply(await this.client.eval(DELETE_IF_EQUALS_SCRIPT, 1, key, value));
    return result === SCRIPT_SUCCESS;
  }

  /**
   * Atomically checks the lockout and stores the OTP digest (ADR-018) with
   * `SET NX EX`, as a single Lua execution. Returns `'locked'` when a lockout
   * key is present (no state is modified), `'exists'` when an active OTP
   * already exists, or `'issued'` when the digest was stored with the given
   * TTL.
   *
   * Combining the lockout check and the NX store in one script closes the race
   * where a concurrent verification sets the lockout between a separate check
   * and the store: an OTP can never be created while a lockout is active.
   */
  async issueOtp(
    otpKey: string,
    lockoutKey: string,
    otpDigest: string,
    ttlSeconds: number,
  ): Promise<IssueOtpResult> {
    const result = scriptReply(
      await this.client.eval(ISSUE_OTP_SCRIPT, 2, otpKey, lockoutKey, otpDigest, ttlSeconds),
    );
    if (result === SCRIPT_OTP_LOCKED) {
      return 'locked';
    }
    if (result === SCRIPT_SUCCESS) {
      return 'issued';
    }
    return 'exists';
  }

  /**
   * Atomically resolves an OTP verification whose digest comparison was
   * already performed in Node.js (`crypto.timingSafeEqual`, ADR-018) and
   * tracks failed attempts, as a single Lua execution. The script performs no
   * digest comparison itself: when a lockout key is present the verification
   * is rejected immediately without touching the counters (so verification
   * spam cannot extend the lockout). When `matched` is true and the stored
   * challenge still carries the `observedChallengeId` the comparison verified,
   * the OTP, attempts, and lockout keys are all removed and `true` is
   * returned — a replaced challenge (ADR-019) is never consumed. When no OTP
   * key exists, the verification fails without creating any state, so a
   * lockout can never be triggered without a live challenge (ADR-019).
   * Otherwise the attempts counter is incremented (with the lockout TTL
   * applied on first failure); when the counter reaches `maxAttempts` the
   * lockout key is set with `lockoutTtlSeconds` and the OTP is invalidated so
   * no further attempts can succeed. Returns `false` for every failure —
   * callers cannot distinguish locked, missing, expired, incorrect, or
   * invalidated OTPs.
   */
  async resolveOtpVerification(
    otpKey: string,
    attemptsKey: string,
    lockoutKey: string,
    observedChallengeId: string,
    matched: boolean,
    maxAttempts: number,
    lockoutTtlSeconds: number,
  ): Promise<boolean> {
    const result = scriptReply(
      await this.client.eval(
        RESOLVE_OTP_VERIFICATION_SCRIPT,
        3,
        otpKey,
        attemptsKey,
        lockoutKey,
        observedChallengeId,
        matched ? '1' : '0',
        maxAttempts,
        lockoutTtlSeconds,
      ),
    );
    return result === SCRIPT_SUCCESS;
  }

  /**
   * Atomically checks and increments the per-phone OTP send rate limit for a
   * rolling 60-minute window, as a single Lua execution.
   * Returns `true` if the send is allowed (under the limit), `false` if the
   * rate limit is exceeded.
   *
   * Uses a sorted set with timestamps as scores to track sends within the
   * window. Expired entries are removed before counting.
   */
  async checkOtpRateLimit(
    rateLimitKey: string,
    maxSends: number = 5,
    windowMinutes: number = 60,
  ): Promise<boolean> {
    const now = Date.now();
    const windowMs = windowMinutes * 60 * 1000;
    const keyTtlSeconds = windowMinutes * 60;
    // ENR-SEC-005 fix: crypto-random suffix passed from Node instead of Lua math.random
    const randomSuffix = randomUUID();

    const result = scriptReply(
      await this.client.checkOtpRateLimit(
        rateLimitKey,
        now,
        windowMs,
        maxSends,
        keyTtlSeconds,
        randomSuffix,
      ),
    );
    return result === SCRIPT_SUCCESS;
  }

  /**
   * Atomically issues an enrollment access token with session capacity enforcement (ADR-045, ADR-047).
   * Uses a single Lua script to:
   * 1. Remove expired entries from the enrollment's session index.
   * 2. Count active tokens.
   * 3. Reject if capacity (5) is reached (REJECT_NEW policy).
   * 4. Store the token record with TTL.
   * 5. Add the token digest to the session index.
   *
   * Returns `'issued'` on success, `'capacity_exceeded'` when the 5-token limit is reached,
   * or throws on Redis error (fail-closed).
   */
  async issueEnrollmentToken(
    tokenKey: string,
    sessionIndexKey: string,
    tokenDigest: string,
    enrollmentId: string,
    scopes: string,
    issuedAt: string,
    expiresAt: string,
    ttlSeconds: number,
    maxActiveTokens: number,
  ): Promise<IssueEnrollmentTokenResult> {
    const nowMs = Date.now();
    try {
      const result = issueTokenReply(
        await this.client.enrollmentTokenIssue(
          tokenKey,
          sessionIndexKey,
          tokenDigest,
          enrollmentId,
          scopes,
          issuedAt,
          expiresAt,
          ttlSeconds,
          maxActiveTokens,
          nowMs,
        ),
      );
      if (result === TOKEN_SCRIPT_ISSUED) {
        return 'issued';
      }
      if (result === TOKEN_SCRIPT_CAPACITY_EXCEEDED) {
        return 'capacity_exceeded';
      }
      return 'redis_error';
    } catch (error) {
      this.logger.error({ err: error }, 'Failed to issue enrollment token');
      throw error;
    }
  }

  /**
   * Atomically validates an enrollment access token (ADR-045).
   * Checks: record exists, not expired (Redis TTL + stored expiresAt), has required scope.
   * Returns detailed result for proper error mapping.
   * Returns enrollment data directly from the Lua script to eliminate TOCTOU.
   */
  async validateEnrollmentToken(
    tokenKey: string,
    requiredScope: string,
  ): Promise<ValidateEnrollmentTokenResult> {
    const nowMs = Date.now();
    try {
      const result = await this.client.enrollmentTokenValidate(tokenKey, requiredScope, nowMs);

      // New script returns array [1, enrollmentId, scopes] on success
      if (Array.isArray(result) && result[0] === 1) {
        const [, enrollmentId, scopes] = result;
        return {
          status: 'valid',
          enrollmentId,
          scopes: (scopes as string).split(' '),
        };
      }

      // Narrow the numeric error codes
      const code = typeof result === 'number' ? result : -999;
      if (code === TOKEN_SCRIPT_EXPIRED) {
        return { status: 'expired' };
      }
      if (code === TOKEN_SCRIPT_NOT_FOUND) {
        return { status: 'not_found' };
      }
      if (code === TOKEN_SCRIPT_INVALID) {
        return { status: 'insufficient_scope' };
      }
      // Unexpected result
      this.logger.warn({ result }, 'Unexpected token validation result');
      return { status: 'insufficient_scope' };
    } catch (error) {
      this.logger.error({ err: error }, 'Failed to validate enrollment token');
      throw error;
    }
  }

  /**
   * Connectivity probe used by the health indicator. Bounded by the client's
   * `commandTimeout`; fails fast while the client is not connected because
   * the offline queue is disabled.
   */
  async ping(): Promise<void> {
    await this.client.ping();
  }

  onModuleInit(): void {
    this.attachEventListeners(this.client);
    // Initiated, not awaited: startup never blocks on Redis. With an always
    // retrying strategy connect() stays pending instead of rejecting; the
    // catch is purely defensive and failures surface through the listeners.
    void this.client.connect().catch((error: Error) => {
      this.logger.warn({ err: error }, 'Redis initial connection attempt failed.');
    });
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.shutdownComplete) {
      return;
    }
    this.shutdownComplete = true;

    const client = this.client;
    // Listeners were registered once in onModuleInit; remove them before
    // tearing the client down so shutdown-time events stay silent and no
    // references are retained.
    client.removeAllListeners();

    if (client.status === 'end') {
      return;
    }

    if (client.status !== 'ready') {
      // Waiting, connecting, or reconnecting: no live session to quit
      // gracefully, so release the client immediately.
      client.disconnect();
      return;
    }

    const quit = client.quit().catch(() => {
      client.disconnect();
    });
    await Promise.race([
      quit,
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, this.shutdownTimeoutMs);
        timer.unref();
      }),
    ]);

    // Either QUIT completed (status is now 'end') or the timeout won and the
    // connection must be force-closed to keep shutdown bounded. isEnded is a
    // method call so the status is re-read instead of using the type-narrowed
    // value from the ready check above.
    if (this.isEnded(client)) {
      return;
    }
    client.disconnect();
  }

  private isEnded(client: Redis): boolean {
    return client.status === 'end';
  }

  private attachEventListeners(client: Redis): void {
    client.on('connect', () => this.logger.debug('Redis connecting.'));

    client.on('ready', () => {
      const recovered = this.hasBeenReady;
      this.hasBeenReady = true;
      // Reset so a recurring error after recovery is logged again.
      this.lastErrorMessage = undefined;
      if (recovered) {
        this.logger.log('Redis connection recovered.');
      } else {
        this.logger.log('Redis connection ready.');
      }
    });

    // ioredis emits 'error' on every failed attempt while reconnecting; only
    // a new, distinct error message is logged to avoid flooding the logs.
    client.on('error', (error: Error) => {
      if (error.message === this.lastErrorMessage) {
        return;
      }
      this.lastErrorMessage = error.message;
      this.logger.warn({ err: error }, 'Redis connection error.');
    });

    client.on('close', () => this.logger.debug('Redis connection closed.'));
    client.on('reconnecting', (delay: number) =>
      this.logger.debug({ delay }, 'Redis reconnecting.'),
    );
    client.on('end', () => this.logger.warn('Redis connection ended.'));
  }
}
