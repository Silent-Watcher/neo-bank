import { S3Client } from '@aws-sdk/client-s3';
import { describe, expect, it } from 'vitest';

import { ENROLLMENT_VIDEO_MAX_SIZE_BYTES } from '#modules/enrollments/enrollment-video.constants.js';
import { VIDEO_STORAGE_MIN_UPLOAD_SIZE_BYTES } from './video-storage.constants.js';

import { VideoStorageService } from './video-storage.service.js';

describe('VideoStorageService', () => {
  it('signs an exact staging key and MIME type with a bounded POST policy', async () => {
    const config = {
      endpoint: 'http://localhost:9000',
      region: 'us-east-1',
      forcePathStyle: true,
      credentials: { accessKeyId: 'test-access', secretAccessKey: 'test-secret' },
    } as const;
    const internalClient = new S3Client({ ...config, endpoint: 'http://silo:9000' });
    const presigningClient = new S3Client(config);
    const storage = new VideoStorageService(internalClient, presigningClient);

    const result = await storage.createUploadPost(
      'staging/abc.webm',
      'video/webm',
      ENROLLMENT_VIDEO_MAX_SIZE_BYTES,
    );
    const policy = JSON.parse(Buffer.from(result.fields.Policy, 'base64').toString('utf8')) as {
      conditions: Array<Record<string, string> | [string, string, number, number]>;
    };

    expect(result.url).toBe('http://localhost:9000/neo-bank-enrollment-videos');
    expect(result.fields.key).toBe('staging/abc.webm');
    expect(result.fields['Content-Type']).toBe('video/webm');
    expect(policy.conditions).toContainEqual([
      'content-length-range',
      VIDEO_STORAGE_MIN_UPLOAD_SIZE_BYTES,
      ENROLLMENT_VIDEO_MAX_SIZE_BYTES,
    ]);
    expect(policy.conditions).toContainEqual({ key: 'staging/abc.webm' });
    expect(policy.conditions).toContainEqual({ 'Content-Type': 'video/webm' });

    storage.onModuleDestroy();
  });
});
