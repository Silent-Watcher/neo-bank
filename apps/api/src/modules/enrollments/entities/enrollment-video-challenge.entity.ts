import type { Opt } from '@mikro-orm/core';
import { Check, Entity, Index, ManyToOne, Property, Unique } from '@mikro-orm/decorators/legacy';

import { BaseEntity } from '#database/base.entity.js';

import {
  ENROLLMENT_VIDEO_CHALLENGE_CONSUMED_STATUS,
  ENROLLMENT_VIDEO_CHALLENGE_ISSUED_STATUS,
  ENROLLMENT_VIDEO_CHALLENGE_SCHEMA_CONSTRAINTS,
  ENROLLMENT_VIDEO_CHALLENGE_STATUSES,
  type EnrollmentVideoChallengeStatus,
} from '#modules/enrollments/enrollment-video.constants.js';
import { Enrollment } from './enrollment.entity.js';

const checkValues = (values: readonly string[]): string =>
  values.map((value) => `'${value}'`).join(', ');

@Entity({ tableName: 'enrollment_video_challenges' })
@Check({
  name: ENROLLMENT_VIDEO_CHALLENGE_SCHEMA_CONSTRAINTS.codeFormat,
  expression: `code ~ '^[0-9]{4}$'`,
})
@Check({
  name: ENROLLMENT_VIDEO_CHALLENGE_SCHEMA_CONSTRAINTS.statusValid,
  expression: `status in (${checkValues(ENROLLMENT_VIDEO_CHALLENGE_STATUSES)})`,
})
@Check({
  name: ENROLLMENT_VIDEO_CHALLENGE_SCHEMA_CONSTRAINTS.expirationAfterCreation,
  expression: 'expires_at > created_at',
})
@Check({
  name: ENROLLMENT_VIDEO_CHALLENGE_SCHEMA_CONSTRAINTS.consumedAtMatchesStatus,
  expression: `((status = '${ENROLLMENT_VIDEO_CHALLENGE_CONSUMED_STATUS}') AND consumed_at IS NOT NULL) OR ((status <> '${ENROLLMENT_VIDEO_CHALLENGE_CONSUMED_STATUS}') AND consumed_at IS NULL)`,
})
@Unique({
  name: ENROLLMENT_VIDEO_CHALLENGE_SCHEMA_CONSTRAINTS.publicIdUnique,
  properties: ['publicId'],
})
@Unique({
  name: ENROLLMENT_VIDEO_CHALLENGE_SCHEMA_CONSTRAINTS.oneIssuedPerEnrollment,
  properties: ['enrollment'],
  where: `status = '${ENROLLMENT_VIDEO_CHALLENGE_ISSUED_STATUS}'`,
})
@Index({
  name: 'enrollment_video_challenges_enrollment_created_at_index',
  properties: ['enrollment', 'createdAt'],
})
export class EnrollmentVideoChallenge extends BaseEntity {
  @Property({ columnType: 'uuid', defaultRaw: 'uuidv7()' })
  publicId!: string;

  @ManyToOne(() => Enrollment, { deleteRule: 'restrict' })
  enrollment!: Enrollment;

  @Property({ columnType: 'varchar(4)' })
  code!: string;

  @Property({ columnType: 'varchar(16)', default: ENROLLMENT_VIDEO_CHALLENGE_ISSUED_STATUS })
  status: Opt<EnrollmentVideoChallengeStatus> = ENROLLMENT_VIDEO_CHALLENGE_ISSUED_STATUS;

  @Property({ columnType: 'timestamptz(3)' })
  expiresAt!: Date;

  @Property({ nullable: true, columnType: 'timestamptz(3)' })
  consumedAt: Opt<Date> | null = null;
}
