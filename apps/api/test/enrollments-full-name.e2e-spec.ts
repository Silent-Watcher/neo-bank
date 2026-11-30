import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import request from 'supertest';

import { randomUUID } from 'node:crypto';
import { RedisService } from '#redis/redis.service.js';
import { RATE_LIMIT_CONFIG } from '#config/rate-limit.config.js';
import { createRedisClient } from '#redis/redis.provider.js';
import { createE2eTestApp } from './create-test-app.js';
import type { NestNodeApplication } from '@nestjs/platform-node';
import type { RedisClient } from '#redis/inject-redis.decorator.js';
import type { Enrollment } from '#modules/enrollments/entities/enrollment.entity.js';
import {
  computeTokenDigest,
  generateEnrollmentToken,
} from '#src/modules/enrollments/enrollments.token.js';
import {
  enrollmentSessionsIndexKey,
  enrollmentTokenKey,
} from '#src/modules/enrollments/enrollments.token.keys.js';

// The step endpoints run behind EnrollmentAuthGuard (opaque token in Redis,
// ADR-045/048) and the e2e PostgreSQL container carries no migrations, so the
// DB path is stubbed through the EM override — the same isolation the verify
// specs use. The Redis token store is REAL: a token is issued into the shared
// Testcontainers container through the production RedisService method, so the
// guard validates against the exact production Lua script and key shapes.

const SCOPES = 'enrollment:progress enrollment:advance';
const TOKEN_TTL_SECONDS = 3600;

function buildEnrollment(): Enrollment {
  // Structural stand-in for the entity: the guard reads id/publicId/status,
  // the state machine reads/writes status/currentStep/expiresAt, the step
  // apply callback writes the submitted fields.
  return {
    id: '424242',
    publicId: randomUUID(),
    status: 'IN_PROGRESS',
    currentStep: 'FULL_NAME',
    expiresAt: new Date(Date.now() + TOKEN_TTL_SECONDS * 1000),
    firstName: null,
    lastName: null,
  } as unknown as Enrollment;
}

function stubEm(enrollment: Enrollment) {
  return {
    // getRepository: the forFeature repository factory calls it at module
    // compilation; nothing in these flows consumes the repository itself.
    getRepository: vi.fn<() => unknown>().mockReturnValue({}),
    findOne: vi.fn<() => Promise<unknown>>().mockResolvedValue(enrollment),
    findOneOrFail: vi.fn<() => Promise<unknown>>().mockResolvedValue(enrollment),
    flush: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    refresh: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
  };
}

async function createFullNameStepApp(emOverride: unknown) {
  const app = await createE2eTestApp(undefined, {
    emOverride,
    configureModule: (builder) =>
      builder
        // Real RedisService: the guard must run its real validate script
        // against the shared container. Only the rate-limit quotas are raised
        // so rejections are never masked by throttling.
        .overrideProvider(RATE_LIMIT_CONFIG)
        .useValue({
          shortLimit: 10000,
          shortTtlSeconds: 1,
          longLimit: 100000,
          longTtlMinutes: 1,
        }),
  });
  return { app, close: () => app.close() };
}

async function issueToken(app: NestNodeApplication, enrollment: Enrollment) {
  const rawToken = generateEnrollmentToken();
  const tokenDigest = computeTokenDigest(rawToken);
  const nowMs = Date.now();
  const result = await app
    .get(RedisService)
    .issueEnrollmentToken(
      enrollmentTokenKey(tokenDigest),
      enrollmentSessionsIndexKey(enrollment.id),
      tokenDigest,
      enrollment.id,
      SCOPES,
      nowMs.toString(),
      (nowMs + TOKEN_TTL_SECONDS * 1000).toString(),
      TOKEN_TTL_SECONDS,
      5,
    );
  expect(result).toBe('issued');
  return rawToken;
}

function postFullNameStep(app: NestNodeApplication, publicId: string, token: string) {
  return request(app.getHttpServer())
    .post(`/api/v1/enrollments/${publicId}/step/full-name`)
    .set('Authorization', `Bearer ${token}`);
}

let inspectClient: RedisClient;

async function scanPattern(pattern: string): Promise<string[]> {
  const keys: string[] = [];
  let cursor = '0';
  do {
    const [next, batch] = await inspectClient.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
    cursor = next;
    keys.push(...batch);
  } while (cursor !== '0');
  return keys;
}

async function cleanupKeys(): Promise<void> {
  const keys = [
    ...(await scanPattern('neo-bank:throttler:rate-limit:*')),
    ...(await scanPattern('neo-bank:enrollments:token:record:*')),
    ...(await scanPattern('neo-bank:enrollments:token:sessions:*')),
  ];
  if (keys.length > 0) {
    await inspectClient.unlink(...keys);
  }
}

beforeAll(async () => {
  inspectClient = createRedisClient({
    ...inject('e2eRedisConfig'),
    db: 0,
    tls: false,
    connectTimeoutMs: 2000,
    commandTimeoutMs: 2000,
    maxRetriesPerRequest: 1,
    shutdownTimeoutMs: 1000,
  });
  await inspectClient.connect();
  await cleanupKeys();
});

afterEach(cleanupKeys);

afterAll(async () => {
  await cleanupKeys();
  await inspectClient.quit();
});

describe('POST /enrollments/:publicId/step/full-name (e2e)', () => {
  it('canonicalizes and persists the name through the real guard, answering the step response', async () => {
    // Arrange
    const enrollment = buildEnrollment();
    const em = stubEm(enrollment);
    const { app, close } = await createFullNameStepApp(em);
    const token = await issueToken(app, enrollment);

    // Act
    const response = await postFullNameStep(app, enrollment.publicId, token).send({
      firstName: '  أحمد  ',
      lastName: 'كريمي',
    });

    // Assert — 200 envelope with the advanced state; the entity received the
    // canonical values (أ→ا, ك→ک, trimmed), and the flush persisted them.
    expect(response.status).toBe(200);
    expect(response.body.data.publicId).toBe(enrollment.publicId);
    expect(response.body.data.status).toBe('IN_PROGRESS');
    expect(response.body.data.currentStep).toBe('BIRTH_DATE');
    expect(typeof response.body.data.expiresAt).toBe('string');
    expect(enrollment.firstName).toBe('احمد');
    expect(enrollment.lastName).toBe('کریمی');
    expect(em.flush).toHaveBeenCalledTimes(1);
    await close();
  });

  it('rejects an invalid name with a localized Problem Details 400 instead of a 500', async () => {
    // Arrange — a Latin firstName fails the piped pattern check; the rejection
    // must be an ordinary issue (400), never an escaping ZodError (500).
    const enrollment = buildEnrollment();
    const { app, close } = await createFullNameStepApp(stubEm(enrollment));
    const token = await issueToken(app, enrollment);

    // Act
    const response = await postFullNameStep(app, enrollment.publicId, token).send({
      firstName: 'Ali',
      lastName: 'نظری',
    });

    // Assert
    expect(response.status).toBe(400);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.body.code).toBe('BAD_REQUEST');
    expect(response.body.detail).toContain('firstName: ');
    expect(response.body.detail).toContain('The provided first name is invalid.');
    await close();
  });

  it('rejects an unknown sibling field and never strips it silently', async () => {
    // Arrange
    const enrollment = buildEnrollment();
    const { app, close } = await createFullNameStepApp(stubEm(enrollment));
    const token = await issueToken(app, enrollment);

    // Act
    const response = await postFullNameStep(app, enrollment.publicId, token).send({
      firstName: 'علی',
      lastName: 'نظری',
      isAdmin: true,
    });

    // Assert
    expect(response.status).toBe(400);
    expect(response.body.code).toBe('BAD_REQUEST');
    expect(response.body.detail).toContain('isAdmin');
    await close();
  });

  it('serves the Persian validation message for the fa locale', async () => {
    // Arrange
    const enrollment = buildEnrollment();
    const { app, close } = await createFullNameStepApp(stubEm(enrollment));
    const token = await issueToken(app, enrollment);

    // Act
    const response = await postFullNameStep(app, enrollment.publicId, token)
      .set('Accept-Language', 'fa')
      .send({ firstName: 'Ali', lastName: 'نظری' });

    // Assert
    expect(response.status).toBe(400);
    expect(response.body.detail).toContain('نام واردشده معتبر نیست.');
    await close();
  });

  it('answers 401 when the bearer token is missing', async () => {
    // Arrange
    const enrollment = buildEnrollment();
    const { app, close } = await createFullNameStepApp(stubEm(enrollment));

    // Act
    const response = await postFullNameStep(app, enrollment.publicId, '').send({
      firstName: 'علی',
      lastName: 'نظری',
    });

    // Assert
    expect(response.status).toBe(401);
    expect(response.headers['content-type']).toContain('application/problem+json');
    await close();
  });

  it('answers 401 for a malformed token without touching the store', async () => {
    // Arrange
    const enrollment = buildEnrollment();
    const { app, close } = await createFullNameStepApp(stubEm(enrollment));

    // Act
    const response = await postFullNameStep(app, enrollment.publicId, 'short').send({
      firstName: 'علی',
      lastName: 'نظری',
    });

    // Assert
    expect(response.status).toBe(401);
    expect(response.body.code).toBe('ENROLLMENT_TOKEN_INVALID');
    await close();
  });

  it('answers 403 when the path publicId does not match the authenticated enrollment', async () => {
    // Arrange
    const enrollment = buildEnrollment();
    const { app, close } = await createFullNameStepApp(stubEm(enrollment));
    const token = await issueToken(app, enrollment);

    // Act — a different (valid) uuid in the path: ownership, not auth, fails.
    const response = await postFullNameStep(app, randomUUID(), token).send({
      firstName: 'علی',
      lastName: 'نظری',
    });

    // Assert
    expect(response.status).toBe(403);
    await close();
  });
});
