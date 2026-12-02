import { i18nIssueMessage } from '@nestjs/i18n';
import { z } from 'zod';

import { ENROLLMENT_STEP_FIELD_MAX_LENGTHS } from '#modules/enrollments/enrollments.enums.js';
import {
  ENROLLMENT_VIDEO_CONTENT_TYPES,
  ENROLLMENT_VIDEO_MAX_SIZE_BYTES,
} from '#modules/enrollments/enrollment-video.constants.js';
import {
  FULL_NAME_PATTERN,
  NATIONAL_CODE_PATTERN,
  PASSWORD_ALLOWED_RE,
  normalizeFullName,
  normalizeNationalCode,
  nationalCodeChecksumValid,
  normalizeReferralCode,
  parseBirthDateLocal,
  normalizePassword,
  isBirthDateInFuture,
  normalizeUsername,
  isReservedUsername,
} from '#modules/enrollments/enrollments.input-validation.js';

import { toJsonSchemaObject, successEnvelopeSchema } from '#swagger/openapi.schemas.js';

const IRANIAN_MOBILE_PATTERN = /^09\d{9}$/;

// Normalizes common user spellings to the national mobile format before
// validation: surrounding whitespace is trimmed, and a +98 / 0098 / 98
// country code or an omitted leading zero are folded back to the 09 prefix.
// Everything else is left untouched so validation reports it, not masks it.
//
// Exported so the idempotency scope/fingerprint (enrollments.idempotency.ts)
// reuse the exact same normalization — the idempotency interceptor runs
// before pipes and sees the raw request body (ADR-039).
export function toNationalMobile(value: string): string {
  const trimmed = value.trim();

  if (trimmed.startsWith('+98')) return `0${trimmed.slice(3)}`;
  if (trimmed.startsWith('0098')) return `0${trimmed.slice(4)}`;
  if (trimmed.startsWith('98')) return `0${trimmed.slice(2)}`;
  if (/^9\d{9}$/.test(trimmed)) return `0${trimmed}`;

  return trimmed;
}

// Shared phone normalization + validation: transforms common spellings to
// the national mobile format, then validates. Reused by every enrollment
// request carrying a phone number so the normalization rules exist once.
export const phoneNumberSchema = z
  .string()
  .transform(toNationalMobile)
  .pipe(z.string().regex(IRANIAN_MOBILE_PATTERN, i18nIssueMessage('validation.phoneNumber')));

export const challengeRequestSchema = z
  .object({
    phoneNumber: phoneNumberSchema,
  })
  .strict();

export type ChallengeRequestBody = z.infer<typeof challengeRequestSchema>;

// The OTP is validated as an exact six-character numeric string: it must not
// be coerced to a number because leading zeros are significant.
export const verifyRequestSchema = z
  .object({
    phoneNumber: phoneNumberSchema,
    otp: z.string().regex(/^\d{6}$/, i18nIssueMessage('validation.otp')),
  })
  .strict();

export type VerifyRequestBody = z.infer<typeof verifyRequestSchema>;

// National Code: canonicalized (Persian/Arabic-Indic digits → ASCII, outer trim,
// exactly 10 ASCII digits, Iranian mod-11 checksum). One generic message.
// A single superRefine emits at most one issue so structural and checksum
// failures are indistinguishable.
const canonicalNationalCodeSchema = z
  .string()
  .transform(normalizeNationalCode)
  .pipe(
    z.string().superRefine((value, ctx) => {
      if (!NATIONAL_CODE_PATTERN.test(value) || !nationalCodeChecksumValid(value)) {
        ctx.addIssue({
          code: 'custom',
          message: i18nIssueMessage('validation.nationalCode'),
        });
      }
    }),
  );

export const nationalCodeStepSchema = z
  .object({
    nationalCode: canonicalNationalCodeSchema,
  })
  .strict();
export type NationalCodeStepBody = z.infer<typeof nationalCodeStepSchema>;

// Full Name: firstName + lastName. The normalizer maps accepted spellings onto
// one canonical form and the piped checks decide acceptance on that form
// (ADR-049), so a rejection is an ordinary translatable issue.
const canonicalNameSchema = (maxLength: number, message: string, example: string) =>
  z
    .string()
    .transform(normalizeFullName)
    .pipe(z.string().regex(FULL_NAME_PATTERN, message).max(maxLength, message).meta({ example }));

export const fullNameStepSchema = z
  .object({
    firstName: canonicalNameSchema(
      ENROLLMENT_STEP_FIELD_MAX_LENGTHS.firstName,
      i18nIssueMessage('validation.firstName'),
      '\u0639\u0644\u06CC', // علی
    ),
    lastName: canonicalNameSchema(
      ENROLLMENT_STEP_FIELD_MAX_LENGTHS.lastName,
      i18nIssueMessage('validation.lastName'),
      '\u0646\u0638\u0631\u06CC', // نظری
    ),
  })
  .strict();
export type FullNameStepBody = z.infer<typeof fullNameStepSchema>;

// Birth Date: YYYY-MM-DD (validated as ISO date string; native `date` column in DB).
// Canonicalized (strict format, real calendar date, no future date in Asia/Tehran).
const canonicalBirthDateSchema = z
  .string()
  .transform(parseBirthDateLocal)
  .pipe(
    z.string().superRefine((value, ctx) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        ctx.addIssue({
          code: 'custom',
          message: i18nIssueMessage('validation.birthDate'),
        });
        return;
      }
      if (isBirthDateInFuture(value, 'Asia/Tehran')) {
        ctx.addIssue({
          code: 'custom',
          message: i18nIssueMessage('validation.birthDate'),
        });
      }
    }),
  );

export const birthDateStepSchema = z
  .object({
    birthDate: canonicalBirthDateSchema,
  })
  .strict();
export type BirthDateStepBody = z.infer<typeof birthDateStepSchema>;

// Referral Code: optional opaque string, max 20 chars.
// Canonicalized (trim, empty/whitespace = null).
const canonicalReferralCodeSchema = z
  .string()
  .transform(normalizeReferralCode)
  .pipe(
    z
      .string()
      .max(
        ENROLLMENT_STEP_FIELD_MAX_LENGTHS.referralCode,
        i18nIssueMessage('validation.referralCode'),
      )
      .nullable(),
  );

export const referralCodeStepSchema = z
  .object({
    referralCode: canonicalReferralCodeSchema.optional(),
  })
  .strict();
export type ReferralCodeStepBody = z.infer<typeof referralCodeStepSchema>;

// Username: ASCII alphanumeric + underscore only (3-30), lowercased, no consecutive
// underscores, single leading/trailing underscore allowed, reserved names rejected.
// The application normalizes to lowercase before persistence (ADR-042 amendment).
const canonicalUsernameSchema = z
  .string()
  .transform(normalizeUsername)
  .pipe(
    z.string().superRefine((value, ctx) => {
      // ASCII charset check (before lowercase, the normalizer preserves original)
      if (!/^[A-Za-z0-9_]{3,30}$/.test(value)) {
        ctx.addIssue({
          code: 'custom',
          message: i18nIssueMessage('validation.username'),
        });
        return;
      }
      // No consecutive underscores
      if (value.includes('__')) {
        ctx.addIssue({
          code: 'custom',
          message: i18nIssueMessage('validation.username'),
        });
        return;
      }
      // Reserved names (after removing all underscores)
      if (isReservedUsername(value)) {
        ctx.addIssue({
          code: 'custom',
          message: i18nIssueMessage('validation.username'),
        });
        return;
      }
    }),
  );

export const usernameStepSchema = z
  .object({
    username: canonicalUsernameSchema,
  })
  .strict();
export type UsernameStepBody = z.infer<typeof usernameStepSchema>;

// Password: client provides plaintext; service hashes before persisting.
// Minimum 8 chars, max 128 code points, allowed charset, no complexity.
const canonicalPasswordSchema = z
  .string()
  .transform(normalizePassword)
  .pipe(
    z.string().superRefine((value, ctx) => {
      if (value.length < 8 || value.length > 128) {
        ctx.addIssue({
          code: value.length < 8 ? 'too_small' : 'too_big',
          minimum: 8,
          maximum: 128,
          inclusive: true,
          origin: 'string',
          message:
            value.length < 8
              ? i18nIssueMessage('validation.password.min')
              : i18nIssueMessage('validation.password.max'),
        });
        return;
      }
      if (!PASSWORD_ALLOWED_RE.test(value)) {
        ctx.addIssue({
          code: 'custom',
          message: i18nIssueMessage('validation.password.charset'),
        });
        return;
      }
    }),
  );

export const passwordStepSchema = z
  .object({
    password: canonicalPasswordSchema,
  })
  .strict();
export type PasswordStepBody = z.infer<typeof passwordStepSchema>;

// ---- Occupation Catalog (ADR-052) ----
// The occupation catalog is seeded in PostgreSQL (Migration20261201041249).
// The database is the single source of truth; the application keeps no
// hardcoded copy of the catalog. The schema only validates that the input
// is a non-empty string (after trimming) within the length contract. The
// service resolves the exact title against the `occupations.title` column
// and rejects titles not found in the catalog.

// Occupation: client must send the exact title from the catalog.
// The backend resolves the title to the internal occupation_id FK.
const canonicalOccupationSchema = z
  .string()
  .transform((value) => value.trim())
  .pipe(
    z
      .string()
      .min(1, i18nIssueMessage('validation.occupation'))
      .max(ENROLLMENT_STEP_FIELD_MAX_LENGTHS.occupation, i18nIssueMessage('validation.occupation')),
  );

export const occupationStepSchema = z
  .object({
    occupation: canonicalOccupationSchema,
  })
  .strict();
export type OccupationStepBody = z.infer<typeof occupationStepSchema>;

export const videoUploadIntentSchema = z
  .object({
    contentType: z.enum(ENROLLMENT_VIDEO_CONTENT_TYPES, {
      error: i18nIssueMessage('validation.videoContentType'),
    }),
    sizeBytes: z
      .number({ error: i18nIssueMessage('validation.videoSize') })
      .int(i18nIssueMessage('validation.videoSize'))
      .min(1, i18nIssueMessage('validation.videoSize'))
      .max(ENROLLMENT_VIDEO_MAX_SIZE_BYTES, i18nIssueMessage('validation.videoSize')),
  })
  .strict();
export type VideoUploadIntentBody = z.infer<typeof videoUploadIntentSchema>;

export const videoPublicIdSchema = z.uuid();

// ---- JSON Schema constants for Swagger documentation ----

export const challengeRequestJsonSchema = toJsonSchemaObject(challengeRequestSchema);
export const verifyRequestJsonSchema = toJsonSchemaObject(verifyRequestSchema);

export const nationalCodeStepJsonSchema = toJsonSchemaObject(nationalCodeStepSchema);
export const fullNameStepJsonSchema = toJsonSchemaObject(fullNameStepSchema);
export const birthDateStepJsonSchema = toJsonSchemaObject(birthDateStepSchema);
export const referralCodeStepJsonSchema = toJsonSchemaObject(referralCodeStepSchema);
export const usernameStepJsonSchema = toJsonSchemaObject(usernameStepSchema);
export const passwordStepJsonSchema = toJsonSchemaObject(passwordStepSchema);
export const occupationStepJsonSchema = toJsonSchemaObject(occupationStepSchema);
export const videoUploadIntentJsonSchema = toJsonSchemaObject(videoUploadIntentSchema);

export interface StepSubmissionResponse {
  publicId: string;
  status: string;
  currentStep: string;
  expiresAt: string;
}

export interface VerifyResponse {
  phoneNumber: string;
  publicId: string;
  accessToken: string;
  tokenType: string;
  expiresAt: string;
}

export const stepSubmissionResponseSchema = successEnvelopeSchema({
  type: 'object',
  properties: {
    publicId: { type: 'string', format: 'uuid', example: '018f4b2e-7c0a-7d3f-a5b9-1e2c3d4f5a6b' },
    status: {
      type: 'string',
      enum: ['INITIAL', 'IN_PROGRESS', 'PENDING_REVIEW', 'REJECTED', 'APPROVED', 'EXPIRED'],
    },
    currentStep: {
      type: 'string',
      enum: [
        'NATIONAL_CODE',
        'FULL_NAME',
        'BIRTH_DATE',
        'REFERRAL_CODE',
        'USERNAME',
        'PASSWORD',
        'OCCUPATION',
        'VIDEO_VERIFICATION',
        'COMPLETED',
      ],
    },
    expiresAt: { type: 'string', format: 'date-time' },
  },
  required: ['publicId', 'status', 'currentStep', 'expiresAt'],
});

export const verifyResponseJsonSchema = toJsonSchemaObject(
  z.object({
    phoneNumber: z.string().meta({ example: '09121234567' }),
    publicId: z.string().uuid().meta({ example: '018f4b2e-7c0a-7d3f-a5b9-1e2c3d4f5a6b' }),
    accessToken: z.string().meta({ example: 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0' }),
    tokenType: z.string().meta({ example: 'Bearer' }),
    expiresAt: z.string().datetime().meta({ example: '2026-11-27T10:30:00.000Z' }),
  }),
);
