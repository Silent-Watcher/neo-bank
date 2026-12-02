export const ENROLLMENT_VIDEO_CHALLENGE_STATUSES = ['ISSUED', 'CONSUMED', 'EXPIRED'] as const;
export type EnrollmentVideoChallengeStatus = (typeof ENROLLMENT_VIDEO_CHALLENGE_STATUSES)[number];

export const ENROLLMENT_VIDEO_CHALLENGE_ISSUED_STATUS: EnrollmentVideoChallengeStatus = 'ISSUED';
export const ENROLLMENT_VIDEO_CHALLENGE_CONSUMED_STATUS: EnrollmentVideoChallengeStatus =
  'CONSUMED';
export const ENROLLMENT_VIDEO_CHALLENGE_EXPIRED_STATUS: EnrollmentVideoChallengeStatus = 'EXPIRED';

export const ENROLLMENT_VIDEO_INTENT_STATUSES = [
  'PENDING',
  'PROCESSING',
  'VERIFIED',
  'EXPIRED',
  'FAILED',
] as const;
export type EnrollmentVideoIntentStatus = (typeof ENROLLMENT_VIDEO_INTENT_STATUSES)[number];

export const ENROLLMENT_VIDEO_INTENT_PENDING_STATUS: EnrollmentVideoIntentStatus = 'PENDING';
export const ENROLLMENT_VIDEO_INTENT_PROCESSING_STATUS: EnrollmentVideoIntentStatus = 'PROCESSING';
export const ENROLLMENT_VIDEO_INTENT_VERIFIED_STATUS: EnrollmentVideoIntentStatus = 'VERIFIED';
export const ENROLLMENT_VIDEO_INTENT_EXPIRED_STATUS: EnrollmentVideoIntentStatus = 'EXPIRED';
export const ENROLLMENT_VIDEO_INTENT_FAILED_STATUS: EnrollmentVideoIntentStatus = 'FAILED';

export const ENROLLMENT_VIDEO_CONTENT_TYPES = ['video/webm', 'video/mp4'] as const;
export type EnrollmentVideoContentType = (typeof ENROLLMENT_VIDEO_CONTENT_TYPES)[number];

export const ENROLLMENT_VIDEO_MAX_SIZE_BYTES = 20 * 1024 * 1024;
export const ENROLLMENT_VIDEO_STAGING_PREFIX = 'staging/';
export const ENROLLMENT_VIDEO_FINAL_PREFIX = 'videos/';

export const ENROLLMENT_VIDEO_CHALLENGE_SCHEMA_CONSTRAINTS = {
  publicIdUnique: 'enrollment_video_challenges_public_id_unique',
  codeFormat: 'enrollment_video_challenges_code_format',
  statusValid: 'enrollment_video_challenges_status_valid',
  expirationAfterCreation: 'enrollment_video_challenges_expiration_after_creation',
  consumedAtMatchesStatus: 'enrollment_video_challenges_consumed_at_matches_status',
  oneIssuedPerEnrollment: 'enrollment_video_challenges_one_issued_per_enrollment',
} as const;

export const ENROLLMENT_VIDEO_INTENT_SCHEMA_CONSTRAINTS = {
  publicIdUnique: 'enrollment_video_upload_intents_public_id_unique',
  contentTypeValid: 'enrollment_video_upload_intents_content_type_valid',
  sizeValid: 'enrollment_video_upload_intents_size_valid',
  statusValid: 'enrollment_video_upload_intents_status_valid',
  stagingKeyPrefix: 'enrollment_video_upload_intents_staging_key_prefix',
  finalKeyPrefix: 'enrollment_video_upload_intents_final_key_prefix',
  leaseFieldsPaired: 'enrollment_video_upload_intents_lease_fields_paired',
  processingRequiresLease: 'enrollment_video_upload_intents_processing_requires_lease',
  verifiedRequiresTimestamp: 'enrollment_video_upload_intents_verified_requires_timestamp',
} as const;
