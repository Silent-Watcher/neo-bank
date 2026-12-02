import { HttpStatus, applyDecorators } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
} from '@nestjs/swagger';

import {
  challengeRequestJsonSchema,
  verifyRequestJsonSchema,
  nationalCodeStepJsonSchema,
  fullNameStepJsonSchema,
  birthDateStepJsonSchema,
  referralCodeStepJsonSchema,
  usernameStepJsonSchema,
  passwordStepJsonSchema,
  occupationStepJsonSchema,
  videoUploadIntentJsonSchema,
  stepSubmissionResponseSchema,
} from './enrollments.schema.js';

import { problemDetailsSchema, successEnvelopeSchema } from '#swagger/openapi.schemas.js';

export function SwaggerRequestEnrollmentChallenge() {
  return applyDecorators(
    ApiOperation({
      summary: 'Request an enrollment challenge',
      description:
        'Validates an Iranian mobile number (normalizing +98 / 0098 / 98 prefixes and a missing leading zero to the 09XXXXXXXXX format), generates a cryptographically random six-digit OTP, and stores it in Redis under the standard key naming convention with an exact 120-second expiry (atomic SET NX EX combined with a lockout check, so an OTP is never issued while a verification lockout is active). The OTP value is never included in the response and no SMS is sent yet; a later verification step will consume the stored code. The endpoint is idempotent: a retry of the same logical operation (same Idempotency-Key) replays the stored empty 202 without issuing a new OTP or consuming rate-limit quota. Equivalent phone spellings (+98 / 0098 / 98 / missing leading zero) map to the same idempotency scope and fingerprint.',
    }),
    ApiHeader({
      name: 'Idempotency-Key',
      required: true,
      description:
        'Unique key identifying this logical challenge operation. Generate a new random key for every new challenge request and reuse exactly the same key for retries of that operation; a new intentional request must use a new key. Keys are 1–255 printable ASCII characters.',
      schema: { type: 'string', minLength: 1, maxLength: 255 },
    }),
    ApiBody({
      schema: challengeRequestJsonSchema,
      description:
        'The phone number is normalized before validation; the documented pattern is the validated form.',
    }),
    ApiResponse({
      status: HttpStatus.ACCEPTED,
      description:
        'Challenge accepted and the OTP stored in Redis. The response body is intentionally empty — the phone number and the OTP value are never included. A completed request replayed with the same Idempotency-Key returns the identical empty 202 with an `Idempotent-Replayed: true` header and consumes no rate-limit quota.',
    }),
    ApiBadRequestResponse({
      description:
        'The phone number failed validation, the Idempotency-Key header is missing or malformed, or the OTP issuance limit / verification lockout was exceeded. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.CONFLICT,
      description:
        'A request with the same Idempotency-Key is still being processed (IDEMPOTENCY_KEY_IN_USE). Retry after the `Retry-After` delay; the duplicate consumes no rate-limit quota. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      description:
        'The Idempotency-Key was already used for a different request in the same scope (IDEMPOTENCY_KEY_REUSED). A new logical operation requires a new key. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.TOO_MANY_REQUESTS,
      description:
        'The per-IP rate limit for this endpoint was exceeded. This rejection is never stored as an idempotency result — a retry with the same Idempotency-Key after the rate-limit window executes normally. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      description:
        'The OTP could not be stored in Redis, or the idempotency store is unavailable; served as RFC 9457 Problem Details with the application error code.',
      schema: problemDetailsSchema,
    }),
  );
}

export function SwaggerVerifyEnrollmentChallenge() {
  return applyDecorators(
    ApiOperation({
      summary: 'Verify an enrollment challenge',
      description:
        'Verifies the six-digit OTP previously issued for the phone number. On success the stored code is consumed and an opaque enrollment access token is issued. Verification failures are deliberately generic: the response never reveals whether the code was missing, expired, incorrect, or blocked by an active lockout. After too many failed attempts (configurable, default 5) a lockout is set that blocks both verification and new OTP issuance for a configurable window (default 15 minutes).',
    }),
    ApiBody({
      schema: verifyRequestJsonSchema,
      description:
        'The phone number is normalized before validation; the documented pattern is the validated form. The OTP is a six-character numeric string (leading zeros are significant).',
    }),
    ApiResponse({
      status: HttpStatus.CREATED,
      description:
        'Verification succeeded and the stored code was consumed; the enrollment for this phone now exists (or is reset to INITIAL if it had expired). An opaque Bearer token is returned for accessing the enrollment. The response carries `Cache-Control: no-store` to prevent token caching. Wrapped in the standard response envelope.',
      schema: successEnvelopeSchema({
        type: 'object',
        properties: {
          phoneNumber: { type: 'string', examples: ['09121234567'] },
          publicId: {
            type: 'string',
            format: 'uuid',
            example: '018f4b2e-7c0a-7d3f-a5b9-1e2c3d4f5a6b',
          },
          accessToken: {
            type: 'string',
            description:
              'Opaque enrollment access token. Include in Authorization header as Bearer token.',
            example: 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0',
          },
          tokenType: { type: 'string', example: 'Bearer' },
          expiresAt: {
            type: 'string',
            format: 'date-time',
            description:
              'Absolute token expiration (min of 24h from issuance and enrollment expiration).',
            example: '2026-11-27T10:30:00.000Z',
          },
        },
        required: ['phoneNumber', 'publicId', 'accessToken', 'tokenType', 'expiresAt'],
      }),
    }),
    ApiBadRequestResponse({
      description:
        'Verification failed — the response is identical whether the code was missing, expired, or incorrect; served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      description:
        'The verification could not be completed; served as RFC 9457 Problem Details without internal details.',
      schema: problemDetailsSchema,
    }),
  );
}

export function SwaggerSubmitNationalCode() {
  return applyDecorators(
    ApiBearerAuth('EnrollmentToken'),
    ApiOperation({
      summary: 'Submit national code step',
      description:
        'Submits the Iranian national code. The value is canonicalized before validation: Persian (۰-۹) and Arabic-Indic (٠-٩) digits are mapped to ASCII, outer whitespace is trimmed, and the 10-digit mod-11 checksum is verified. Only the canonical 10-digit ASCII form is accepted; a single generic error is returned for any structural or checksum failure. On success the enrollment advances to FULL_NAME and status becomes IN_PROGRESS. Requires a valid enrollment access token with the `enrollment:advance` scope.',
    }),
    ApiParam({
      name: 'publicId',
      type: 'string',
      format: 'uuid',
      description: 'The enrollment public identifier returned from verify.',
    }),
    ApiBody({
      schema: nationalCodeStepJsonSchema,
      description:
        'National code in canonical 10-digit ASCII form. Persian/Arabic-Indic digits and outer whitespace are normalized before validation. Example: { "nationalCode": "۰۰۱۱۲۲۳۳۴۰" } → "0011223340"',
    }),
    ApiOkResponse({
      description: 'Step submitted successfully; enrollment advanced to FULL_NAME.',
      schema: stepSubmissionResponseSchema,
    }),
    ApiBadRequestResponse({
      description: 'Validation failed; served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.UNAUTHORIZED,
      description:
        'Missing, invalid, or expired enrollment access token. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.FORBIDDEN,
      description:
        'Token lacks the required `enrollment:advance` scope or publicId does not match the authenticated enrollment.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.CONFLICT,
      description:
        'Step not allowed in current state (expired, wrong step order, non-receptive status), or national code already enrolled. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.GONE,
      description:
        'Enrollment has expired and can no longer be continued. The expiration transition was persisted before this response. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.NOT_FOUND,
      description: 'Enrollment not found.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.TOO_MANY_REQUESTS,
      description: 'Per-IP rate limit exceeded.',
      schema: problemDetailsSchema,
    }),
  );
}

export function SwaggerSubmitFullName() {
  return applyDecorators(
    ApiBearerAuth('EnrollmentToken'),
    ApiOperation({
      summary: 'Submit full name step',
      description:
        "Submits the customer's first and last name. On success the enrollment advances to BIRTH_DATE. Requires a valid enrollment access token with the `enrollment:advance` scope.",
    }),
    ApiParam({
      name: 'publicId',
      type: 'string',
      format: 'uuid',
      description: 'The enrollment public identifier returned from verify.',
    }),
    ApiBody({
      schema: fullNameStepJsonSchema,
      description:
        'First and last name in Persian letters. Values are canonicalized before validation (Arabic spellings map to their Persian letters, diacritics are removed, whitespace is collapsed), so the schema pattern describes the stored form.',
    }),
    ApiOkResponse({
      description: 'Step submitted successfully; enrollment advanced to BIRTH_DATE.',
      schema: stepSubmissionResponseSchema,
    }),
    ApiBadRequestResponse({
      description: 'Validation failed; served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.UNAUTHORIZED,
      description:
        'Missing, invalid, or expired enrollment access token. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.FORBIDDEN,
      description:
        'Token lacks the required `enrollment:advance` scope or publicId does not match the authenticated enrollment.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.CONFLICT,
      description: 'Step not allowed in current state. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.GONE,
      description: 'Enrollment has expired. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.NOT_FOUND,
      description: 'Enrollment not found.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.TOO_MANY_REQUESTS,
      description: 'Per-IP rate limit exceeded.',
      schema: problemDetailsSchema,
    }),
  );
}

export function SwaggerSubmitBirthDate() {
  return applyDecorators(
    ApiBearerAuth('EnrollmentToken'),
    ApiOperation({
      summary: 'Submit birth date step',
      description:
        "Submits the customer's birth date (YYYY-MM-DD). The value is canonicalized before validation: strict format, real calendar date (including leap years), and no future date in Asia/Tehran calendar day. On success the enrollment advances to REFERRAL_CODE. Requires a valid enrollment access token with the `enrollment:advance` scope.",
    }),
    ApiParam({
      name: 'publicId',
      type: 'string',
      format: 'uuid',
      description: 'The enrollment public identifier returned from verify.',
    }),
    ApiBody({
      schema: birthDateStepJsonSchema,
      description:
        'Birth date in YYYY-MM-DD format. Must be a valid calendar date and not in the future (Asia/Tehran calendar day). Example: { "birthDate": "1990-01-31" }',
    }),
    ApiOkResponse({
      description: 'Step submitted successfully; enrollment advanced to REFERRAL_CODE.',
      schema: stepSubmissionResponseSchema,
    }),
    ApiBadRequestResponse({
      description: 'Validation failed; served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.UNAUTHORIZED,
      description:
        'Missing, invalid, or expired enrollment access token. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.FORBIDDEN,
      description:
        'Token lacks the required `enrollment:advance` scope or publicId does not match the authenticated enrollment.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.CONFLICT,
      description: 'Step not allowed in current state. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.GONE,
      description: 'Enrollment has expired. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.NOT_FOUND,
      description: 'Enrollment not found.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.TOO_MANY_REQUESTS,
      description: 'Per-IP rate limit exceeded.',
      schema: problemDetailsSchema,
    }),
  );
}

export function SwaggerSubmitReferralCode() {
  return applyDecorators(
    ApiBearerAuth('EnrollmentToken'),
    ApiOperation({
      summary: 'Submit referral code step',
      description:
        'Submits an optional referral code (max 20 characters). The value is canonicalized: trimmed, empty/whitespace becomes absent. On success the enrollment advances to USERNAME. Requires a valid enrollment access token with the `enrollment:advance` scope.',
    }),
    ApiParam({
      name: 'publicId',
      type: 'string',
      format: 'uuid',
      description: 'The enrollment public identifier returned from verify.',
    }),
    ApiBody({
      schema: referralCodeStepJsonSchema,
      description:
        'Optional referral code (max 20 characters). Empty/whitespace is treated as absent. Example: { "referralCode": "WELCOME2026" }',
    }),
    ApiOkResponse({
      description: 'Step submitted successfully; enrollment advanced to USERNAME.',
      schema: stepSubmissionResponseSchema,
    }),
    ApiBadRequestResponse({
      description: 'Validation failed; served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.UNAUTHORIZED,
      description:
        'Missing, invalid, or expired enrollment access token. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.FORBIDDEN,
      description:
        'Token lacks the required `enrollment:advance` scope or publicId does not match the authenticated enrollment.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.CONFLICT,
      description: 'Step not allowed in current state. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.GONE,
      description: 'Enrollment has expired. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.NOT_FOUND,
      description: 'Enrollment not found.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.TOO_MANY_REQUESTS,
      description: 'Per-IP rate limit exceeded.',
      schema: problemDetailsSchema,
    }),
  );
}

export function SwaggerSubmitUsername() {
  return applyDecorators(
    ApiBearerAuth('EnrollmentToken'),
    ApiOperation({
      summary: 'Submit username step',
      description:
        'Submits the desired username (3-30 lowercase alphanumeric with . _ -). The username is normalized to lowercase before persistence. On success the enrollment advances to PASSWORD. Requires a valid enrollment access token with the `enrollment:advance` scope.',
    }),
    ApiParam({
      name: 'publicId',
      type: 'string',
      format: 'uuid',
      description: 'The enrollment public identifier returned from verify.',
    }),
    ApiBody({
      schema: usernameStepJsonSchema,
      description:
        'Username in the validated format (lowercase, 3-30 chars, alphanumeric with . _ -).',
    }),
    ApiOkResponse({
      description: 'Step submitted successfully; enrollment advanced to PASSWORD.',
      schema: stepSubmissionResponseSchema,
    }),
    ApiBadRequestResponse({
      description: 'Validation failed; served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.UNAUTHORIZED,
      description:
        'Missing, invalid, or expired enrollment access token. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.FORBIDDEN,
      description:
        'Token lacks the required `enrollment:advance` scope or publicId does not match the authenticated enrollment.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.CONFLICT,
      description:
        'Step not allowed in current state, or username already taken. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.GONE,
      description: 'Enrollment has expired. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.NOT_FOUND,
      description: 'Enrollment not found.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.TOO_MANY_REQUESTS,
      description: 'Per-IP rate limit exceeded.',
      schema: problemDetailsSchema,
    }),
  );
}

export function SwaggerSubmitPassword() {
  return applyDecorators(
    ApiBearerAuth('EnrollmentToken'),
    ApiOperation({
      summary: 'Submit password step',
      description:
        'Submits the plaintext password (8-128 Unicode code points, allowed charset: Unicode letters, digits, ASCII punctuation/symbols, internal spaces). No complexity rules. The service hashes it with Argon2id (memory 19456 KiB, time cost 2, parallelism 1) before persisting. On success the enrollment advances to OCCUPATION. Requires a valid enrollment access token with the `enrollment:advance` scope.',
    }),
    ApiParam({
      name: 'publicId',
      type: 'string',
      format: 'uuid',
      description: 'The enrollment public identifier returned from verify.',
    }),
    ApiBody({
      schema: passwordStepJsonSchema,
      description:
        'Plaintext password (8-128 code points, Unicode letters/digits, ASCII punctuation/symbols, internal spaces allowed). Example uses a constructed value, not a real credential.',
    }),
    ApiOkResponse({
      description: 'Step submitted successfully; enrollment advanced to OCCUPATION.',
      schema: stepSubmissionResponseSchema,
    }),
    ApiBadRequestResponse({
      description: 'Validation failed; served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.UNAUTHORIZED,
      description:
        'Missing, invalid, or expired enrollment access token. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.FORBIDDEN,
      description:
        'Token lacks the required `enrollment:advance` scope or publicId does not match the authenticated enrollment.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.CONFLICT,
      description: 'Step not allowed in current state. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.GONE,
      description: 'Enrollment has expired. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.NOT_FOUND,
      description: 'Enrollment not found.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.TOO_MANY_REQUESTS,
      description: 'Per-IP rate limit exceeded.',
      schema: problemDetailsSchema,
    }),
  );
}

export function SwaggerSubmitOccupation() {
  return applyDecorators(
    ApiBearerAuth('EnrollmentToken'),
    ApiOperation({
      summary: 'Submit occupation step (catalog title)',
      description:
        "Submits the customer's occupation. The value must be an exact title from the approved catalog returned by GET /enrollments/occupations. On success the enrollment advances to VIDEO_VERIFICATION. Requires a valid enrollment access token with the `enrollment:advance` scope.",
    }),
    ApiParam({
      name: 'publicId',
      type: 'string',
      format: 'uuid',
      description: 'The enrollment public identifier returned from verify.',
    }),
    ApiBody({
      schema: occupationStepJsonSchema,
      description:
        'Exact occupation title from the catalog (e.g., "دانشجو", "برنامه‌نویس / متخصص فناوری اطلاعات (IT)").',
    }),
    ApiOkResponse({
      description: 'Step submitted successfully; enrollment advanced to VIDEO_VERIFICATION.',
      schema: stepSubmissionResponseSchema,
    }),
    ApiBadRequestResponse({
      description: 'Validation failed; served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.UNAUTHORIZED,
      description:
        'Missing, invalid, or expired enrollment access token. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.FORBIDDEN,
      description:
        'Token lacks the required `enrollment:advance` scope or publicId does not match the authenticated enrollment.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.CONFLICT,
      description: 'Step not allowed in current state. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.GONE,
      description: 'Enrollment has expired. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.NOT_FOUND,
      description: 'Enrollment not found.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.TOO_MANY_REQUESTS,
      description: 'Per-IP rate limit exceeded.',
      schema: problemDetailsSchema,
    }),
  );
}

export function SwaggerGetEnrollmentProgress() {
  return applyDecorators(
    ApiBearerAuth('EnrollmentToken'),
    ApiOperation({
      summary: 'Get enrollment progress',
      description:
        'Retrieves the current progress of the authenticated enrollment. Requires a valid enrollment access token with the `enrollment:progress` scope. The token is bound to the enrollment identified by the `publicId` path parameter; cross-enrollment access is prevented.',
    }),
    ApiParam({
      name: 'publicId',
      type: 'string',
      format: 'uuid',
      description: 'The enrollment public identifier returned from verify.',
    }),
    ApiOkResponse({
      description: 'Enrollment progress retrieved successfully.',
      schema: stepSubmissionResponseSchema,
    }),
    ApiResponse({
      status: HttpStatus.UNAUTHORIZED,
      description:
        'Missing, invalid, or expired enrollment access token. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.FORBIDDEN,
      description:
        'Token lacks the required `enrollment:progress` scope or publicId does not match the authenticated enrollment.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.GONE,
      description: 'Enrollment has expired and can no longer be continued.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.NOT_FOUND,
      description: 'Enrollment not found.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.TOO_MANY_REQUESTS,
      description: 'Per-IP rate limit exceeded.',
      schema: problemDetailsSchema,
    }),
  );
}

export function SwaggerCreateEnrollmentVideoChallenge() {
  return applyDecorators(
    ApiBearerAuth('EnrollmentToken'),
    ApiOperation({
      summary: 'Create or retrieve the active video challenge',
      description:
        'Returns the active five-minute spoken challenge or creates one. Challenges are limited to five per Enrollment in a rolling hour. An active upload Intent prevents challenge replacement. This does not complete Enrollment.',
    }),
    ApiHeader({ name: 'Idempotency-Key', required: true, schema: { type: 'string' } }),
    ApiParam({
      name: 'publicId',
      type: 'string',
      format: 'uuid',
      description: 'The enrollment public identifier returned from verify.',
    }),
    ApiOkResponse({
      description: 'Active challenge returned; standard success envelope.',
      schema: successEnvelopeSchema({
        type: 'object',
        properties: {
          challengeId: { type: 'string', format: 'uuid' },
          code: { type: 'string', pattern: '^[0-9]{4}$' },
          statement: { type: 'string' },
          expiresAt: { type: 'string', format: 'date-time' },
        },
        required: ['challengeId', 'code', 'statement', 'expiresAt'],
      }),
    }),
    ApiBadRequestResponse({
      description: 'Missing or invalid Idempotency-Key. Served as Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.UNAUTHORIZED,
      description: 'Invalid or missing enrollment access token.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.FORBIDDEN,
      description: 'Insufficient scope or Enrollment ownership mismatch.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.CONFLICT,
      description: 'An active upload Intent exists.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.TOO_MANY_REQUESTS,
      description: 'Challenge quota exceeded; Retry-After is returned.',
      schema: problemDetailsSchema,
    }),
  );
}

export function SwaggerCreateEnrollmentVideoUploadIntent() {
  return applyDecorators(
    ApiBearerAuth('EnrollmentToken'),
    ApiOperation({
      summary: 'Create or resume a direct video upload',
      description:
        'Creates one backend-owned staging Intent and returns a short-lived S3 Presigned POST. The API never receives the video body.',
    }),
    ApiHeader({ name: 'Idempotency-Key', required: true, schema: { type: 'string' } }),
    ApiParam({ name: 'publicId', type: 'string', format: 'uuid' }),
    ApiParam({ name: 'challengePublicId', type: 'string', format: 'uuid' }),
    ApiBody({ schema: videoUploadIntentJsonSchema }),
    ApiOkResponse({
      description: 'Presigned upload form and Intent status.',
      schema: successEnvelopeSchema({
        type: 'object',
        properties: {
          uploadIntentId: { type: 'string', format: 'uuid' },
          status: { type: 'string', enum: ['PENDING'] },
          upload: {
            type: 'object',
            properties: {
              url: { type: 'string', format: 'uri' },
              fields: { type: 'object', additionalProperties: { type: 'string' } },
            },
            required: ['url', 'fields'],
          },
          expiresAt: { type: 'string', format: 'date-time' },
          maxUploadSizeBytes: { type: 'integer' },
        },
        required: ['uploadIntentId', 'status', 'upload', 'expiresAt', 'maxUploadSizeBytes'],
      }),
    }),
    ApiBadRequestResponse({
      description: 'Invalid content type, size, or Idempotency-Key.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.UNAUTHORIZED,
      description: 'Invalid or missing enrollment access token.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.FORBIDDEN,
      description: 'Insufficient scope or Enrollment ownership mismatch.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.CONFLICT,
      description: 'Challenge is unavailable or another upload is active.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.GONE,
      description: 'Challenge has expired.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.TOO_MANY_REQUESTS,
      description: 'Upload attempt quota exceeded.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.SERVICE_UNAVAILABLE,
      description: 'Storage credentials or Silo are unavailable.',
      schema: problemDetailsSchema,
    }),
  );
}

export function SwaggerFinalizeEnrollmentVideoUpload() {
  return applyDecorators(
    ApiBearerAuth('EnrollmentToken'),
    ApiOperation({
      summary: 'Validate and finalize an Enrollment video upload',
      description:
        'Checks the staging object, downloads it through a bounded stream, validates container and stream metadata with FFprobe, conditionally copies it to the final prefix, then commits the Enrollment step under a fenced processing lease.',
    }),
    ApiHeader({ name: 'Idempotency-Key', required: true, schema: { type: 'string' } }),
    ApiParam({ name: 'publicId', type: 'string', format: 'uuid' }),
    ApiParam({ name: 'uploadIntentPublicId', type: 'string', format: 'uuid' }),
    ApiOkResponse({
      description: 'Video verified and Enrollment moved to review.',
      schema: successEnvelopeSchema({
        type: 'object',
        properties: {
          publicId: { type: 'string', format: 'uuid' },
          status: { type: 'string' },
          currentStep: { type: 'string' },
          expiresAt: { type: 'string', format: 'date-time' },
        },
        required: ['publicId', 'status', 'currentStep', 'expiresAt'],
      }),
    }),
    ApiResponse({
      status: HttpStatus.UNAUTHORIZED,
      description: 'Invalid or missing enrollment access token.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.FORBIDDEN,
      description: 'Insufficient scope or Enrollment ownership mismatch.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.CONFLICT,
      description: 'Intent is being processed, or the processing lease was lost.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.GONE,
      description: 'Upload Intent has expired.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      description: 'Uploaded media failed validation.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.SERVICE_UNAVAILABLE,
      description: 'Storage or FFprobe is unavailable; retry after Retry-After.',
      schema: problemDetailsSchema,
    }),
  );
}

export function SwaggerGetOccupationCatalog() {
  return applyDecorators(
    ApiBearerAuth('EnrollmentToken'),
    ApiOperation({
      summary: 'Get occupation catalog',
      description:
        'Returns the list of approved occupation titles and their categories. ' +
        'The client must send the exact title from this list when submitting ' +
        'the occupation step. Requires a valid enrollment access token with ' +
        'the `enrollment:advance` scope.',
    }),
    ApiOkResponse({
      description: 'List of approved occupations with titles and categories.',
      schema: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', example: 'برنامه‌نویس / متخصص فناوری اطلاعات (IT)' },
            category: { type: 'string', example: 'مشاغل آزاد، تخصصی و فنی' },
          },
          required: ['title', 'category'],
        },
      },
    }),
    ApiResponse({
      status: HttpStatus.UNAUTHORIZED,
      description:
        'Missing, invalid, or expired enrollment access token. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.FORBIDDEN,
      description:
        'Token lacks the required `enrollment:advance` scope. Served as RFC 9457 Problem Details.',
      schema: problemDetailsSchema,
    }),
    ApiResponse({
      status: HttpStatus.TOO_MANY_REQUESTS,
      description: 'Per-IP rate limit exceeded.',
      schema: problemDetailsSchema,
    }),
  );
}
