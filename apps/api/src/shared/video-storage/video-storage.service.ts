import { Inject, Injectable } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';

import {
  VIDEO_STORAGE_BUCKET,
  VIDEO_STORAGE_CLIENT,
  VIDEO_STORAGE_OPERATION_TIMEOUT_MS,
  VIDEO_STORAGE_MIN_UPLOAD_SIZE_BYTES,
  VIDEO_STORAGE_POST_EXPIRATION_SECONDS,
  VIDEO_STORAGE_PRESIGNING_CLIENT,
} from './video-storage.constants.js';

@Injectable()
export class VideoStorageService implements OnModuleDestroy {
  constructor(
    @Inject(VIDEO_STORAGE_CLIENT) private readonly client: S3Client,
    @Inject(VIDEO_STORAGE_PRESIGNING_CLIENT) private readonly presigningClient: S3Client,
  ) {}

  onModuleDestroy(): void {
    this.client.destroy();
    this.presigningClient.destroy();
  }

  async createUploadPost(key: string, contentType: string, maxSizeBytes: number) {
    const { url, fields } = await createPresignedPost(this.presigningClient, {
      Bucket: VIDEO_STORAGE_BUCKET,
      Key: key,
      Expires: VIDEO_STORAGE_POST_EXPIRATION_SECONDS,
      Fields: { 'Content-Type': contentType },
      Conditions: [
        ['content-length-range', VIDEO_STORAGE_MIN_UPLOAD_SIZE_BYTES, maxSizeBytes],
        ['eq', '$key', key],
        ['eq', '$Content-Type', contentType],
      ],
    });
    return {
      url,
      fields,
      expiresAt: new Date(Date.now() + VIDEO_STORAGE_POST_EXPIRATION_SECONDS * 1_000),
    };
  }

  head(key: string) {
    return this.client.send(new HeadObjectCommand({ Bucket: VIDEO_STORAGE_BUCKET, Key: key }), {
      abortSignal: AbortSignal.timeout(VIDEO_STORAGE_OPERATION_TIMEOUT_MS),
    });
  }

  get(key: string) {
    return this.client.send(new GetObjectCommand({ Bucket: VIDEO_STORAGE_BUCKET, Key: key }), {
      abortSignal: AbortSignal.timeout(VIDEO_STORAGE_OPERATION_TIMEOUT_MS),
    });
  }

  copy(
    sourceKey: string,
    destinationKey: string,
    etag: string,
    intentId: string,
    contentType: string,
  ) {
    return this.client.send(
      new CopyObjectCommand({
        Bucket: VIDEO_STORAGE_BUCKET,
        Key: destinationKey,
        CopySource: `${VIDEO_STORAGE_BUCKET}/${sourceKey}`,
        CopySourceIfMatch: etag,
        MetadataDirective: 'REPLACE',
        Metadata: { 'enrollment-video-intent-id': intentId },
        ContentType: contentType,
      }),
      { abortSignal: AbortSignal.timeout(VIDEO_STORAGE_OPERATION_TIMEOUT_MS) },
    );
  }

  delete(key: string) {
    return this.client.send(new DeleteObjectCommand({ Bucket: VIDEO_STORAGE_BUCKET, Key: key }), {
      abortSignal: AbortSignal.timeout(VIDEO_STORAGE_OPERATION_TIMEOUT_MS),
    });
  }
}
