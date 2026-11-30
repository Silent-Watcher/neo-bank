/**
 * Enrollment lifecycle vocabulary (ADR-041): the single source of the
 * persisted status/step values. Stored values equal their identifiers, and
 * the database CHECK constraints are composed from these arrays — no value
 * list is ever duplicated. Order is significant for `ENROLLMENT_STEPS`: it
 * encodes the onboarding form sequence (master prompt §7.4).
 */

export const ENROLLMENT_STATUSES = [
  'INITIAL',
  'IN_PROGRESS',
  'PENDING_REVIEW',
  'REJECTED',
  'APPROVED',
  'EXPIRED',
] as const;

export type EnrollmentStatus = (typeof ENROLLMENT_STATUSES)[number];

/** The only statuses that can expire (master prompt §7.3). */
export const EXPIRABLE_ENROLLMENT_STATUSES = [
  'INITIAL',
  'IN_PROGRESS',
] as const satisfies readonly EnrollmentStatus[];

/**
 * The incomplete lifecycle statuses as a set: exactly the expirable ones and
 * exactly the step-receptive ones (CR-02 fix: shared Set for type-safe
 * membership checks instead of unsafe `as never` casts).
 */
export const INCOMPLETE_ENROLLMENT_STATUSES = new Set<EnrollmentStatus>(
  EXPIRABLE_ENROLLMENT_STATUSES,
);

export const ENROLLMENT_STEPS = [
  'NATIONAL_CODE',
  'FULL_NAME',
  'BIRTH_DATE',
  'REFERRAL_CODE',
  'USERNAME',
  'PASSWORD',
  'OCCUPATION',
  'VIDEO_VERIFICATION',
  'COMPLETED',
] as const;

export type EnrollmentStep = (typeof ENROLLMENT_STEPS)[number];

/** A new Enrollment starts here (column default). */
export const ENROLLMENT_INITIAL_STATUS: EnrollmentStatus = 'INITIAL';
export const ENROLLMENT_INITIAL_STEP: EnrollmentStep = 'NATIONAL_CODE';

/** The first submitted step moves the enrollment into the working state. */
export const ENROLLMENT_STATUS_IN_PROGRESS: EnrollmentStatus = 'IN_PROGRESS';
/** Completing VIDEO_VERIFICATION moves the enrollment into review. */
export const ENROLLMENT_STATUS_PENDING_REVIEW: EnrollmentStatus = 'PENDING_REVIEW';

/** The last form step; completing it moves the enrollment to review. */
export const ENROLLMENT_STEP_VIDEO_VERIFICATION: EnrollmentStep = 'VIDEO_VERIFICATION';
/** Completion marker (master prompt §7.4) — never a client-submittable step. */
export const ENROLLMENT_STEP_COMPLETED: EnrollmentStep = 'COMPLETED';

/** The only status that releases the phone number (ADR-041). */
export const ENROLLMENT_STATUS_EXPIRED: EnrollmentStatus = 'EXPIRED';

/** Fixed Enrollment lifetime (master prompt §3.2): creation instant + 24 hours. */
export const ENROLLMENT_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Schema constraint/index identifiers (ADR-041/042). Single source: the
 * entity decorators and both verification specs reference these constants;
 * the applied migrations carry identical literals — migrations are immutable
 * and are never regenerated from these constants (ADR-033).
 */
export const ENROLLMENT_SCHEMA_CONSTRAINT_NAMES = {
  phoneNumberFormat: 'enrollments_phone_number_format',
  publicIdUuidv7: 'enrollments_public_id_uuidv7',
  statusValid: 'enrollments_status_valid',
  currentStepValid: 'enrollments_current_step_valid',
  phoneActiveUnique: 'enrollments_phone_active_unique',
  publicIdUnique: 'enrollments_public_id_unique',
  nationalCodeFormat: 'enrollments_national_code_format',
  usernameFormat: 'enrollments_username_format',
  firstNameLength: 'enrollments_first_name_length',
  lastNameLength: 'enrollments_last_name_length',
  referralCodeLength: 'enrollments_referral_code_length',
  occupationLength: 'enrollments_occupation_length',
  videoKeyLength: 'enrollments_video_key_length',
  nationalCodeActiveUnique: 'enrollments_national_code_active_unique',
  usernameActiveUnique: 'enrollments_username_active_unique',
  passwordHashLength: 'enrollments_password_hash_length',
} as const;

/**
 * Stored format contracts (ADR-042): the SQL CHECK expressions compose from
 * these strings and the application validators (Phase 6 step submission)
 * derive their patterns from the same source. The pre-existing Zod phone
 * pattern (`enrollments.schema.ts`) converges onto
 * `ENROLLMENT_PHONE_NUMBER_FORMAT` in Phase 6 (DEFERRED _061 entry 1); until
 * then it is the one known duplicate.
 */
export const ENROLLMENT_NATIONAL_CODE_FORMAT = '^[0-9]{10}$';
export const ENROLLMENT_USERNAME_FORMAT = '^[a-z0-9_]{3,30}$';
export const ENROLLMENT_USERNAME_NO_DOUBLE_UNDERSCORE = "!~ '__'";
export const ENROLLMENT_PHONE_NUMBER_FORMAT = '^09[0-9]{9}$';

/**
 * Reserved usernames (ADR-051, Phase 4): canonical lowercase entries,
 * deduplicated. Checked by exact equality after removing all underscores
 * from the submitted username (e.g. `a_d_m_i_n` → `admin`).
 */
export const RESERVED_USERNAMES = [
  'admin',
  'administrator',
  'admins',
  'superadmin',
  'root',
  'support',
  'help',
  'helpdesk',
  'customerservice',
  'contact',
  'info',
  'security',
  'moderator',
  'mod',
  'staff',
  'operator',
  'system',
  'sys',
  'service',
  'services',
  'api',
  'webmaster',
  'postmaster',
  'noreply',
  'operations',
  'finance',
  'billing',
  'compliance',
  'risk',
  'fraud',
  'official',
  'verified',
  'neobank',
  'null',
  'undefined',
  'anonymous',
  'guest',
  'test',
] as const;

/**
 * Prose-field length contracts (ADR-042, master prompt §7.5): consumed by
 * the entity CHECK composition and the Phase 6 Zod schemas.
 */
export const ENROLLMENT_STEP_FIELD_MAX_LENGTHS = {
  firstName: 50,
  lastName: 50,
  referralCode: 20,
  occupation: 100,
  videoKey: 500,
} as const;

/**
 * Argon2id parameters (OWASP minimum, ADR-043): the single source for the
 * password hashing configuration. Set explicitly — never rely on library
 * defaults. Memory cost is in KiB; 19456 KiB = 19 MiB per hash operation.
 */
export const ARGON2_MEMORY_COST = 19456;
export const ARGON2_TIME_COST = 2;
export const ARGON2_PARALLELISM = 1;

/**
 * Password hash length contract (ADR-043): an Argon2id PHC string
 * (`$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>`) is ~98 chars; 255 gives
 * generous margin for future parameter or algorithm changes.
 */
export const PASSWORD_HASH_MAX_LENGTH = 255;

/**
 * Maximum active enrollment access tokens per enrollment (ADR-047).
 * REJECT_NEW policy: sixth issuance is rejected, existing tokens are never evicted.
 */
export const MAX_ACTIVE_ENROLLMENT_TOKENS = 5;

/**
 * Maximum token lifetime: 24 hours (absolute, no sliding, no refresh).
 * Per ADR-045: tokenExpiresAt = min(issuedAt + 24h, enrollment.expiresAt)
 */
export const ENROLLMENT_TOKEN_MAX_TTL_MS = 24 * 60 * 60 * 1000;
