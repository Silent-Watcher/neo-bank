import { ReflectMetadataProvider } from '@mikro-orm/decorators/legacy';
import { MikroORM } from '@mikro-orm/core';
import { PostgreSqlDriver } from '@mikro-orm/postgresql';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { BaseEntity } from '#database/base.entity.js';

import {
  ENROLLMENT_VIDEO_CHALLENGE_ISSUED_STATUS,
  ENROLLMENT_VIDEO_CHALLENGE_SCHEMA_CONSTRAINTS,
  ENROLLMENT_VIDEO_INTENT_PENDING_STATUS,
  ENROLLMENT_VIDEO_INTENT_SCHEMA_CONSTRAINTS,
  ENROLLMENT_VIDEO_MAX_SIZE_BYTES,
} from '#modules/enrollments/enrollment-video.constants.js';
import { Enrollment } from './enrollment.entity.js';
import { EnrollmentVideoChallenge } from './enrollment-video-challenge.entity.js';
import { EnrollmentVideoUploadIntent } from './enrollment-video-upload-intent.entity.js';

let orm: MikroORM;

beforeAll(async () => {
  orm = await MikroORM.init({
    driver: PostgreSqlDriver,
    dbName: 'enrollment-video-metadata',
    metadataProvider: ReflectMetadataProvider,
    entities: [BaseEntity, Enrollment, EnrollmentVideoChallenge, EnrollmentVideoUploadIntent],
  });
});

afterAll(async () => {
  await orm.close(true);
});

describe('Enrollment video entity metadata', () => {
  it('maps Challenge fields, enrollment relation, and approved active-challenge constraints', () => {
    const metadata = orm.em.getMetadata().get(EnrollmentVideoChallenge);

    expect(metadata.collection).toBe('enrollment_video_challenges');
    expect(metadata.properties['publicId'].columnTypes[0]).toBe('uuid');
    expect(metadata.properties['enrollment'].kind).toBe('m:1');
    expect(metadata.properties['enrollment'].deleteRule).toBe('restrict');
    expect(metadata.properties['code'].columnTypes[0]).toBe('varchar(4)');
    expect(metadata.properties['status'].columnTypes[0]).toBe('varchar(16)');
    expect(metadata.properties['status'].default).toBe(ENROLLMENT_VIDEO_CHALLENGE_ISSUED_STATUS);
    expect(metadata.properties['expiresAt'].columnTypes[0]).toBe('timestamptz(3)');
    expect(metadata.properties['consumedAt'].columnTypes[0]).toBe('timestamptz(3)');
    expect(metadata.checks?.map((check) => check.name)).toEqual(
      expect.arrayContaining(
        Object.values(ENROLLMENT_VIDEO_CHALLENGE_SCHEMA_CONSTRAINTS).slice(1, 5),
      ),
    );
    expect(metadata.uniques?.map((unique) => unique.name)).toContain(
      ENROLLMENT_VIDEO_CHALLENGE_SCHEMA_CONSTRAINTS.oneIssuedPerEnrollment,
    );
  });

  it('maps Upload Intent fields and preserves the one-intent-per-challenge relation', () => {
    const metadata = orm.em.getMetadata().get(EnrollmentVideoUploadIntent);

    expect(metadata.collection).toBe('enrollment_video_upload_intents');
    expect(metadata.properties['publicId'].columnTypes[0]).toBe('uuid');
    expect(metadata.properties['challenge'].kind).toBe('1:1');
    expect(metadata.properties['challenge'].deleteRule).toBe('restrict');
    expect(metadata.properties['declaredContentType'].columnTypes[0]).toBe('varchar(64)');
    expect(metadata.properties['declaredSizeBytes'].columnTypes[0]).toBe('bigint');
    expect(metadata.properties['declaredSizeBytes'].runtimeType).toBe('number');
    expect(metadata.properties['declaredSizeBytes'].nullable ?? false).toBe(false);
    expect(metadata.properties['status'].columnTypes[0]).toBe('varchar(16)');
    expect(metadata.properties['status'].default).toBe(ENROLLMENT_VIDEO_INTENT_PENDING_STATUS);
    expect(metadata.properties['expiresAt'].columnTypes[0]).toBe('timestamptz(3)');
    expect(metadata.properties['processingLeaseToken'].columnTypes[0]).toBe('uuid');
    expect(metadata.properties['processingLeaseExpiresAt'].columnTypes[0]).toBe('timestamptz(3)');
    expect(metadata.properties['sourceEtag'].columnTypes[0]).toBe('text');
    expect(metadata.properties['verifiedAt'].columnTypes[0]).toBe('timestamptz(3)');
    expect(metadata.checks?.map((check) => check.name)).toEqual(
      expect.arrayContaining(Object.values(ENROLLMENT_VIDEO_INTENT_SCHEMA_CONSTRAINTS).slice(1)),
    );
    expect(metadata.uniques?.map((unique) => unique.name)).toContain(
      ENROLLMENT_VIDEO_INTENT_SCHEMA_CONSTRAINTS.publicIdUnique,
    );
    expect(ENROLLMENT_VIDEO_MAX_SIZE_BYTES).toBe(20 * 1024 * 1024);
  });
});
