import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { setupSwagger, SWAGGER_DOCS_PATH } from '#swagger/swagger.setup.js';
import { ContractController } from './contract.controller.js';
import { createE2eTestApp } from './create-test-app.js';
import { FULL_NAME_PATTERN } from '#modules/enrollments/enrollments.input-validation.js';

// e2e runs with APP_ENV=test, where bootstrap registers no Swagger routes:
// that is the environment-isolation behavior. The development behavior is
// exercised by calling the same setupSwagger function the bootstrap calls
// behind the development gate, keeping the suite free of artificial
// controllers and external state.
describe('Swagger (e2e)', () => {
  it('registers no Swagger routes outside development', async () => {
    // Arrange
    const app = await createE2eTestApp();

    // Act
    const ui = await request(app.getHttpServer()).get(`/${SWAGGER_DOCS_PATH}`);
    const json = await request(app.getHttpServer()).get(`/${SWAGGER_DOCS_PATH}/json`);

    // Assert
    expect(ui.statusCode).toBe(404);
    expect(json.statusCode).toBe(404);
    await app.close();
  });

  it('serves the UI and a valid OpenAPI document in development', async () => {
    // Arrange
    const app = await createE2eTestApp((devApp) => setupSwagger(devApp));

    // Act
    const ui = await request(app.getHttpServer()).get(`/${SWAGGER_DOCS_PATH}`);
    const json = await request(app.getHttpServer()).get(`/${SWAGGER_DOCS_PATH}/json`);

    // Assert
    expect(ui.statusCode).toBe(200);
    expect(ui.headers['content-type']).toContain('text/html');
    expect(json.statusCode).toBe(200);
    expect(json.body.openapi).toMatch(/^3\.0\./);
    expect(json.body.info.title).toBe('Neo Bank API');
    expect(json.body.info.version).toBe('1');
    await app.close();
  });

  it('documents the actual routes without duplicating prefixes', async () => {
    // Arrange
    const app = await createE2eTestApp((devApp) => setupSwagger(devApp));

    // Act
    const json = await request(app.getHttpServer()).get(`/${SWAGGER_DOCS_PATH}/json`);

    // Assert
    expect(Object.keys(json.body.paths).sort()).toEqual([
      '/api/v1',
      '/api/v1/enrollments/challenge',
      '/api/v1/enrollments/occupations',
      '/api/v1/enrollments/verify',
      '/api/v1/enrollments/{publicId}/progress',
      '/api/v1/enrollments/{publicId}/step/birth-date',
      '/api/v1/enrollments/{publicId}/step/full-name',
      '/api/v1/enrollments/{publicId}/step/national-code',
      '/api/v1/enrollments/{publicId}/step/occupation',
      '/api/v1/enrollments/{publicId}/step/password',
      '/api/v1/enrollments/{publicId}/step/referral-code',
      '/api/v1/enrollments/{publicId}/step/username',
      '/api/v1/enrollments/{publicId}/video-verification/challenges',
      '/api/v1/enrollments/{publicId}/video-verification/challenges/{challengePublicId}/upload-intent',
      '/api/v1/enrollments/{publicId}/video-verification/upload-intents/{uploadIntentPublicId}/finalize',
      '/health',
      '/health/ready',
      '/problems/application-error',
    ]);
    expect(json.body.paths['/api/v1/enrollments/challenge'].post).toBeDefined();
    expect(json.body.paths['/api/v1/enrollments/verify'].post).toBeDefined();
    expect(
      json.body.paths['/api/v1/enrollments/{publicId}/video-verification/challenges'].post,
    ).toBeDefined();
    expect(
      json.body.paths[
        '/api/v1/enrollments/{publicId}/video-verification/challenges/{challengePublicId}/upload-intent'
      ].post,
    ).toBeDefined();
    expect(
      json.body.paths[
        '/api/v1/enrollments/{publicId}/video-verification/upload-intents/{uploadIntentPublicId}/finalize'
      ].post,
    ).toBeDefined();
    expect(
      json.body.paths['/api/v1/enrollments/{publicId}/step/video-verification'],
    ).toBeUndefined();
    expect(json.body.paths['/api/v1'].get).toBeDefined();
    expect(json.body.paths['/health'].get).toBeDefined();
    expect(json.body.paths['/health/ready'].get).toBeDefined();
    expect(json.body.paths['/problems/application-error'].get).toBeDefined();
    await app.close();
  });

  it('documents the challenge endpoint contract from the Zod schema', async () => {
    // Arrange
    const app = await createE2eTestApp((devApp) => setupSwagger(devApp));

    // Act
    const json = await request(app.getHttpServer()).get(`/${SWAGGER_DOCS_PATH}/json`);
    const challenge = json.body.paths['/api/v1/enrollments/challenge'].post;

    // Assert — request schema derived from the Zod schema (required field,
    // validated phone pattern); the idempotency header is documented as
    // required, the success response is a bodyless 202 (ADR-039), and the
    // OTP value appears nowhere in the document.
    const requestBody = challenge.requestBody.content['application/json'].schema;
    expect(requestBody.type).toBe('object');
    expect(requestBody.required).toContain('phoneNumber');
    expect(requestBody.properties.phoneNumber.pattern).toBe('^09\\d{9}$');

    const idempotencyKeyParameter = (challenge.parameters ?? []).find(
      (parameter: { in?: string; name?: string }) =>
        parameter.in === 'header' && parameter.name === 'Idempotency-Key',
    );
    expect(idempotencyKeyParameter).toMatchObject({ required: true });

    const acceptedResponse = challenge.responses['202'];
    expect(acceptedResponse).toBeDefined();
    expect(acceptedResponse.content).toBeUndefined();

    expect(JSON.stringify(challenge)).not.toContain('"otp"');

    expect(challenge.responses['400'].description).toContain('Problem Details');
    expect(challenge.responses['409']).toBeDefined();
    expect(challenge.responses['422']).toBeDefined();
    expect(challenge.responses['429']).toBeDefined();
    expect(challenge.responses['500'].description).toContain('Redis');
    const badRequestSchema =
      challenge.responses['400'].content[Object.keys(challenge.responses['400'].content)[0]].schema;
    expect(badRequestSchema.properties.code).toBeDefined();
    expect(badRequestSchema.properties.requestId).toBeDefined();
    await app.close();
  });

  it('documents the full-name step canonicalization contract from the Zod schema', async () => {
    // Arrange
    const app = await createE2eTestApp((devApp) => setupSwagger(devApp));

    // Act
    const json = await request(app.getHttpServer()).get(`/${SWAGGER_DOCS_PATH}/json`);
    const step = json.body.paths['/api/v1/enrollments/{publicId}/step/full-name'].post;

    // Assert — request body schema derived from the Zod schema; firstName/lastName
    // carry the canonicalization pattern (Arabic→Persian letters, ZWNJ rules,
    // whitespace collapse) and the 50-code-point maxLength, both measured
    // post-canonicalization. The Bearer token is required via the
    // operation-level security requirement (EnrollmentToken).
    const requestBody = step.requestBody.content['application/json'].schema;
    expect(requestBody.type).toBe('object');
    expect(requestBody.required).toEqual(['firstName', 'lastName']);
    expect(requestBody.properties.firstName).toMatchObject({
      type: 'string',
      pattern: FULL_NAME_PATTERN.source,
      maxLength: 50,
    });
    expect(requestBody.properties.lastName).toMatchObject({
      type: 'string',
      pattern: FULL_NAME_PATTERN.source,
      maxLength: 50,
    });

    // Auth is required via operation-level security requirement (EnrollmentToken)
    expect(step.security).toBeDefined();
    expect(step.security).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ EnrollmentToken: expect.arrayContaining([]) }),
      ]),
    );

    // Path parameter publicId
    const publicIdParameter = (step.parameters ?? []).find(
      (parameter: { in?: string; name?: string }) =>
        parameter.in === 'path' && parameter.name === 'publicId',
    );
    expect(publicIdParameter).toMatchObject({ required: true });

    // Error responses
    expect(step.responses['400'].description).toContain('Problem Details');
    expect(step.responses['401']).toBeDefined();
    expect(step.responses['403']).toBeDefined();
    expect(step.responses['409']).toBeDefined();
    expect(step.responses['410']).toBeDefined();
    expect(step.responses['429']).toBeDefined();
    await app.close();
  });

  it('documents conditional-GET support only on decorator-marked GET operations', async () => {
    // Arrange — ADR-038 §6: the transform keys off the x-conditional-get
    // extension the @ConditionalGet() decorator applies. The contract fixture
    // provides a decorated route (/api/v1/conditional) beside the
    // undecorated /api/v1/echo.
    const app = await createE2eTestApp((devApp) => setupSwagger(devApp), {
      controllers: [ContractController],
    });

    // Act
    const json = await request(app.getHttpServer()).get(`/${SWAGGER_DOCS_PATH}/json`);
    const conditional = json.body.paths['/api/v1/conditional'].get;
    const echo = json.body.paths['/api/v1/echo'].get;
    const challenge = json.body.paths['/api/v1/enrollments/challenge'].post;

    // Assert — the decorated GET carries the optional If-None-Match header
    // parameter and a bodyless 304 response with the ETag header.
    const ifNoneMatch = conditional.parameters.find(
      (parameter: { in?: string; name?: string }) =>
        parameter.in === 'header' && parameter.name?.toLowerCase() === 'if-none-match',
    );
    expect(ifNoneMatch).toMatchObject({ required: false, schema: { type: 'string' } });
    expect(conditional.responses['304']).toBeDefined();
    expect(conditional.responses['304'].content).toBeUndefined();
    expect(conditional.responses['304'].headers.ETag).toBeDefined();

    // Undecorated routes are never modified: no parameter, no 304, no ETag
    // header documentation.
    for (const operation of [echo, challenge]) {
      expect(operation.responses['304']).toBeUndefined();
      const headerNames = (operation.parameters ?? []).map((parameter: { name?: string }) =>
        parameter.name?.toLowerCase(),
      );
      expect(headerNames).not.toContain('if-none-match');
    }
    // POSTs keep their global Accept-Language parameter.
    expect(
      (challenge.parameters ?? []).map((parameter: { name?: string }) =>
        parameter.name?.toLowerCase(),
      ),
    ).toContain('accept-language');
    // The Problem Type page serves text/html and is undecorated anyway.
    const problemType = json.body.paths['/problems/application-error'].get;
    expect(problemType.responses['304']).toBeUndefined();
    await app.close();
  });

  it('documents the health probe with degraded-mode semantics', async () => {
    // Arrange
    const app = await createE2eTestApp((devApp) => setupSwagger(devApp));

    // Act
    const json = await request(app.getHttpServer()).get(`/${SWAGGER_DOCS_PATH}/json`);
    const health = json.body.paths['/health'].get;

    // Assert
    const payload = health.responses['200'].content['application/json'].schema;
    const dataProperties = payload.properties.data.properties;
    expect(dataProperties.status.enum).toEqual(['ok', 'degraded', 'error', 'shutting_down']);
    expect(health.responses['503']).toBeDefined();
    await app.close();
  });
});
