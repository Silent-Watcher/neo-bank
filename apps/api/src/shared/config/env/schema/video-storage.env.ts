import { z } from 'zod';

export const videoStorageEnvSchema = z.object({
  // Dedicated Silo Service Account identity. Empty until an operator provisions
  // the private Bucket and application account; this does not block API startup.
  VIDEO_STORAGE_ACCESS_KEY_ID: z.string().default(''),
  // Secret paired with the dedicated Silo Service Account. Never use root credentials.
  VIDEO_STORAGE_SECRET_ACCESS_KEY: z.string().default(''),
  // Fixed executable path for the approved metadata-only FFprobe runtime.
  FFPROBE_PATH: z.string().startsWith('/').default('/usr/local/bin/ffprobe'),
  // Separate operator-only identity used by the reconciliation CLI; never set
  // these to the API Service Account or root credentials.
  VIDEO_RECONCILIATION_ENDPOINT: z.url().default('http://localhost:9000'),
  VIDEO_RECONCILIATION_ACCESS_KEY_ID: z.string().default(''),
  VIDEO_RECONCILIATION_SECRET_ACCESS_KEY: z.string().default(''),
});

export type VideoStorageEnv = z.infer<typeof videoStorageEnvSchema>;
