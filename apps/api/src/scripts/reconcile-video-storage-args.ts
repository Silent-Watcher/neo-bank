export const VIDEO_RECONCILIATION_APPLY_FLAG = '--apply';

export type VideoReconciliationMode = 'dry_run' | 'apply';

export function getVideoReconciliationMode(args: readonly string[]): VideoReconciliationMode {
  if (args.length > 1 || args.some((argument) => argument !== VIDEO_RECONCILIATION_APPLY_FLAG)) {
    throw new Error('Usage: pnpm video-storage:reconcile [--apply]');
  }
  return args.length === 1 ? 'apply' : 'dry_run';
}
