import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EntityManager, LockMode } from '@mikro-orm/core';
import { I18nService } from '@nestjs/i18n';
import { PinoLogger } from 'nestjs-pino';

import { VIDEO_STORAGE_CONFIG } from '#config/video-storage.config.js';
import type { VideoStorageConfig } from '#config/video-storage.config.js';
import { AppHttpException } from '#errors/app-http.exception.js';
import { ErrorCode } from '#errors/error.code.js';
import { Enrollment } from '#modules/enrollments/entities/enrollment.entity.js';
import { EnrollmentVideoUploadIntent } from '#modules/enrollments/entities/enrollment-video-upload-intent.entity.js';
import {
  ENROLLMENT_VIDEO_INTENT_FAILED_STATUS,
  ENROLLMENT_VIDEO_INTENT_PENDING_STATUS,
  ENROLLMENT_VIDEO_INTENT_PROCESSING_STATUS,
  ENROLLMENT_VIDEO_INTENT_VERIFIED_STATUS,
  ENROLLMENT_VIDEO_MAX_SIZE_BYTES,
} from '#modules/enrollments/enrollment-video.constants.js';
import { ENROLLMENT_STEP_VIDEO_VERIFICATION } from '#modules/enrollments/enrollments.enums.js';
import { EnrollmentStateMachine } from './enrollment-state-machine.service.js';
import { EnrollmentStateMachineError } from './enrollment-state-machine.error.js';
import { VideoStorageService } from '#src/shared/video-storage/video-storage.service.js';
import {
  VIDEO_MIN_RETRY_AFTER_SECONDS,
  VIDEO_STORAGE_RETRY_AFTER_SECONDS,
  VIDEO_STORAGE_INTENT_METADATA_KEY,
} from '#src/shared/video-storage/video-storage.constants.js';
import {
  InvalidEnrollmentVideoError,
  validateEnrollmentVideoMetadata,
} from './enrollment-video-media.js';
import type { EnrollmentVideoMediaReport } from './enrollment-video-media.js';

const VIDEO_FINALIZATION_LEASE_MS = 2 * 60 * 1_000;
const VIDEO_UPLOAD_TIMESTAMP_SAFETY_MARGIN_MS = 5_000;
const FFPROBE_TIMEOUT_MS = 15_000;
const FFPROBE_MAX_OUTPUT_BYTES = 64 * 1024;
const VIDEO_TEMP_PREFIX = 'neo-enrollment-video-';
const FFPROBE_ARGUMENTS = [
  '-v',
  'error',
  '-show_entries',
  'format=format_name,duration:stream=codec_type,codec_name,width,height',
  '-of',
  'json',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

@Injectable()
export class EnrollmentVideoFinalizationService {
  constructor(
    @Inject(EntityManager) private readonly em: EntityManager,
    private readonly stateMachine: EnrollmentStateMachine,
    private readonly videoStorage: VideoStorageService,
    private readonly configService: ConfigService,
    private readonly i18n: I18nService,
    private readonly logger: PinoLogger,
  ) {}

  async finalize(enrollmentId: string, uploadIntentPublicId: string) {
    const leaseToken = randomUUID();
    const claim = await this.em.transactional(async (tx) => {
      const intent = await tx.findOne(
        EnrollmentVideoUploadIntent,
        { publicId: uploadIntentPublicId, challenge: { enrollment: enrollmentId } },
        { lockMode: LockMode.PESSIMISTIC_WRITE, populate: ['challenge'] },
      );
      if (intent === null) {
        throw new AppHttpException(
          ErrorCode.NotFound,
          this.i18n.t('errors.details.enrollmentVideoNotReady'),
          HttpStatus.NOT_FOUND,
        );
      }
      if (intent.status === ENROLLMENT_VIDEO_INTENT_VERIFIED_STATUS) {
        const enrollment = await tx.findOneOrFail(Enrollment, {
          id: intent.challenge.enrollment.id,
        });
        return { alreadyVerified: true as const, intent, enrollment };
      }
      if (intent.status === ENROLLMENT_VIDEO_INTENT_FAILED_STATUS) {
        throw new AppHttpException(
          ErrorCode.EnrollmentVideoNotReady,
          this.i18n.t('errors.details.enrollmentVideoNotReady'),
          HttpStatus.CONFLICT,
        );
      }
      const now = new Date();
      if (
        intent.status === ENROLLMENT_VIDEO_INTENT_PROCESSING_STATUS &&
        intent.processingLeaseExpiresAt !== null &&
        intent.processingLeaseExpiresAt > now
      ) {
        throw new AppHttpException(
          ErrorCode.EnrollmentVideoIntentConflict,
          this.i18n.t('errors.details.enrollmentVideoIntentConflict'),
          HttpStatus.CONFLICT,
          {
            'Retry-After': String(
              Math.max(
                VIDEO_MIN_RETRY_AFTER_SECONDS,
                Math.ceil((intent.processingLeaseExpiresAt.getTime() - now.getTime()) / 1_000),
              ),
            ),
          },
        );
      }
      if (
        intent.status !== ENROLLMENT_VIDEO_INTENT_PENDING_STATUS &&
        intent.status !== ENROLLMENT_VIDEO_INTENT_PROCESSING_STATUS
      ) {
        throw new AppHttpException(
          ErrorCode.EnrollmentVideoNotReady,
          this.i18n.t('errors.details.enrollmentVideoNotReady'),
          HttpStatus.GONE,
        );
      }
      intent.status = ENROLLMENT_VIDEO_INTENT_PROCESSING_STATUS;
      intent.processingLeaseToken = leaseToken;
      intent.processingLeaseExpiresAt = new Date(now.getTime() + VIDEO_FINALIZATION_LEASE_MS);
      await tx.flush();
      return { alreadyVerified: false as const, intent };
    });

    if (claim.alreadyVerified) {
      await this.deleteStagingAfterCommit(claim.intent.stagingObjectKey);
      return this.enrollmentResponse(claim.enrollment);
    }

    let media: EnrollmentVideoMediaReport;
    let sourceEtag: string;
    try {
      const head = await this.videoStorage.head(claim.intent.stagingObjectKey);
      if (
        head.ContentLength === undefined ||
        head.ContentLength <= 0 ||
        head.ContentLength > ENROLLMENT_VIDEO_MAX_SIZE_BYTES ||
        head.ContentType !== claim.intent.declaredContentType ||
        head.LastModified === undefined ||
        head.ETag === undefined
      ) {
        throw new InvalidEnrollmentVideoError(
          'Staging metadata did not satisfy the upload contract',
        );
      }
      sourceEtag = head.ETag;
      if (
        head.LastModified.getTime() >=
        claim.intent.expiresAt.getTime() - VIDEO_UPLOAD_TIMESTAMP_SAFETY_MARGIN_MS
      ) {
        throw new InvalidEnrollmentVideoError(
          'Staging object timestamp is too close to policy expiry',
        );
      }

      media = await this.downloadAndProbe(
        claim.intent.stagingObjectKey,
        claim.intent.declaredContentType,
      );
      if (media.sizeBytes !== head.ContentLength) {
        throw new InvalidEnrollmentVideoError('Staging object size changed during inspection');
      }

      const existingFinal = await this.headIfPresent(claim.intent.finalObjectKey);
      if (existingFinal !== null) {
        if (
          existingFinal.Metadata?.[VIDEO_STORAGE_INTENT_METADATA_KEY] !== claim.intent.publicId ||
          existingFinal.ContentLength !== head.ContentLength ||
          existingFinal.ContentType !== claim.intent.declaredContentType
        ) {
          throw new InvalidEnrollmentVideoError(
            'Final object does not belong to this upload Intent',
          );
        }
      } else {
        await this.videoStorage.copy(
          claim.intent.stagingObjectKey,
          claim.intent.finalObjectKey,
          head.ETag,
          claim.intent.publicId,
          claim.intent.declaredContentType,
        );
        const copied = await this.videoStorage.head(claim.intent.finalObjectKey);
        if (
          copied.Metadata?.[VIDEO_STORAGE_INTENT_METADATA_KEY] !== claim.intent.publicId ||
          copied.ContentLength !== head.ContentLength ||
          copied.ContentType !== claim.intent.declaredContentType
        ) {
          throw new InvalidEnrollmentVideoError('Copied object failed destination verification');
        }
      }
    } catch (error) {
      if (error instanceof InvalidEnrollmentVideoError) {
        const failed = await this.failIntent(enrollmentId, uploadIntentPublicId, leaseToken);
        if (!failed) {
          throw new AppHttpException(
            ErrorCode.EnrollmentVideoIntentConflict,
            this.i18n.t('errors.details.enrollmentVideoIntentConflict'),
            HttpStatus.CONFLICT,
          );
        }
        await this.deleteStagingAfterCommit(claim.intent.stagingObjectKey);
        throw new AppHttpException(
          ErrorCode.BadRequest,
          this.i18n.t('errors.details.enrollmentVideoNotReady'),
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      throw new AppHttpException(
        ErrorCode.ServiceUnavailable,
        this.i18n.t('errors.details.serviceUnavailable'),
        HttpStatus.SERVICE_UNAVAILABLE,
        { 'Retry-After': String(VIDEO_STORAGE_RETRY_AFTER_SECONDS) },
      );
    }

    const result = await this.em.transactional(async (tx) => {
      const intent = await tx.findOneOrFail(
        EnrollmentVideoUploadIntent,
        { publicId: uploadIntentPublicId, challenge: { enrollment: enrollmentId } },
        { lockMode: LockMode.PESSIMISTIC_WRITE, populate: ['challenge'] },
      );
      if (
        intent.status !== ENROLLMENT_VIDEO_INTENT_PROCESSING_STATUS ||
        intent.processingLeaseToken !== leaseToken ||
        intent.processingLeaseExpiresAt === null ||
        intent.processingLeaseExpiresAt <= new Date()
      ) {
        throw new AppHttpException(
          ErrorCode.EnrollmentVideoIntentConflict,
          this.i18n.t('errors.details.enrollmentVideoIntentConflict'),
          HttpStatus.CONFLICT,
        );
      }
      const enrollment = await tx.findOneOrFail(
        Enrollment,
        { id: intent.challenge.enrollment.id },
        { lockMode: LockMode.PESSIMISTIC_WRITE },
      );
      if (
        intent.processingLeaseExpiresAt === null ||
        intent.processingLeaseExpiresAt <= new Date()
      ) {
        throw new AppHttpException(
          ErrorCode.EnrollmentVideoIntentConflict,
          this.i18n.t('errors.details.enrollmentVideoIntentConflict'),
          HttpStatus.CONFLICT,
        );
      }
      try {
        this.stateMachine.executeStep(
          enrollment,
          ENROLLMENT_STEP_VIDEO_VERIFICATION,
          new Date(),
          () => {
            enrollment.videoKey = intent.finalObjectKey;
          },
        );
      } catch (error) {
        if (error instanceof EnrollmentStateMachineError) {
          throw new AppHttpException(error.code, this.i18n.t(error.detailKey), error.status);
        }
        throw error;
      }
      intent.status = ENROLLMENT_VIDEO_INTENT_VERIFIED_STATUS;
      intent.verifiedAt = new Date();
      intent.processingLeaseToken = null;
      intent.processingLeaseExpiresAt = null;
      intent.sourceEtag = sourceEtag;
      await tx.flush();
      return {
        publicId: enrollment.publicId,
        status: enrollment.status,
        currentStep: enrollment.currentStep,
        expiresAt: enrollment.expiresAt.toISOString(),
      };
    });

    this.logger.info(
      {
        uploadIntentId: uploadIntentPublicId,
        container: media.container,
        durationSeconds: media.durationSeconds,
        video: media.video,
        audio: media.audio,
        sizeBytes: media.sizeBytes,
      },
      'Enrollment video metadata verified',
    );
    await this.deleteStagingAfterCommit(claim.intent.stagingObjectKey);
    return result;
  }

  private async downloadAndProbe(
    key: string,
    contentType: EnrollmentVideoUploadIntent['declaredContentType'],
  ): Promise<EnrollmentVideoMediaReport> {
    const directory = await mkdtemp(join(tmpdir(), VIDEO_TEMP_PREFIX));
    const filePath = join(directory, 'upload');
    try {
      const object = await this.videoStorage.get(key);
      if (!(object.Body instanceof Readable)) {
        throw new InvalidEnrollmentVideoError('Storage returned a non-streaming body');
      }
      let sizeBytes = 0;
      const limiter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          sizeBytes += chunk.length;
          if (sizeBytes > ENROLLMENT_VIDEO_MAX_SIZE_BYTES) {
            callback(new InvalidEnrollmentVideoError('Staging object exceeds the maximum size'));
            return;
          }
          callback(null, chunk);
        },
      });
      await pipeline(
        object.Body,
        limiter,
        createWriteStream(filePath, { flags: 'wx', mode: 0o600 }),
      );
      const fileSize = (await stat(filePath)).size;
      if (fileSize !== sizeBytes)
        throw new InvalidEnrollmentVideoError('Temporary file size mismatch');
      return await this.runFfprobe(filePath, contentType, fileSize);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  private runFfprobe(
    filePath: string,
    contentType: EnrollmentVideoUploadIntent['declaredContentType'],
    sizeBytes: number,
  ): Promise<EnrollmentVideoMediaReport> {
    const { ffprobePath } = this.configService.getOrThrow<VideoStorageConfig>(VIDEO_STORAGE_CONFIG);
    return new Promise((resolve, reject) => {
      const child = spawn(ffprobePath, [...FFPROBE_ARGUMENTS, filePath], {
        shell: false,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      let stdout = '';
      let outputBytes = 0;
      let settled = false;
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        fail(new Error('FFprobe timed out'));
      }, FFPROBE_TIMEOUT_MS);
      const fail = (error: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      };
      child.stdout.on('data', (chunk: Buffer) => {
        outputBytes += chunk.length;
        if (outputBytes > FFPROBE_MAX_OUTPUT_BYTES) {
          child.kill('SIGKILL');
          fail(new InvalidEnrollmentVideoError('FFprobe output exceeded its bound'));
          return;
        }
        stdout += chunk.toString('utf8');
      });
      child.once('error', () => fail(new Error('FFprobe could not start')));
      child.once('close', (code) => {
        if (settled) return;
        clearTimeout(timer);
        if (code !== 0) {
          fail(new InvalidEnrollmentVideoError('FFprobe rejected the media'));
          return;
        }
        try {
          resolve(
            validateEnrollmentVideoMetadata(JSON.parse(stdout) as unknown, contentType, sizeBytes),
          );
        } catch (error) {
          fail(error instanceof Error ? error : new Error('FFprobe output was invalid'));
        }
      });
    });
  }

  private async headIfPresent(key: string) {
    try {
      return await this.videoStorage.head(key);
    } catch (error) {
      if (!isRecord(error)) throw error;
      const metadata = isRecord(error.$metadata) ? error.$metadata : undefined;
      if (
        metadata?.httpStatusCode === HttpStatus.NOT_FOUND ||
        error.name === 'NotFound' ||
        error.name === 'NoSuchKey'
      ) {
        return null;
      }
      throw error;
    }
  }

  private async failIntent(
    enrollmentId: string,
    publicId: string,
    leaseToken: string,
  ): Promise<boolean> {
    return this.em.transactional(async (tx) => {
      const intent = await tx.findOne(
        EnrollmentVideoUploadIntent,
        { publicId, challenge: { enrollment: enrollmentId } },
        { lockMode: LockMode.PESSIMISTIC_WRITE },
      );
      if (
        intent === null ||
        intent.status !== ENROLLMENT_VIDEO_INTENT_PROCESSING_STATUS ||
        intent.processingLeaseToken !== leaseToken ||
        intent.processingLeaseExpiresAt === null ||
        intent.processingLeaseExpiresAt <= new Date()
      ) {
        return false;
      }
      intent.status = ENROLLMENT_VIDEO_INTENT_FAILED_STATUS;
      intent.processingLeaseToken = null;
      intent.processingLeaseExpiresAt = null;
      await tx.flush();
      return true;
    });
  }

  private async deleteStagingAfterCommit(key: string): Promise<void> {
    try {
      await this.videoStorage.delete(key);
    } catch (error) {
      this.logger.warn({ err: error }, 'Enrollment video staging cleanup failed');
    }
  }

  private enrollmentResponse(enrollment: Enrollment) {
    return {
      publicId: enrollment.publicId,
      status: enrollment.status,
      currentStep: enrollment.currentStep,
      expiresAt: enrollment.expiresAt.toISOString(),
    };
  }
}
