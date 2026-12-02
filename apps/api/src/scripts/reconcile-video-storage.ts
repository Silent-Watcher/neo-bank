import {
  HeadObjectCommand,
  ListObjectsV2Command,
  S3Client,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { MikroORM } from '@mikro-orm/core';
import type { PostgreSqlDriver } from '@mikro-orm/postgresql';

import { _env } from '#config/env/env.config.js';
import {
  VIDEO_STORAGE_BUCKET,
  VIDEO_STORAGE_INTENT_METADATA_KEY,
  VIDEO_STORAGE_OPERATION_TIMEOUT_MS,
  VIDEO_STORAGE_REGION,
} from '#src/shared/video-storage/video-storage.constants.js';
import mikroOrmConfig from '#database/mikro-orm.config.js';
import { EnrollmentVideoUploadIntent } from '#modules/enrollments/entities/enrollment-video-upload-intent.entity.js';
import { getVideoReconciliationMode } from './reconcile-video-storage-args.js';
import {
  ENROLLMENT_VIDEO_INTENT_PENDING_STATUS,
  ENROLLMENT_VIDEO_INTENT_PROCESSING_STATUS,
  ENROLLMENT_VIDEO_INTENT_VERIFIED_STATUS,
  ENROLLMENT_VIDEO_FINAL_PREFIX,
  ENROLLMENT_VIDEO_STAGING_PREFIX,
} from '#modules/enrollments/enrollment-video.constants.js';

function output(record: Record<string, string>): void {
  process.stdout.write(`${JSON.stringify(record)}\n`);
}

function createOperatorClient(): S3Client {
  if (!_env.VIDEO_RECONCILIATION_ACCESS_KEY_ID || !_env.VIDEO_RECONCILIATION_SECRET_ACCESS_KEY) {
    throw new Error('Operator reconciliation credentials are not configured');
  }
  return new S3Client({
    endpoint: _env.VIDEO_RECONCILIATION_ENDPOINT,
    region: VIDEO_STORAGE_REGION,
    forcePathStyle: true,
    credentials: {
      accessKeyId: _env.VIDEO_RECONCILIATION_ACCESS_KEY_ID,
      secretAccessKey: _env.VIDEO_RECONCILIATION_SECRET_ACCESS_KEY,
    },
  });
}

async function reconcileStaging(
  orm: MikroORM<PostgreSqlDriver>,
  client: S3Client,
  apply: boolean,
): Promise<void> {
  let continuationToken: string | undefined;
  do {
    const page = await client.send(
      new ListObjectsV2Command({
        Bucket: VIDEO_STORAGE_BUCKET,
        Prefix: ENROLLMENT_VIDEO_STAGING_PREFIX,
        ContinuationToken: continuationToken,
        MaxKeys: 500,
      }),
      { abortSignal: AbortSignal.timeout(VIDEO_STORAGE_OPERATION_TIMEOUT_MS) },
    );

    for (const object of page.Contents ?? []) {
      if (!object.Key) continue;
      const intent = await orm.em.findOne(EnrollmentVideoUploadIntent, {
        stagingObjectKey: object.Key,
      });
      const active =
        intent?.status === ENROLLMENT_VIDEO_INTENT_PENDING_STATUS ||
        intent?.status === ENROLLMENT_VIDEO_INTENT_PROCESSING_STATUS;
      if (active) {
        output({ action: 'preserve', key: object.Key, reason: 'active_intent' });
        continue;
      }

      output({
        action: apply ? 'delete' : 'would_delete',
        key: object.Key,
        reason: intent ? `intent_${intent.status.toLowerCase()}` : 'no_intent',
      });
      if (apply) {
        await client.send(
          new DeleteObjectCommand({ Bucket: VIDEO_STORAGE_BUCKET, Key: object.Key }),
          { abortSignal: AbortSignal.timeout(VIDEO_STORAGE_OPERATION_TIMEOUT_MS) },
        );
      }
    }

    continuationToken = page.NextContinuationToken;
  } while (continuationToken);
}

async function inspectFinalObjects(
  orm: MikroORM<PostgreSqlDriver>,
  client: S3Client,
): Promise<void> {
  let continuationToken: string | undefined;
  do {
    const page = await client.send(
      new ListObjectsV2Command({
        Bucket: VIDEO_STORAGE_BUCKET,
        Prefix: ENROLLMENT_VIDEO_FINAL_PREFIX,
        ContinuationToken: continuationToken,
        MaxKeys: 500,
      }),
      { abortSignal: AbortSignal.timeout(VIDEO_STORAGE_OPERATION_TIMEOUT_MS) },
    );

    for (const object of page.Contents ?? []) {
      if (!object.Key) continue;
      const head = await client.send(
        new HeadObjectCommand({ Bucket: VIDEO_STORAGE_BUCKET, Key: object.Key }),
        { abortSignal: AbortSignal.timeout(VIDEO_STORAGE_OPERATION_TIMEOUT_MS) },
      );
      const intentId = head.Metadata?.[VIDEO_STORAGE_INTENT_METADATA_KEY];
      if (!intentId) {
        output({ action: 'review', key: object.Key, reason: 'missing_intent_marker' });
        continue;
      }
      const intent = await orm.em.findOne(EnrollmentVideoUploadIntent, { publicId: intentId });
      if (!intent || intent.finalObjectKey !== object.Key) {
        output({ action: 'review', key: object.Key, reason: 'unmatched_intent_marker' });
        continue;
      }
      output({
        action: 'preserve',
        key: object.Key,
        reason:
          intent.status === ENROLLMENT_VIDEO_INTENT_VERIFIED_STATUS
            ? 'verified_intent'
            : 'intent_requires_retry_or_review',
      });
    }

    continuationToken = page.NextContinuationToken;
  } while (continuationToken);
}

async function main(): Promise<void> {
  const apply = getVideoReconciliationMode(process.argv.slice(2)) === 'apply';
  const client = createOperatorClient();
  let orm: MikroORM<PostgreSqlDriver> | undefined;
  try {
    orm = await MikroORM.init<PostgreSqlDriver>(mikroOrmConfig);
    output({ mode: apply ? 'apply' : 'dry_run', prefix: ENROLLMENT_VIDEO_STAGING_PREFIX });
    await reconcileStaging(orm, client, apply);
    output({ mode: apply ? 'apply' : 'dry_run', prefix: ENROLLMENT_VIDEO_FINAL_PREFIX });
    await inspectFinalObjects(orm, client);
  } finally {
    client.destroy();
    if (orm) await orm.close(true);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'reconciliation failed';
  process.stderr.write(`video-storage reconciliation failed: ${message}\n`);
  process.exitCode = 1;
});
