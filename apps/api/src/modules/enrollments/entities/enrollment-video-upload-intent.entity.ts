import { BigIntType } from '@mikro-orm/core';
import type { Opt } from '@mikro-orm/core';
import { Check, Entity, OneToOne, Property, Unique } from '@mikro-orm/decorators/legacy';

import { BaseEntity } from '#database/base.entity.js';

import {
  ENROLLMENT_VIDEO_CONTENT_TYPES,
  ENROLLMENT_VIDEO_MAX_SIZE_BYTES,
  ENROLLMENT_VIDEO_INTENT_PENDING_STATUS,
  ENROLLMENT_VIDEO_INTENT_PROCESSING_STATUS,
  ENROLLMENT_VIDEO_INTENT_SCHEMA_CONSTRAINTS,
  ENROLLMENT_VIDEO_INTENT_STATUSES,
  ENROLLMENT_VIDEO_INTENT_VERIFIED_STATUS,
  ENROLLMENT_VIDEO_FINAL_PREFIX,
  ENROLLMENT_VIDEO_STAGING_PREFIX,
  type EnrollmentVideoContentType,
  type EnrollmentVideoIntentStatus,
} from '#modules/enrollments/enrollment-video.constants.js';
import { EnrollmentVideoChallenge } from './enrollment-video-challenge.entity.js';

const checkValues = (values: readonly string[]): string =>
  values.map((value) => `'${value}'`).join(', ');

@Entity({ tableName: 'enrollment_video_upload_intents' })
@Check({
  name: ENROLLMENT_VIDEO_INTENT_SCHEMA_CONSTRAINTS.contentTypeValid,
  expression: `declared_content_type in (${checkValues(ENROLLMENT_VIDEO_CONTENT_TYPES)})`,
})
@Check({
  name: ENROLLMENT_VIDEO_INTENT_SCHEMA_CONSTRAINTS.sizeValid,
  expression: `declared_size_bytes > 0 AND declared_size_bytes <= ${ENROLLMENT_VIDEO_MAX_SIZE_BYTES}`,
})
@Check({
  name: ENROLLMENT_VIDEO_INTENT_SCHEMA_CONSTRAINTS.statusValid,
  expression: `status in (${checkValues(ENROLLMENT_VIDEO_INTENT_STATUSES)})`,
})
@Check({
  name: ENROLLMENT_VIDEO_INTENT_SCHEMA_CONSTRAINTS.stagingKeyPrefix,
  expression: `staging_object_key LIKE '${ENROLLMENT_VIDEO_STAGING_PREFIX}%'`,
})
@Check({
  name: ENROLLMENT_VIDEO_INTENT_SCHEMA_CONSTRAINTS.finalKeyPrefix,
  expression: `final_object_key LIKE '${ENROLLMENT_VIDEO_FINAL_PREFIX}%'`,
})
@Check({
  name: ENROLLMENT_VIDEO_INTENT_SCHEMA_CONSTRAINTS.leaseFieldsPaired,
  expression: '(processing_lease_token IS NULL) = (processing_lease_expires_at IS NULL)',
})
@Check({
  name: ENROLLMENT_VIDEO_INTENT_SCHEMA_CONSTRAINTS.processingRequiresLease,
  expression: `status <> '${ENROLLMENT_VIDEO_INTENT_PROCESSING_STATUS}' OR processing_lease_token IS NOT NULL`,
})
@Check({
  name: ENROLLMENT_VIDEO_INTENT_SCHEMA_CONSTRAINTS.verifiedRequiresTimestamp,
  expression: `status <> '${ENROLLMENT_VIDEO_INTENT_VERIFIED_STATUS}' OR verified_at IS NOT NULL`,
})
@Unique({
  name: ENROLLMENT_VIDEO_INTENT_SCHEMA_CONSTRAINTS.publicIdUnique,
  properties: ['publicId'],
})
export class EnrollmentVideoUploadIntent extends BaseEntity {
  @Property({ columnType: 'uuid', defaultRaw: 'uuidv7()' })
  publicId!: string;

  @OneToOne(() => EnrollmentVideoChallenge, { deleteRule: 'restrict' })
  challenge!: EnrollmentVideoChallenge;

  @Property({ columnType: 'text' })
  stagingObjectKey!: string;

  @Property({ columnType: 'text' })
  finalObjectKey!: string;

  @Property({ columnType: 'varchar(64)' })
  declaredContentType!: EnrollmentVideoContentType;

  @Property({ type: new BigIntType('number'), columnType: 'bigint' })
  declaredSizeBytes!: number;

  @Property({ columnType: 'varchar(16)', default: ENROLLMENT_VIDEO_INTENT_PENDING_STATUS })
  status: Opt<EnrollmentVideoIntentStatus> = ENROLLMENT_VIDEO_INTENT_PENDING_STATUS;

  @Property({ columnType: 'timestamptz(3)' })
  expiresAt!: Date;

  @Property({ columnType: 'uuid', nullable: true })
  processingLeaseToken: Opt<string> | null = null;

  @Property({ nullable: true, columnType: 'timestamptz(3)' })
  processingLeaseExpiresAt: Opt<Date> | null = null;

  @Property({ nullable: true, columnType: 'text' })
  sourceEtag: Opt<string> | null = null;

  @Property({ nullable: true, columnType: 'timestamptz(3)' })
  verifiedAt: Opt<Date> | null = null;
}
