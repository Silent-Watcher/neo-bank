import { randomInt, randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { EntityManager, LockMode } from '@mikro-orm/core';
import { I18nService } from '@nestjs/i18n';

import { AppHttpException } from '#errors/app-http.exception.js';
import { ErrorCode } from '#errors/error.code.js';
import { Enrollment } from '#modules/enrollments/entities/enrollment.entity.js';
import { EnrollmentVideoChallenge } from '#modules/enrollments/entities/enrollment-video-challenge.entity.js';
import { EnrollmentVideoUploadIntent } from '#modules/enrollments/entities/enrollment-video-upload-intent.entity.js';
import { ENROLLMENT_STEP_VIDEO_VERIFICATION } from '#modules/enrollments/enrollments.enums.js';
import { VideoStorageService } from '#src/shared/video-storage/video-storage.service.js';
import {
  VIDEO_MIN_RETRY_AFTER_SECONDS,
  VIDEO_STORAGE_RETRY_AFTER_SECONDS,
} from '#src/shared/video-storage/video-storage.constants.js';
import {
  ENROLLMENT_VIDEO_CONTENT_TYPES,
  ENROLLMENT_VIDEO_CHALLENGE_CONSUMED_STATUS,
  ENROLLMENT_VIDEO_CHALLENGE_EXPIRED_STATUS,
  ENROLLMENT_VIDEO_CHALLENGE_ISSUED_STATUS,
  ENROLLMENT_VIDEO_INTENT_PENDING_STATUS,
  ENROLLMENT_VIDEO_INTENT_PROCESSING_STATUS,
  ENROLLMENT_VIDEO_MAX_SIZE_BYTES,
  ENROLLMENT_VIDEO_STAGING_PREFIX,
  ENROLLMENT_VIDEO_FINAL_PREFIX,
} from '#modules/enrollments/enrollment-video.constants.js';

const VIDEO_CHALLENGE_CODE_RANGE = 10_000;
const VIDEO_CHALLENGE_TTL_MS = 5 * 60 * 1_000;
const VIDEO_CHALLENGE_QUOTA_COUNT = 5;
const VIDEO_CHALLENGE_QUOTA_WINDOW_MS = 60 * 60 * 1_000;
const VIDEO_INTENT_QUOTA_COUNT = 5;
const VIDEO_UPLOAD_INTENT_TTL_MS = 10 * 60 * 1_000;
const VIDEO_CONTENT_TYPE_EXTENSIONS = { 'video/webm': 'webm', 'video/mp4': 'mp4' } as const;

@Injectable()
export class EnrollmentVideoService {
  constructor(
    @Inject(EntityManager) private readonly em: EntityManager,
    private readonly i18n: I18nService,
    private readonly videoStorage: VideoStorageService,
  ) {}

  async createChallenge(enrollmentId: string): Promise<{
    challengeId: string;
    code: string;
    statement: string;
    expiresAt: string;
  }> {
    return this.em.transactional(async (tx) => {
      const enrollment = await tx.findOneOrFail(
        Enrollment,
        { id: enrollmentId },
        { lockMode: LockMode.PESSIMISTIC_WRITE },
      );
      const activeIntent = await tx.findOne(EnrollmentVideoUploadIntent, {
        challenge: { enrollment: enrollmentId },
        status: {
          $in: [ENROLLMENT_VIDEO_INTENT_PENDING_STATUS, ENROLLMENT_VIDEO_INTENT_PROCESSING_STATUS],
        },
      });
      if (activeIntent !== null) {
        throw new AppHttpException(
          ErrorCode.EnrollmentVideoIntentConflict,
          this.i18n.t('errors.details.enrollmentVideoIntentConflict'),
          HttpStatus.CONFLICT,
        );
      }

      if (enrollment.currentStep !== ENROLLMENT_STEP_VIDEO_VERIFICATION) {
        throw new AppHttpException(
          ErrorCode.EnrollmentStepNotAllowed,
          this.i18n.t('enrollment.stepNotAllowed'),
          HttpStatus.CONFLICT,
        );
      }

      const now = new Date();
      const activeChallenge = await tx.findOne(EnrollmentVideoChallenge, {
        enrollment: enrollmentId,
        status: ENROLLMENT_VIDEO_CHALLENGE_ISSUED_STATUS,
      });
      if (activeChallenge !== null && activeChallenge.expiresAt > now) {
        return this.toChallengeResponse(activeChallenge, enrollment.firstName, enrollment.lastName);
      }
      if (activeChallenge !== null)
        activeChallenge.status = ENROLLMENT_VIDEO_CHALLENGE_EXPIRED_STATUS;

      const quotaStart = new Date(now.getTime() - VIDEO_CHALLENGE_QUOTA_WINDOW_MS);
      const issuedCount = await tx.count(EnrollmentVideoChallenge, {
        enrollment: enrollmentId,
        createdAt: { $gte: quotaStart },
      });
      if (issuedCount >= VIDEO_CHALLENGE_QUOTA_COUNT) {
        const oldest = await tx.findOne(
          EnrollmentVideoChallenge,
          { enrollment: enrollmentId, createdAt: { $gte: quotaStart } },
          { orderBy: { createdAt: 'ASC' } },
        );
        const retryAfterSeconds = Math.max(
          VIDEO_MIN_RETRY_AFTER_SECONDS,
          Math.ceil(
            ((oldest?.createdAt.getTime() ?? now.getTime()) +
              VIDEO_CHALLENGE_QUOTA_WINDOW_MS -
              now.getTime()) /
              1_000,
          ),
        );
        throw new AppHttpException(
          ErrorCode.EnrollmentVideoChallengeQuotaExceeded,
          this.i18n.t('errors.details.enrollmentVideoChallengeQuotaExceeded'),
          HttpStatus.TOO_MANY_REQUESTS,
          { 'Retry-After': String(retryAfterSeconds) },
        );
      }

      const challenge = tx.create(EnrollmentVideoChallenge, {
        publicId: randomUUID(),
        enrollment,
        code: randomInt(VIDEO_CHALLENGE_CODE_RANGE).toString().padStart(4, '0'),
        status: ENROLLMENT_VIDEO_CHALLENGE_ISSUED_STATUS,
        expiresAt: new Date(now.getTime() + VIDEO_CHALLENGE_TTL_MS),
      });
      await tx.flush();
      return this.toChallengeResponse(challenge, enrollment.firstName, enrollment.lastName);
    });
  }

  async createUploadIntent(
    enrollmentId: string,
    challengePublicId: string,
    contentType: (typeof ENROLLMENT_VIDEO_CONTENT_TYPES)[number],
    sizeBytes: number,
  ) {
    if (
      !Number.isSafeInteger(sizeBytes) ||
      sizeBytes <= 0 ||
      sizeBytes > ENROLLMENT_VIDEO_MAX_SIZE_BYTES
    ) {
      throw new AppHttpException(
        ErrorCode.BadRequest,
        this.i18n.t('errors.details.enrollmentVideoNotReady'),
        HttpStatus.BAD_REQUEST,
      );
    }

    const snapshot = await this.em.transactional(async (tx) => {
      const enrollment = await tx.findOneOrFail(
        Enrollment,
        { id: enrollmentId },
        { lockMode: LockMode.PESSIMISTIC_WRITE },
      );
      if (enrollment.currentStep !== ENROLLMENT_STEP_VIDEO_VERIFICATION) {
        throw new AppHttpException(
          ErrorCode.EnrollmentStepNotAllowed,
          this.i18n.t('enrollment.stepNotAllowed'),
          HttpStatus.CONFLICT,
        );
      }

      const activeIntent = await tx.findOne(EnrollmentVideoUploadIntent, {
        challenge: { enrollment: enrollmentId },
        status: {
          $in: [ENROLLMENT_VIDEO_INTENT_PENDING_STATUS, ENROLLMENT_VIDEO_INTENT_PROCESSING_STATUS],
        },
      });
      if (activeIntent?.status === ENROLLMENT_VIDEO_INTENT_PROCESSING_STATUS) {
        throw new AppHttpException(
          ErrorCode.EnrollmentVideoIntentConflict,
          this.i18n.t('errors.details.enrollmentVideoIntentConflict'),
          HttpStatus.CONFLICT,
        );
      }

      const challenge = await tx.findOne(EnrollmentVideoChallenge, {
        publicId: challengePublicId,
        enrollment: enrollmentId,
      });
      if (challenge === null) {
        throw new AppHttpException(
          ErrorCode.NotFound,
          this.i18n.t('errors.details.enrollmentVideoNotReady'),
          HttpStatus.NOT_FOUND,
        );
      }

      const now = new Date();
      if (activeIntent !== null) {
        if (
          activeIntent.challenge.id !== challenge.id ||
          activeIntent.declaredContentType !== contentType ||
          activeIntent.declaredSizeBytes !== sizeBytes
        ) {
          throw new AppHttpException(
            ErrorCode.EnrollmentVideoIntentConflict,
            this.i18n.t('errors.details.enrollmentVideoIntentConflict'),
            HttpStatus.CONFLICT,
          );
        }
        activeIntent.expiresAt = new Date(now.getTime() + VIDEO_UPLOAD_INTENT_TTL_MS);
        await tx.flush();
        return activeIntent;
      }

      if (
        challenge.status !== ENROLLMENT_VIDEO_CHALLENGE_ISSUED_STATUS ||
        challenge.expiresAt <= now
      ) {
        if (challenge.status === ENROLLMENT_VIDEO_CHALLENGE_ISSUED_STATUS) {
          challenge.status = ENROLLMENT_VIDEO_CHALLENGE_EXPIRED_STATUS;
          await tx.flush();
        }
        throw new AppHttpException(
          ErrorCode.EnrollmentVideoChallengeExpired,
          this.i18n.t('errors.details.enrollmentVideoChallengeExpired'),
          HttpStatus.GONE,
        );
      }

      const intentCount = await tx.count(EnrollmentVideoUploadIntent, {
        challenge: { enrollment: enrollmentId },
      });
      if (intentCount >= VIDEO_INTENT_QUOTA_COUNT) {
        throw new AppHttpException(
          ErrorCode.EnrollmentVideoIntentQuotaExceeded,
          this.i18n.t('errors.details.enrollmentVideoIntentQuotaExceeded'),
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      const uploadId = randomUUID();
      const [year, month, day] = now.toISOString().slice(0, 10).split('-');
      const extension = VIDEO_CONTENT_TYPE_EXTENSIONS[contentType];
      const stagingObjectKey = `${ENROLLMENT_VIDEO_STAGING_PREFIX}${uploadId}.${extension}`;
      const finalObjectKey = `${ENROLLMENT_VIDEO_FINAL_PREFIX}${year}/${month}/${day}/${uploadId}.${extension}`;
      challenge.status = ENROLLMENT_VIDEO_CHALLENGE_CONSUMED_STATUS;
      challenge.consumedAt = now;
      const intent = tx.create(EnrollmentVideoUploadIntent, {
        publicId: uploadId,
        challenge,
        stagingObjectKey,
        finalObjectKey,
        declaredContentType: contentType,
        declaredSizeBytes: sizeBytes,
        status: ENROLLMENT_VIDEO_INTENT_PENDING_STATUS,
        expiresAt: new Date(now.getTime() + VIDEO_UPLOAD_INTENT_TTL_MS),
      });
      await tx.flush();
      return intent;
    });

    let post: Awaited<ReturnType<VideoStorageService['createUploadPost']>>;
    try {
      post = await this.videoStorage.createUploadPost(
        snapshot.stagingObjectKey,
        snapshot.declaredContentType,
        ENROLLMENT_VIDEO_MAX_SIZE_BYTES,
      );
    } catch {
      throw new AppHttpException(
        ErrorCode.ServiceUnavailable,
        this.i18n.t('errors.details.serviceUnavailable'),
        HttpStatus.SERVICE_UNAVAILABLE,
        { 'Retry-After': String(VIDEO_STORAGE_RETRY_AFTER_SECONDS) },
      );
    }
    return {
      uploadIntentId: snapshot.publicId,
      status: snapshot.status,
      upload: { url: post.url, fields: post.fields },
      expiresAt: post.expiresAt.toISOString(),
      maxUploadSizeBytes: ENROLLMENT_VIDEO_MAX_SIZE_BYTES,
    };
  }

  private toChallengeResponse(
    challenge: EnrollmentVideoChallenge,
    firstName: string | null,
    lastName: string | null,
  ) {
    return {
      challengeId: challenge.publicId,
      code: challenge.code,
      statement: `من ${firstName ?? ''} ${lastName ?? ''} با رعایت قوانین بلوبانک حساب باز می‌کنم.`,
      expiresAt: challenge.expiresAt.toISOString(),
    };
  }
}
