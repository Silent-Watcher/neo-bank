import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('#config/env/env.config.js', () => ({
  _env: {
    APP_ENV: 'test',
    HOST: '0.0.0.0',
    PORT: 3001,
    LOG_LEVEL: 'info',
    REDIS_URL: 'redis://localhost:6379',
    REDIS_USERNAME: '',
    REDIS_PASSWORD: '',
    REDIS_TLS: false,
    REDIS_CONNECT_TIMEOUT_MS: 10_000,
    REDIS_COMMAND_TIMEOUT_MS: 5_000,
    REDIS_MAX_RETRIES_PER_REQUEST: 3,
    REDIS_SHUTDOWN_TIMEOUT_MS: 2_000,
  },
}));

import { Enrollment } from '#modules/enrollments/entities/enrollment.entity.js';
import { EnrollmentVideoFinalizationService } from './enrollment-video-finalization.service.js';

describe('EnrollmentVideoFinalizationService', () => {
  afterEach(() => vi.useRealTimers());

  it('does not fail an Intent after its processing lease expires', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-02T10:00:00.000Z'));
    const intent = {
      publicId: '018f4b2e-7c0a-7d3f-a5b9-1e2c3d4f5a6b',
      challenge: { enrollment: { id: '7' } },
      status: 'PENDING',
      processingLeaseToken: null,
      processingLeaseExpiresAt: null,
      stagingObjectKey: 'staging/test.webm',
      declaredContentType: 'video/webm',
      expiresAt: new Date('2026-12-02T11:00:00.000Z'),
    };
    const tx = {
      findOne: vi.fn<(...args: unknown[]) => Promise<typeof intent>>().mockResolvedValue(intent),
      flush: vi.fn<(...args: unknown[]) => Promise<void>>().mockResolvedValue(undefined),
    };
    const em = {
      transactional: vi.fn<(callback: (manager: typeof tx) => unknown) => Promise<unknown>>(
        async (callback) => callback(tx),
      ),
    };
    const videoStorage = {
      head: vi.fn<
        () => Promise<{
          ContentLength: number;
          ContentType: string;
          LastModified: Date;
          ETag: string;
        }>
      >(async () => {
        vi.setSystemTime(new Date(Date.now() + 120_001));
        return {
          ContentLength: 0,
          ContentType: 'video/webm',
          LastModified: new Date('2026-12-02T09:59:00.000Z'),
          ETag: '"staging"',
        };
      }),
      delete: vi.fn<(...args: unknown[]) => Promise<void>>(),
    };
    const service = new EnrollmentVideoFinalizationService(
      em as never,
      {} as never,
      videoStorage as never,
      {} as never,
      { t: vi.fn<(key: string) => string>(() => 'conflict') } as never,
      {
        info: vi.fn<(...args: unknown[]) => void>(),
        warn: vi.fn<(...args: unknown[]) => void>(),
      } as never,
    );

    await expect(service.finalize('7', intent.publicId)).rejects.toMatchObject({
      code: 'ENROLLMENT_VIDEO_INTENT_CONFLICT',
    });
    expect(intent.status).toBe('PROCESSING');
    expect(tx.flush).toHaveBeenCalledTimes(1);
    expect(videoStorage.delete).not.toHaveBeenCalled();
  });

  it('does not verify an Intent when its lease expires while waiting for the Enrollment lock', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-02T10:00:00.000Z'));
    const intent = {
      publicId: '018f4b2e-7c0a-7d3f-a5b9-1e2c3d4f5a6b',
      challenge: { enrollment: { id: '7' } },
      status: 'PENDING',
      processingLeaseToken: null,
      processingLeaseExpiresAt: null,
      stagingObjectKey: 'staging/test.webm',
      finalObjectKey: 'videos/2026/12/02/test.webm',
      declaredContentType: 'video/webm',
      declaredSizeBytes: 100,
      expiresAt: new Date('2026-12-02T11:00:00.000Z'),
    };
    const enrollment = { videoKey: null };
    const tx = {
      findOne: vi.fn<(...args: unknown[]) => Promise<typeof intent>>().mockResolvedValue(intent),
      findOneOrFail: vi.fn<(entity: unknown) => Promise<typeof enrollment | typeof intent>>(
        async (entity) => {
          if (entity === Enrollment) {
            vi.setSystemTime(new Date(Date.now() + 120_001));
            return enrollment;
          }
          return intent;
        },
      ),
      flush: vi.fn<(...args: unknown[]) => Promise<void>>().mockResolvedValue(undefined),
    };
    const em = {
      transactional: vi.fn<(callback: (manager: typeof tx) => unknown) => Promise<unknown>>(
        async (callback) => callback(tx),
      ),
    };
    let headCall = 0;
    const videoStorage = {
      head: vi.fn<
        () => Promise<{
          ContentLength: number;
          ContentType: string;
          LastModified: Date;
          ETag: string;
          Metadata: { 'enrollment-video-intent-id': string };
        }>
      >(async () => {
        headCall += 1;
        if (headCall === 2) throw Object.assign(new Error('missing'), { name: 'NotFound' });
        return {
          ContentLength: 100,
          ContentType: 'video/webm',
          LastModified: new Date('2026-12-02T09:59:00.000Z'),
          ETag: '"staging"',
          Metadata: { 'enrollment-video-intent-id': intent.publicId },
        };
      }),
      copy: vi.fn<(...args: unknown[]) => Promise<void>>().mockResolvedValue(undefined),
      delete: vi.fn<(...args: unknown[]) => Promise<void>>(),
    };
    const stateMachine = { executeStep: vi.fn<(...args: unknown[]) => void>() };
    const service = new EnrollmentVideoFinalizationService(
      em as never,
      stateMachine as never,
      videoStorage as never,
      {} as never,
      { t: vi.fn<(key: string) => string>(() => 'conflict') } as never,
      {
        info: vi.fn<(...args: unknown[]) => void>(),
        warn: vi.fn<(...args: unknown[]) => void>(),
      } as never,
    );
    vi.spyOn(
      service as unknown as {
        downloadAndProbe: (
          key: string,
          contentType: string,
        ) => Promise<{
          container: string;
          durationSeconds: number;
          video: unknown;
          audio: unknown;
          sizeBytes: number;
        }>;
      },
      'downloadAndProbe',
    ).mockResolvedValue({
      container: 'webm',
      durationSeconds: 1,
      video: {},
      audio: {},
      sizeBytes: 100,
    });

    await expect(service.finalize('7', intent.publicId)).rejects.toMatchObject({
      code: 'ENROLLMENT_VIDEO_INTENT_CONFLICT',
    });
    expect(intent.status).toBe('PROCESSING');
    expect(enrollment.videoKey).toBeNull();
    expect(stateMachine.executeStep).not.toHaveBeenCalled();
    expect(tx.flush).toHaveBeenCalledTimes(1);
  });
});
