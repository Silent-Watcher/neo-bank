import { describe, expect, it } from 'vitest';

import { getVideoReconciliationMode } from './reconcile-video-storage-args.js';

describe('getVideoReconciliationMode', () => {
  it('defaults to dry-run mode', () => {
    expect(getVideoReconciliationMode([])).toBe('dry_run');
  });

  it('requires the explicit apply flag before staging cleanup can run', () => {
    expect(getVideoReconciliationMode(['--apply'])).toBe('apply');
  });

  it('rejects unknown and repeated flags', () => {
    expect(() => getVideoReconciliationMode(['--delete-all'])).toThrow('Usage:');
    expect(() => getVideoReconciliationMode(['--apply', '--apply'])).toThrow('Usage:');
  });
});
