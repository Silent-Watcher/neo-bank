import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { S3Client } from '@aws-sdk/client-s3';

import { VIDEO_STORAGE_CONFIG } from '#config/video-storage.config.js';
import type { VideoStorageConfig } from '#config/video-storage.config.js';

import {
  VIDEO_STORAGE_BROWSER_ENDPOINT,
  VIDEO_STORAGE_CLIENT,
  VIDEO_STORAGE_INTERNAL_ENDPOINT,
  VIDEO_STORAGE_PRESIGNING_CLIENT,
  VIDEO_STORAGE_REGION,
} from './video-storage.constants.js';
import { VideoStorageService } from './video-storage.service.js';

function client(config: VideoStorageConfig, endpoint: string): S3Client {
  return new S3Client({
    endpoint,
    region: VIDEO_STORAGE_REGION,
    forcePathStyle: true,
    credentials: async () => {
      if (!config.accessKeyId || !config.secretAccessKey) {
        throw new Error('Video storage credentials are not configured');
      }
      return { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey };
    },
  });
}

@Module({
  providers: [
    {
      provide: VIDEO_STORAGE_CLIENT,
      inject: [ConfigService],
      useFactory: (configService: ConfigService) =>
        client(
          configService.getOrThrow<VideoStorageConfig>(VIDEO_STORAGE_CONFIG),
          VIDEO_STORAGE_INTERNAL_ENDPOINT,
        ),
    },
    {
      provide: VIDEO_STORAGE_PRESIGNING_CLIENT,
      inject: [ConfigService],
      useFactory: (configService: ConfigService) =>
        client(
          configService.getOrThrow<VideoStorageConfig>(VIDEO_STORAGE_CONFIG),
          VIDEO_STORAGE_BROWSER_ENDPOINT,
        ),
    },
    VideoStorageService,
  ],
  exports: [VideoStorageService],
})
export class VideoStorageModule {}
