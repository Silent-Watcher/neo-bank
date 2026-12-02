export const VIDEO_STORAGE_CLIENT = Symbol('VIDEO_STORAGE_CLIENT');
export const VIDEO_STORAGE_PRESIGNING_CLIENT = Symbol('VIDEO_STORAGE_PRESIGNING_CLIENT');

export const VIDEO_STORAGE_INTERNAL_ENDPOINT = 'http://silo:9000';
export const VIDEO_STORAGE_BROWSER_ENDPOINT = 'http://localhost:9000';
export const VIDEO_STORAGE_BUCKET = 'neo-bank-enrollment-videos';
export const VIDEO_STORAGE_REGION = 'us-east-1';
export const VIDEO_STORAGE_INTENT_METADATA_KEY = 'enrollment-video-intent-id';
export const VIDEO_STORAGE_OPERATION_TIMEOUT_MS = 30_000;
export const VIDEO_STORAGE_POST_EXPIRATION_SECONDS = 10 * 60;
export const VIDEO_STORAGE_MIN_UPLOAD_SIZE_BYTES = 1;
export const VIDEO_STORAGE_RETRY_AFTER_SECONDS = 5;
export const VIDEO_MIN_RETRY_AFTER_SECONDS = 1;
