import type { ConfigType } from '@nestjs/config';
import { registerAs } from '@nestjs/config';

import { _env } from './env/env.config.js';

export const VIDEO_STORAGE_CONFIG = Symbol('VIDEO_STORAGE_CONFIG');

const videoStorageConfig = registerAs(VIDEO_STORAGE_CONFIG, () => ({
  accessKeyId: _env.VIDEO_STORAGE_ACCESS_KEY_ID,
  secretAccessKey: _env.VIDEO_STORAGE_SECRET_ACCESS_KEY,
  ffprobePath: _env.FFPROBE_PATH,
}));

export default videoStorageConfig;
export type VideoStorageConfig = ConfigType<typeof videoStorageConfig>;
