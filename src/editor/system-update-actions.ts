import { gitCommit, systemUpdateBatchApprovalWorkflow, systemUpdateBatchWorkflow, systemUpdateRepository, type SystemUpdateBuild } from '../lib/system-updates';
import { isTypeScript7Version } from '../lib/typescript-migration';
import type { SystemUpdateStatus } from './system-updates';

export type SystemUpdateAction = { action: 'prepare' } | { action: 'approve'; sha: string } |
  { action: 'stage-major'; sha: string; number: number } |
  { action: 'stage-compiler'; sha: string; version: string } |
  { action: 'review-actions'; sha: string; number: number } |
  { action: 'apply-release'; sha: string; baseSha: string; number: number } |
  { action: 'prepare-release'; sha: string; deployId: string; previousDeployId?: string };

export function systemUpdateActionsToken(environment = process.env) {
  const token = environment.DALAYON_SYSTEM_UPDATE_ACTIONS_TOKEN?.trim();
  return token && token !== 'disabled' ? token : undefined;
}

export function getSystemUpdateActionAvailability(build: SystemUpdateBuild, environment = process.env) {
  return { configured: Boolean(build.branch === 'main' && build.context === 'production' && build.commit &&
    environment.PUBLIC_DALAYON_UPDATE_PREVIEW !== '1' && systemUpdateActionsToken(environment)) };
}

export function parseSystemUpdateAction(body: string): SystemUpdateAction | undefined {
  if (body.length > 256) return undefined;
  try {
    const input = JSON.parse(body);
    if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
    if (input.action === 'prepare' && Object.keys(input).length === 1) return { action: 'prepare' };
    const sha = gitCommit(input.sha);
    if (input.action === 'approve' && Object.keys(input).length === 2 && sha) return { action: 'approve', sha };
    const number = input.number;
    if (['stage-major', 'review-actions'].includes(input.action) && Object.keys(input).length === 3 && sha && Number.isSafeInteger(number) && number > 0) {
      return { action: input.action, sha, number };
    }
    const baseSha = gitCommit(input.baseSha);
    if (input.action === 'apply-release' && Object.keys(input).length === 4 && sha && baseSha && sha !== baseSha && Number.isSafeInteger(number) && number > 0) {
      return { action: 'apply-release', sha, baseSha, number };
    }
    if (input.action === 'stage-compiler' && Object.keys(input).length === 3 && sha && isTypeScript7Version(input.version)) {
      return { action: 'stage-compiler', sha, version: input.version };
    }
    const deployId = typeof input.deployId === 'string' && /^[a-f0-9]{24}$/i.test(input.deployId) ? input.deployId.toLowerCase() : undefined;
    const previousDeployId = typeof input.previousDeployId === 'string' && /^[a-f0-9]{24}$/i.test(input.previousDeployId) ? input.previousDeployId.toLowerCase() : undefined;
    if (input.action === 'prepare-release' && sha && deployId && (Object.keys(input).length === 3 && input.previousDeployId === undefined ||
        Object.keys(input).length === 4 && previousDeployId && previousDeployId !== deployId)) {
      return { action: 'prepare-release', sha, deployId, ...(previousDeployId ? { previousDeployId } : {}) };
    }
  } catch { /* Invalid JSON is rejected. */ }
  return undefined;
}

// This server-only credential can dispatch fixed, trusted workflows. No
// client-provided ref, workflow name, repository, or arbitrary inputs are accepted.
export async function dispatchSystemUpdate(action: SystemUpdateAction, token: string, fetcher: typeof fetch = fetch) {
  let workflow: string;
  let inputs: Record<string, string | boolean> | undefined;
  switch (action.action) {
    case 'prepare': workflow = systemUpdateBatchWorkflow; break;
    case 'approve': workflow = systemUpdateBatchApprovalWorkflow; inputs = { expected_head_sha: action.sha, approve_combined_update: true }; break;
    case 'stage-major': workflow = 'stage-system-update.yml'; inputs = { pull_request_number: String(action.number), expected_head_sha: action.sha,
      candidate_type: 'technology-major', reviewed_migration: true }; break;
    case 'stage-compiler': workflow = 'stage-system-update.yml'; inputs = { expected_head_sha: action.sha,
      candidate_type: 'typescript-7-auto', reviewed_migration: true, expected_typescript_version: action.version }; break;
    case 'review-actions': workflow = 'review-github-actions.yml'; inputs = { pull_request_number: String(action.number), expected_head_sha: action.sha }; break;
    case 'apply-release': workflow = 'apply-system-release.yml'; inputs = { pull_request_number: String(action.number), expected_head_sha: action.sha,
      expected_base_sha: action.baseSha, approve_apply: true }; break;
    case 'prepare-release': workflow = 'prepare-system-release.yml'; inputs = { expected_staging_sha: action.sha,
      verified_netlify_deploy_id: action.deployId, approve_private_release: true,
      ...(action.previousDeployId ? { previous_ready_netlify_deploy_id: action.previousDeployId } : {}) }; break;
  }
  const response = await fetcher(`https://api.github.com/repos/${systemUpdateRepository}/actions/workflows/${workflow}/dispatches`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'DALAYON-System-Updates' },
    body: JSON.stringify({ ref: 'main', return_run_details: true, ...(inputs ? { inputs } : {}) }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    return undefined;
  }
  // Older dispatch responses can acknowledge a request without a run ID.
  // Never retry an accepted dispatch just to obtain tracking information.
  const details = response.status === 200 ? await response.json().catch(() => undefined) : undefined;
  const runId = details?.workflow_run_id;
  return Number.isSafeInteger(runId) && runId > 0 ? { runId: Number(runId) } : {};
}

export function validateSystemUpdateAction(action: SystemUpdateAction, status: SystemUpdateStatus) {
  if (!status.currentMain || status.githubState !== 'available') return 'The current update status could not be verified. Refresh before continuing.';
  if (action.action === 'prepare' || action.action === 'approve') {
    if (status.batch.state === 'unverified') return 'The combined update status could not be verified.';
    if (action.action === 'approve' && (status.batch.state !== 'ready' || status.batch.sha !== action.sha)) return 'This candidate is no longer ready for approval. Review the latest results.';
    if (action.action === 'prepare' && ['preparing', 'awaiting-tests', 'testing'].includes(status.batch.state)) return 'An update batch is already being tested. Refresh to see the latest results.';
    return undefined;
  }
  if (action.action === 'stage-compiler') {
    const candidate = status.automaticTypeScript;
    if (candidate?.state !== 'ready' || candidate.sha !== action.sha || candidate.version !== action.version || candidate.qa?.state !== 'passed') {
      return 'The exact compiler candidate is no longer ready. Review the current compatibility evidence.';
    }
    return undefined;
  }
  if (action.action === 'prepare-release') {
    const stage = status.staging;
    if (stage.state !== 'available' || stage.sha !== action.sha || stage.mainSha !== status.currentMain || stage.mainFreshness !== 'current' ||
      stage.qa?.state !== 'passed' || stage.preview !== 'verified' || stage.appliedMigration || stage.appliedRelease) {
      return 'Current private staging and deployment evidence must match the reviewed candidate. Refresh before preparing release.';
    }
    return undefined;
  }
  const candidate = status.openRequests.find(request => request.number === action.number && request.sha === action.sha && request.state === 'open');
  if (action.action === 'apply-release') {
    if (!candidate?.branch.startsWith('cms-release/') || candidate.releaseReason || candidate.qa?.state !== 'passed' || candidate.releaseCandidate?.baseSha !== action.baseSha ||
      action.baseSha !== status.currentMain || candidate.releaseCandidate.stagingSha !== status.staging.sha || status.staging.mainSha !== status.currentMain ||
      status.staging.mainFreshness !== 'current' || status.staging.qa?.state !== 'passed' || status.staging.preview !== 'verified' || status.staging.appliedRelease || status.staging.appliedMigration) {
      return 'The exact release candidate, current main, private stage or passing final QA could not be verified. Refresh before applying it.';
    }
    return undefined;
  }
  if (action.action === 'stage-major') {
    if (candidate?.candidateType !== 'technology-major' || candidate.migrationEligible !== true || candidate.qa?.state !== 'passed' ||
      candidate.dependencyScopeState !== 'verified' || candidate.dependencyScope?.baseSha !== status.currentMain || !candidate.dependencyScope.changes.length) {
      return 'The exact current-main major candidate is not ready or its resolved dependency scope could not be verified.';
    }
    return undefined;
  }
  if (candidate?.reviewPath !== 'github-actions' || candidate.platformQa?.state === 'running') return 'This infrastructure candidate is unavailable or already being reviewed.';
  return undefined;
}
