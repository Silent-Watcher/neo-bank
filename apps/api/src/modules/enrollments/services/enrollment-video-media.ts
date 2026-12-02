import {
  ENROLLMENT_VIDEO_CONTENT_TYPES,
  ENROLLMENT_VIDEO_MAX_SIZE_BYTES,
} from '#modules/enrollments/enrollment-video.constants.js';

export interface EnrollmentVideoMediaReport {
  container: string;
  durationSeconds: number;
  video: { codec: string; width: number; height: number };
  audio: { codec: string };
  sizeBytes: number;
}

export class InvalidEnrollmentVideoError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateEnrollmentVideoMetadata(
  value: unknown,
  contentType: (typeof ENROLLMENT_VIDEO_CONTENT_TYPES)[number],
  sizeBytes: number,
): EnrollmentVideoMediaReport {
  if (!isRecord(value) || !Array.isArray(value.streams) || !isRecord(value.format)) {
    throw new InvalidEnrollmentVideoError('FFprobe output shape was invalid');
  }
  const streams = value.streams.filter(isRecord);
  const video = streams.find((stream) => stream.codec_type === 'video');
  const audio = streams.find((stream) => stream.codec_type === 'audio');
  const formatName = typeof value.format.format_name === 'string' ? value.format.format_name : '';
  const duration = Number(value.format.duration);
  const webm = contentType === ENROLLMENT_VIDEO_CONTENT_TYPES[0];
  const validContainer = webm ? formatName.includes('webm') : formatName.includes('mp4');
  const expectedVideoCodec = webm ? 'vp8' : 'h264';
  const expectedAudioCodec = webm ? 'opus' : 'aac';
  if (
    !video ||
    !audio ||
    !validContainer ||
    video.codec_name !== expectedVideoCodec ||
    audio.codec_name !== expectedAudioCodec ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    duration > 60 ||
    typeof video.width !== 'number' ||
    typeof video.height !== 'number' ||
    sizeBytes <= 0 ||
    sizeBytes > ENROLLMENT_VIDEO_MAX_SIZE_BYTES
  ) {
    throw new InvalidEnrollmentVideoError('Media metadata did not satisfy the accepted profile');
  }
  return {
    container: webm ? 'webm' : 'mp4',
    durationSeconds: duration,
    video: { codec: expectedVideoCodec, width: video.width, height: video.height },
    audio: { codec: expectedAudioCodec },
    sizeBytes,
  };
}
