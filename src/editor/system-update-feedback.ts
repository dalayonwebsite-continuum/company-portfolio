import { systemUpdateRepository } from '../lib/system-updates';
import type { EditorFeedbackTone } from './action-feedback.client';
import type { SystemUpdateAction } from './system-update-actions';
import type { SystemUpdateStatus } from './system-updates';

const workflows: Record<SystemUpdateAction['action'], string> = {
  prepare: 'update-all.yml', approve: 'approve-update-all.yml', 'stage-major': 'stage-system-update.yml',
  'prepare-maintenance': 'update-all.yml', retest: 'retest-system-update.yml',
  'stage-compiler': 'stage-system-update.yml', 'review-actions': 'review-github-actions.yml',
  'prepare-release': 'prepare-system-release.yml', 'apply-release': 'apply-system-release.yml',
};

export type PendingSystemUpdate = {
  action: SystemUpdateAction['action']; runId: number; baseSha: string; startedAt: number;
  candidateSha?: string; number?: number; mode?: string; name?: string; target?: string;
};
export type UpdateFeedbackSnapshot = Pick<SystemUpdateStatus, 'checkedAt' | 'githubState' | 'currentMain' | 'activity'> & {
  batch?: Pick<SystemUpdateStatus['batch'], 'state' | 'preparationUrl'> & { report?: Pick<NonNullable<SystemUpdateStatus['batch']['report']>, 'runId' | 'mainSha'> & { maintenanceMode?: string; maintenancePackage?: string } };
};
type Feedback = { tone: EditorFeedbackTone | 'pending'; message: string };

export function isPendingSystemUpdate(value: unknown): value is PendingSystemUpdate {
  if (!value || typeof value !== 'object') return false;
  const item = value as PendingSystemUpdate;
  return Object.hasOwn(workflows, item.action) && Number.isSafeInteger(item.runId) && item.runId > 0 &&
    /^[a-f0-9]{40}$/i.test(item.baseSha) && Number.isFinite(item.startedAt) &&
    (item.action !== 'prepare-maintenance' || ['all', 'package', 'security'].includes(item.mode ?? '') && (item.mode === 'all' || Boolean(item.name))) &&
    (item.action !== 'retest' || ['main', 'stage', 'batch', 'request'].includes(item.target ?? '') && /^[a-f0-9]{40}$/i.test(item.candidateSha ?? ''));
}

const workflowComplete: Record<Exclude<SystemUpdateAction['action'], 'prepare' | 'prepare-maintenance'>, string> = {
  approve: 'Private staging approval completed. Review the staging checks and preview before preparing a release.',
  'stage-major': 'Major update staging approval completed. Review the new staging checks and preview.',
  'stage-compiler': 'Compiler staging approval completed. Review the new staging checks and preview.',
  'review-actions': 'GitHub Actions review workflow completed successfully. Review its exact test results.',
  'prepare-release': 'Private release preparation completed. Review the isolated release candidate and its new tests.',
  'apply-release': 'Approved release workflow completed successfully. Verify the new private deployment before publication.',
  retest: 'The exact compatibility retest passed. Review the refreshed test results before any next approval.',
};

export function getSystemUpdateFeedback(pending: PendingSystemUpdate, snapshot: UpdateFeedbackSnapshot | undefined, now = Date.now()): Feedback {
  const runUrl = `https://github.com/${systemUpdateRepository}/actions/runs/${pending.runId}`;
  const expired = now - pending.startedAt > 90 * 60_000;
  const waiting: Feedback = expired ? { tone: 'warning', message: 'The final result could not be verified here. Check the GitHub workflow before submitting another request.' } :
    { tone: 'pending', message: 'GitHub is processing the update request. Results refresh automatically while this page is open.' };
  if (!snapshot || snapshot.githubState !== 'available') return waiting;
  const run = snapshot.activity?.find(item => item.kind === workflows[pending.action] && item.url === runUrl && item.sha === pending.baseSha);
  if (run && ['failure', 'timed_out', 'startup_failure'].includes(run.state)) return { tone: 'failed', message: 'The update workflow failed. Open its test results and resolve the failure before retrying.' };
  if (run && ['cancelled', 'action_required', 'skipped', 'neutral', 'stale'].includes(run.state)) return { tone: 'warning', message: 'The workflow ended without a verified success. Review its results before continuing.' };
  if (pending.action !== 'prepare' && pending.action !== 'prepare-maintenance') return run?.state === 'success' ? { tone: 'success', message: workflowComplete[pending.action] } : waiting;

  if (snapshot.currentMain && snapshot.currentMain !== pending.baseSha) return { tone: 'warning', message: 'Main changed during the combined review. Check the current update batch before approving it.' };
  const batch = snapshot.batch;
  if (batch?.preparationUrl !== runUrl) return waiting;
  // The preparation run can complete before its candidate compatibility tests.
  // Only its matching, independently verified batch report can complete Update All.
  if (batch.report?.runId !== pending.runId || batch.report.mainSha !== pending.baseSha || pending.action === 'prepare-maintenance' &&
    (batch.report.maintenanceMode !== pending.mode || (batch.report.maintenancePackage ?? '') !== (pending.name ?? ''))) {
    if (batch.state === 'failed') return { tone: 'failed', message: 'Combined update preparation failed. Review the preparation results.' };
    if (batch.state === 'unverified' && run?.state === 'success') return { tone: 'warning', message: 'Preparation completed, but its exact batch results could not be verified. Refresh or inspect the workflow.' };
    if (batch.state === 'stale') return { tone: 'warning', message: 'The combined review is stale. Check the current update requests before preparing another batch.' };
    return waiting;
  }
  switch (batch.state) {
    case 'ready': return { tone: 'success', message: 'Combined update tests passed. Review and approve the tested batch for private staging when ready.' };
    case 'no-updates': return pending.mode === 'security' ? { tone: 'warning', message: 'No verified compatible security fix was prepared. Review the advisory and any remaining findings.' } :
      { tone: 'info', message: 'No compatible updates are available for this batch. Check any separate reviews for other updates.' };
    case 'failed': return { tone: 'failed', message: 'Combined update verification failed. Open the test results before trying again.' };
    case 'blocked': return { tone: 'warning', message: 'Some updates need attention before the batch can be approved. Review the blocked updates.' };
    case 'stale': return { tone: 'warning', message: 'The combined review is stale. Check the current update requests before preparing another batch.' };
    case 'unverified': return { tone: 'warning', message: 'The exact compatibility or security results could not be verified. Refresh and review the batch.' };
    case 'staged': case 'released': return { tone: 'success', message: 'The exact combined review passed. Review the latest staging and release status.' };
    case 'awaiting-tests': case 'testing': return expired ? waiting : { tone: 'pending', message: 'The candidate is prepared. Compatibility and security tests are being checked.' };
    default: return waiting;
  }
}
