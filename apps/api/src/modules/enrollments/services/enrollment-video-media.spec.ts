import { describe, expect, it } from 'vitest';

import { ENROLLMENT_VIDEO_MAX_SIZE_BYTES } from '#modules/enrollments/enrollment-video.constants.js';
import type { EnrollmentVideoContentType } from '#modules/enrollments/enrollment-video.constants.js';
import {
  InvalidEnrollmentVideoError,
  validateEnrollmentVideoMetadata,
} from './enrollment-video-media.js';

const webmProbe = {
  format: { format_name: 'matroska,webm', duration: '59.9' },
  streams: [
    { codec_type: 'video', codec_name: 'vp8', width: 1280, height: 720 },
    { codec_type: 'audio', codec_name: 'opus' },
  ],
};

describe('validateEnrollmentVideoMetadata', () => {
  it('accepts the approved WebM stream combination and returns reported metadata', () => {
    expect(validateEnrollmentVideoMetadata(webmProbe, 'video/webm', 500)).toEqual({
      container: 'webm',
      durationSeconds: 59.9,
      video: { codec: 'vp8', width: 1280, height: 720 },
      audio: { codec: 'opus' },
      sizeBytes: 500,
    });
  });

  it('accepts the approved MP4 stream combination', () => {
    expect(
      validateEnrollmentVideoMetadata(
        {
          format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2', duration: 10 },
          streams: [
            { codec_type: 'video', codec_name: 'h264', width: 640, height: 480 },
            { codec_type: 'audio', codec_name: 'aac' },
          ],
        },
        'video/mp4',
        500,
      ).container,
    ).toBe('mp4');
  });

  const invalidInputs: Array<[unknown, EnrollmentVideoContentType, number]> = [
    [{ ...webmProbe, streams: webmProbe.streams.slice(0, 1) }, 'video/webm', 500],
    [
      { ...webmProbe, format: { format_name: 'matroska,webm', duration: '60.1' } },
      'video/webm',
      500,
    ],
    [webmProbe, 'video/mp4', 500],
    [webmProbe, 'video/webm', ENROLLMENT_VIDEO_MAX_SIZE_BYTES + 1],
  ];

  it.each(invalidInputs)('rejects invalid media metadata', (probe, contentType, sizeBytes) => {
    expect(() => validateEnrollmentVideoMetadata(probe, contentType, sizeBytes)).toThrow(
      InvalidEnrollmentVideoError,
    );
  });
});
