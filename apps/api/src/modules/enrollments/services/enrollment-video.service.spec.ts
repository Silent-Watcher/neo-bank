import { beforeEach, describe, expect, it, vi } from 'vitest';

import { EnrollmentVideoService } from './enrollment-video.service.js';
import { Enrollment } from '#modules/enrollments/entities/enrollment.entity.js';
import { EnrollmentVideoChallenge } from '#modules/enrollments/entities/enrollment-video-challenge.entity.js';
import { EnrollmentVideoUploadIntent } from '#modules/enrollments/entities/enrollment-video-upload-intent.entity.js';
import { ENROLLMENT_STEP_VIDEO_VERIFICATION } from '#modules/enrollments/enrollments.enums.js';

describe('EnrollmentVideoService', () => {
  const enrollment = {
    id: '7',
    firstName: 'Ali',
    lastName: 'Rezaei',
    currentStep: ENROLLMENT_STEP_VIDEO_VERIFICATION,
  };
  const tx = {
    findOneOrFail: vi.fn<(...args: unknown[]) => Promise<typeof enrollment>>(),
    findOne: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
    count: vi.fn<(...args: unknown[]) => Promise<number>>(),
    create: vi.fn<(_entity: unknown, data: Record<string, unknown>) => unknown>(),
    flush: vi.fn<(...args: unknown[]) => Promise<void>>(),
  };
  const em = {
    transactional: vi.fn<(callback: (manager: typeof tx) => unknown) => Promise<unknown>>(
      async (callback) => callback(tx),
    ),
  };
  const i18n = { t: vi.fn<(key: string) => string>((key) => key) };
  const videoStorage = {
    createUploadPost:
      vi.fn<
        (
          ...args: unknown[]
        ) => Promise<{ url: string; fields: Record<string, string>; expiresAt: Date }>
      >(),
  };
  let service: EnrollmentVideoService;

  beforeEach(() => {
    vi.clearAllMocks();
    tx.findOneOrFail.mockResolvedValue(enrollment);
    tx.findOne.mockResolvedValue(null);
    tx.count.mockResolvedValue(0);
    tx.create.mockImplementation((_entity: unknown, data: Record<string, unknown>) => ({
      ...data,
      createdAt: new Date(),
    }));
    tx.flush.mockResolvedValue(undefined);
    videoStorage.createUploadPost.mockResolvedValue({
      url: 'http://localhost:9000/neo-bank-enrollment-videos',
      fields: { key: 'staging/id.webm' },
      expiresAt: new Date(Date.now() + 600_000),
    });
    service = new EnrollmentVideoService(em as never, i18n as never, videoStorage as never);
  });

  it('creates a four-digit challenge and personalized statement while holding the enrollment lock', async () => {
    const result = await service.createChallenge('7');

    expect(tx.findOneOrFail).toHaveBeenCalledWith(
      Enrollment,
      { id: '7' },
      expect.objectContaining({ lockMode: expect.anything() }),
    );
    expect(tx.create).toHaveBeenCalledWith(
      EnrollmentVideoChallenge,
      expect.objectContaining({ enrollment, status: 'ISSUED' }),
    );
    expect(result.code).toMatch(/^[0-9]{4}$/);
    expect(result.statement).toBe('من Ali Rezaei با رعایت قوانین بلوبانک حساب باز می‌کنم.');
  });

  it('returns an unexpired challenge without issuing another record', async () => {
    const existing = {
      publicId: '018f4b2e-7c0a-7d3f-a5b9-1e2c3d4f5a6b',
      code: '0042',
      expiresAt: new Date(Date.now() + 60_000),
    };
    tx.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(existing);

    const result = await service.createChallenge('7');

    expect(result.challengeId).toBe(existing.publicId);
    expect(result.code).toBe('0042');
    expect(tx.create).not.toHaveBeenCalled();
    expect(tx.count).not.toHaveBeenCalled();
  });

  it('blocks challenge issuance while an upload intent is active', async () => {
    tx.findOne.mockResolvedValueOnce({ status: 'PENDING' } as EnrollmentVideoUploadIntent);

    await expect(service.createChallenge('7')).rejects.toMatchObject({
      code: 'ENROLLMENT_VIDEO_INTENT_CONFLICT',
    });
    expect(tx.create).not.toHaveBeenCalled();
  });

  it('consumes a valid challenge and creates one backend-owned upload intent', async () => {
    const challenge: {
      id: string;
      publicId: string;
      status: string;
      expiresAt: Date;
      consumedAt?: Date;
    } = {
      id: '12',
      publicId: 'challenge-public-id',
      status: 'ISSUED',
      expiresAt: new Date(Date.now() + 300_000),
    };
    tx.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(challenge);

    const result = await service.createUploadIntent(
      '7',
      'challenge-public-id',
      'video/webm',
      1_000,
    );

    expect(challenge.status).toBe('CONSUMED');
    expect(challenge.consumedAt).toBeInstanceOf(Date);
    expect(tx.create).toHaveBeenCalledWith(
      EnrollmentVideoUploadIntent,
      expect.objectContaining({
        challenge,
        stagingObjectKey: expect.stringMatching(/^staging\/[0-9a-f-]+\.webm$/),
        finalObjectKey: expect.stringMatching(/^videos\/\d{4}\/\d{2}\/\d{2}\/[0-9a-f-]+\.webm$/),
        declaredContentType: 'video/webm',
        declaredSizeBytes: 1_000,
      }),
    );
    expect(videoStorage.createUploadPost).toHaveBeenCalledWith(
      expect.stringMatching(/^staging\//),
      'video/webm',
      expect.any(Number),
    );
    expect(result).not.toHaveProperty('objectKey');
  });
});
