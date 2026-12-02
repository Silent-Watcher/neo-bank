import type { I18nKey } from '@nestjs/i18n';

// Application-wide error codes. Only codes actually needed by the current
// behavior live here; business features add their own codes as they arrive.
export enum ErrorCode {
  ApplicationError = 'APPLICATION_ERROR',
  BadRequest = 'BAD_REQUEST',
  EnrollmentExpired = 'ENROLLMENT_EXPIRED',
  EnrollmentSessionLimitExceeded = 'ENROLLMENT_SESSION_LIMIT_EXCEEDED',
  EnrollmentStepNotAllowed = 'ENROLLMENT_STEP_NOT_ALLOWED',
  EnrollmentVideoChallengeExpired = 'ENROLLMENT_VIDEO_CHALLENGE_EXPIRED',
  EnrollmentVideoChallengeQuotaExceeded = 'ENROLLMENT_VIDEO_CHALLENGE_QUOTA_EXCEEDED',
  EnrollmentVideoIntentConflict = 'ENROLLMENT_VIDEO_INTENT_CONFLICT',
  EnrollmentVideoIntentQuotaExceeded = 'ENROLLMENT_VIDEO_INTENT_QUOTA_EXCEEDED',
  EnrollmentVideoNotReady = 'ENROLLMENT_VIDEO_NOT_READY',
  EnrollmentTokenExpired = 'ENROLLMENT_TOKEN_EXPIRED',
  EnrollmentTokenInvalid = 'ENROLLMENT_TOKEN_INVALID',
  EnrollmentScopeInsufficient = 'ENROLLMENT_SCOPE_INSUFFICIENT',
  Forbidden = 'FORBIDDEN',
  IdempotencyKeyInUse = 'IDEMPOTENCY_KEY_IN_USE',
  IdempotencyKeyInvalid = 'IDEMPOTENCY_KEY_INVALID',
  IdempotencyKeyRequired = 'IDEMPOTENCY_KEY_REQUIRED',
  IdempotencyKeyReused = 'IDEMPOTENCY_KEY_REUSED',
  IdempotencyRecordUnreadable = 'IDEMPOTENCY_RECORD_UNREADABLE',
  InvalidRequestId = 'INVALID_REQUEST_ID',
  NotFound = 'NOT_FOUND',
  OtpRateLimitExceeded = 'OTP_RATE_LIMIT_EXCEEDED',
  OtpVerificationFailed = 'OTP_VERIFICATION_FAILED',
  RateLimited = 'RATE_LIMITED',
  ServiceUnavailable = 'SERVICE_UNAVAILABLE',
  Unauthorized = 'UNAUTHORIZED',
  VersionConflict = 'VERSION_CONFLICT',
}

// Stable fallback codes for built-in HTTP exceptions, keyed by status.
const STATUS_ERROR_CODES: ReadonlyMap<number, ErrorCode> = new Map([
  [400, ErrorCode.BadRequest],
  [404, ErrorCode.NotFound],
  [429, ErrorCode.RateLimited],
  [503, ErrorCode.ServiceUnavailable],
]);

export function errorCodeForStatus(status: number): ErrorCode {
  return STATUS_ERROR_CODES.get(status) ?? ErrorCode.ApplicationError;
}

// Family-level Problem Types. Application-specific failures share the
// application-error family; ordinary HTTP errors carry no application-specific
// type and use RFC 9457's `about:blank`.
export const APPLICATION_ERROR_PROBLEM_TYPE = '/problems/application-error';

const ERROR_CODE_PROBLEM_TYPES: ReadonlyMap<ErrorCode, string> = new Map([
  [ErrorCode.ApplicationError, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.EnrollmentExpired, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.EnrollmentSessionLimitExceeded, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.EnrollmentStepNotAllowed, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.EnrollmentVideoChallengeExpired, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.EnrollmentVideoChallengeQuotaExceeded, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.EnrollmentVideoIntentConflict, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.EnrollmentVideoIntentQuotaExceeded, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.EnrollmentVideoNotReady, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.EnrollmentTokenExpired, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.EnrollmentTokenInvalid, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.EnrollmentScopeInsufficient, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.Forbidden, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.IdempotencyKeyInUse, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.IdempotencyKeyInvalid, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.IdempotencyKeyRequired, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.IdempotencyKeyReused, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.IdempotencyRecordUnreadable, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.InvalidRequestId, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.OtpRateLimitExceeded, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.OtpVerificationFailed, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.RateLimited, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.ServiceUnavailable, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.Unauthorized, APPLICATION_ERROR_PROBLEM_TYPE],
  [ErrorCode.VersionConflict, APPLICATION_ERROR_PROBLEM_TYPE],
]);

export function problemTypeForErrorCode(code: ErrorCode): string | undefined {
  return ERROR_CODE_PROBLEM_TYPES.get(code);
}

// Stable, human-readable titles for application-specific Problem Types,
// keyed by the family's representative codes.
const ERROR_CODE_TITLES: ReadonlyMap<ErrorCode, string> = new Map([
  [ErrorCode.ApplicationError, 'Application Error'],
  [ErrorCode.EnrollmentExpired, 'Enrollment Expired'],
  [ErrorCode.EnrollmentSessionLimitExceeded, 'Session Limit Exceeded'],
  [ErrorCode.EnrollmentStepNotAllowed, 'Enrollment Step Not Allowed'],
  [ErrorCode.EnrollmentVideoChallengeExpired, 'Video Challenge Expired'],
  [ErrorCode.EnrollmentVideoChallengeQuotaExceeded, 'Video Challenge Limit Reached'],
  [ErrorCode.EnrollmentVideoIntentConflict, 'Video Upload Already Active'],
  [ErrorCode.EnrollmentVideoIntentQuotaExceeded, 'Video Upload Limit Reached'],
  [ErrorCode.EnrollmentVideoNotReady, 'Video Verification Not Ready'],
  [ErrorCode.EnrollmentTokenExpired, 'Token Expired'],
  [ErrorCode.EnrollmentTokenInvalid, 'Invalid Token'],
  [ErrorCode.EnrollmentScopeInsufficient, 'Insufficient Scope'],
  [ErrorCode.Forbidden, 'Forbidden'],
  [ErrorCode.IdempotencyKeyInUse, 'Idempotency Key In Use'],
  [ErrorCode.IdempotencyKeyInvalid, 'Invalid Idempotency Key'],
  [ErrorCode.IdempotencyKeyRequired, 'Idempotency Key Required'],
  [ErrorCode.IdempotencyKeyReused, 'Idempotency Key Reused'],
  [ErrorCode.IdempotencyRecordUnreadable, 'Idempotency Record Unreadable'],
  [ErrorCode.InvalidRequestId, 'Invalid Request Id'],
  [ErrorCode.OtpRateLimitExceeded, 'Too Many Requests'],
  [ErrorCode.OtpVerificationFailed, 'Verification Failed'],
  [ErrorCode.RateLimited, 'Too Many Requests'],
  [ErrorCode.ServiceUnavailable, 'Service Unavailable'],
  [ErrorCode.Unauthorized, 'Unauthorized'],
  [ErrorCode.VersionConflict, 'Version Conflict'],
]);

export function titleForErrorCode(code: ErrorCode): string | undefined {
  return ERROR_CODE_TITLES.get(code);
}

// Catalog keys for the translated titles (ADR-021). `buildProblemDetails`
// emits the English title above; the exception filter replaces it with the
// message for the request's locale. Codes without an application-specific
// title (`BadRequest`, `NotFound`, `ServiceUnavailable`, `Unauthorized`,
// `RateLimited`) are absent by design: the filter then falls back to the
// status-based `errors.status.*` keys, which serve as the title source for those codes.
const ERROR_CODE_TITLE_KEYS: ReadonlyMap<ErrorCode, I18nKey> = new Map([
  [ErrorCode.ApplicationError, 'errors.titles.applicationError'],
  [ErrorCode.EnrollmentExpired, 'errors.titles.enrollmentExpired'],
  [ErrorCode.EnrollmentSessionLimitExceeded, 'errors.titles.enrollmentSessionLimitExceeded'],
  [ErrorCode.EnrollmentStepNotAllowed, 'errors.titles.enrollmentStepNotAllowed'],
  [ErrorCode.EnrollmentVideoChallengeExpired, 'errors.titles.enrollmentVideoChallengeExpired'],
  [
    ErrorCode.EnrollmentVideoChallengeQuotaExceeded,
    'errors.titles.enrollmentVideoChallengeQuotaExceeded',
  ],
  [ErrorCode.EnrollmentVideoIntentConflict, 'errors.titles.enrollmentVideoIntentConflict'],
  [
    ErrorCode.EnrollmentVideoIntentQuotaExceeded,
    'errors.titles.enrollmentVideoIntentQuotaExceeded',
  ],
  [ErrorCode.EnrollmentVideoNotReady, 'errors.titles.enrollmentVideoNotReady'],
  [ErrorCode.EnrollmentTokenExpired, 'errors.titles.enrollmentTokenExpired'],
  [ErrorCode.EnrollmentTokenInvalid, 'errors.titles.enrollmentTokenInvalid'],
  [ErrorCode.EnrollmentScopeInsufficient, 'errors.titles.enrollmentScopeInsufficient'],
  [ErrorCode.Forbidden, 'errors.titles.forbidden'],
  [ErrorCode.IdempotencyKeyInUse, 'errors.titles.idempotencyKeyInUse'],
  [ErrorCode.IdempotencyKeyInvalid, 'errors.titles.idempotencyKeyInvalid'],
  [ErrorCode.IdempotencyKeyRequired, 'errors.titles.idempotencyKeyRequired'],
  [ErrorCode.IdempotencyKeyReused, 'errors.titles.idempotencyKeyReused'],
  [ErrorCode.IdempotencyRecordUnreadable, 'errors.titles.idempotencyRecordUnreadable'],
  [ErrorCode.InvalidRequestId, 'errors.titles.invalidRequestId'],
  [ErrorCode.OtpRateLimitExceeded, 'errors.titles.otpRateLimitExceeded'],
  [ErrorCode.OtpVerificationFailed, 'errors.titles.otpVerificationFailed'],
  [ErrorCode.VersionConflict, 'errors.titles.versionConflict'],
]);

export function titleKeyForErrorCode(code: ErrorCode): I18nKey | undefined {
  return ERROR_CODE_TITLE_KEYS.get(code);
}
