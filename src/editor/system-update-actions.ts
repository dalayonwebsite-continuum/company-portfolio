import { compareStableVersions, gitCommit, stableVersion, systemUpdateBatchApprovalWorkflow, systemUpdateBatchWorkflow, systemUpdateRepository, type SystemUpdateBuild } from '../lib/system-updates';
import { isTypeScript7Version } from '../lib/typescript-migration';
import type { SystemUpdateStatus } from './system-updates';
import type { SecurityAuditStatus } from '../lib/system-update-monitor';

export type SystemUpdateAction = { action: 'prepare' } | { action: 'approve'; sha: string } |
  { action: 'owner-approve-version'; name: string; from: string; to: string } |
  { action: 'owner-cancel-version'; name: string; from: string; to: string } |
  { action: 'prepare-maintenance'; mode: 'all' | 'package' | 'security'; name?: string } |
  { action: 'retest'; target: 'main' | 'stage' | 'batch' | 'request'; sha: string; number?: number } |
  { action: 'stage-major'; sha: string; number: number } |
  { action: 'stage-compiler'; sha: string; version: string } |
  { action: 'review-actions'; sha: string; number: number } |
  { action: 'apply-release'; sha: string; baseSha: string; number: number } |
  { action: 'prepare-release'; sha: string; deployId: string; previousDeployId?: string };

export const ownerCloudBlockedVersion = (name: string, to: string) => name === '@tinacms/graphql' && to === '4.2.0';

export function systemUpdateActionsToken(environment = process.env) {
  const token = environment.DALAYON_SYSTEM_UPDATE_ACTIONS_TOKEN?.trim();
  return token && token !== 'disabled' ? token : undefined;
}

export function getSystemUpdateActionAvailability(build: SystemUpdateBuild, environment = process.env) {
  return { configured: Boolean(build.branch === 'main' && build.context === 'production' && build.commit &&
    environment.PUBLIC_DALAYON_UPDATE_PREVIEW !== '1' && systemUpdateActionsToken(environment)) };
}

export function parseSystemUpdateAction(body: string): SystemUpdateAction | undefined {
  if (body.length > 512) return undefined;
  try {
    const input = JSON.parse(body);
    if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
    if (input.action === 'prepare' && Object.keys(input).length === 1) return { action: 'prepare' };
    const name = typeof input.name === 'string' && input.name.length <= 214 && /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(input.name) ? input.name : undefined;
    if (input.action === 'owner-approve-version' || input.action === 'owner-cancel-version') {
      const from = stableVersion(input.from), to = stableVersion(input.to);
      if (name && from && to && Object.keys(input).length === 4 && from.split('.')[0] === to.split('.')[0] && compareStableVersions(to, from) > 0 &&
        (input.action === 'owner-cancel-version' || !ownerCloudBlockedVersion(name, to))) return { action: input.action, name, from, to };
      return undefined;
    }
    if (input.action === 'prepare-maintenance') {
      if (input.mode === 'all' && Object.keys(input).length === 2) return { action: 'prepare-maintenance', mode: 'all' };
      if ((input.mode === 'package' || input.mode === 'security') && name && Object.keys(input).length === 3) return { action: 'prepare-maintenance', mode: input.mode, name };
      return undefined;
    }
    const sha = gitCommit(input.sha);
    if (input.action === 'retest' && sha) {
      if (['main', 'stage', 'batch'].includes(input.target) && Object.keys(input).length === 3) return { action: 'retest', target: input.target, sha };
      if (input.target === 'request' && Number.isSafeInteger(input.number) && input.number > 0 && Object.keys(input).length === 4) return { action: 'retest', target: 'request', sha, number: input.number };
      return undefined;
    }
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
export async function dispatchSystemUpdate(action: SystemUpdateAction, token: string, fetcher: typeof fetch = fetch, currentMain?: string) {
  let workflow: string;
  let inputs: Record<string, string | boolean> | undefined;
  switch (action.action) {
    case 'prepare': workflow = systemUpdateBatchWorkflow; break;
    case 'owner-approve-version':
    case 'owner-cancel-version':
      if (action.action === 'owner-approve-version' && !gitCommit(currentMain)) return undefined;
      workflow = 'owner-cloud-update-approval.yml';
      inputs = { operation: action.action === 'owner-approve-version' ? 'approve' : 'cancel', expected_main_sha: currentMain ?? '',
        targets_json: JSON.stringify([{ name: action.name, from: action.from, to: action.to }]) };
      break;
    case 'prepare-maintenance': workflow = systemUpdateBatchWorkflow; inputs = { maintenance_mode: action.mode, package_name: action.name ?? '' }; break;
    case 'retest':
      if (!gitCommit(currentMain)) return undefined;
      workflow = 'retest-system-update.yml'; inputs = { target: action.target, expected_head_sha: action.sha, expected_main_sha: currentMain!,
        ...(action.target === 'request' ? { pull_request_number: String(action.number) } : {}) }; break;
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

export function maintenancePackageEligible(status: SystemUpdateStatus | undefined, name: string) {
  if (!status?.currentMain || status.githubState !== 'available') return false;
  const direct = status.technologyStack?.mainSha === status.currentMain && status.technologyStack.dependencies.find(pkg => pkg.name === name);
  return Boolean(direct && direct.installed && status.mainVersions?.[name] === direct.installed && direct.state === 'available' && direct.path === 'batch' && direct.cooldownState === 'eligible' ||
    status.packages.some(pkg => pkg.name === name && pkg.maintenanceEligible));
}

export function maintenanceSecurityEligible(status: SystemUpdateStatus | undefined, security: SecurityAuditStatus | undefined, name: string) {
  return Boolean(status?.currentMain && status.githubState === 'available' && security?.sha === status.currentMain && security.state !== 'unverified' &&
    security.findings?.some(finding => finding.name === name));
}

export function validateSystemUpdateAction(action: SystemUpdateAction, status: SystemUpdateStatus, security?: SecurityAuditStatus) {
  // The owner must be able to retract permission while registry or QA evidence is unavailable.
  // The cancellation workflow records its exact scope against trusted main independently.
  if (action.action === 'owner-cancel-version') return undefined;
  if (!status.currentMain || status.githubState !== 'available') return 'The current update status could not be verified. Refresh before continuing.';
  if (action.action === 'owner-approve-version') {
    if (ownerCloudBlockedVersion(action.name, action.to)) return 'This package version needs security review.';
    const exactRelease = (pkg: { latest?: string; cooldownState?: string; eligibleAt?: string }) => pkg.latest === action.to &&
      ['waiting', 'eligible'].includes(pkg.cooldownState ?? '') && Number.isFinite(Date.parse(pkg.eligibleAt ?? ''));
    const direct = status.technologyStack?.mainSha === status.currentMain && status.technologyStack.dependencies.find(pkg => pkg.name === action.name);
    const directMatch = direct && direct.state === 'available' && direct.path === 'batch' && direct.installed === action.from &&
      status.mainVersions?.[action.name] === action.from && exactRelease(direct);
    const transitive = status.packages.find(pkg => pkg.name === action.name && pkg.kind === 'Transitive');
    const transitiveMatch = transitive && transitive.state === 'available' && transitive.installed.length > 0 &&
      transitive.installed.every(version => version === action.from) && exactRelease(transitive);
    return directMatch || transitiveMatch ? undefined : 'The exact current package, compatible version or release timing could not be verified. Refresh before approving.';
  }
  if (action.action === 'prepare' || action.action === 'prepare-maintenance' || action.action === 'approve') {
    if (status.batch.state === 'unverified') return 'The combined update status could not be verified.';
    if (action.action === 'approve' && (status.batch.state !== 'ready' || status.batch.sha !== action.sha)) return 'This candidate is no longer ready for approval. Review the latest results.';
    if (action.action !== 'approve' && ['preparing', 'awaiting-tests', 'testing'].includes(status.batch.state)) return 'An update batch is already being tested. Refresh to see the latest results.';
    if (action.action === 'prepare-maintenance' && action.mode === 'package' && (!action.name || !maintenancePackageEligible(status, action.name))) return 'The package update, stable release timing or compatible review path could not be verified.';
    if (action.action === 'prepare-maintenance' && action.mode === 'security' && (!action.name || !maintenanceSecurityEligible(status, security, action.name))) return 'The current exact security audit does not confirm this finding. Refresh the audit before preparing a fix.';
    return undefined;
  }
  if (action.action === 'retest') {
    if (action.target === 'main') return action.sha === status.currentMain && status.mainQa?.state !== 'running' ? undefined : 'Current main changed or its QA is already running.';
    if (action.target === 'stage') return status.staging.state === 'available' && status.staging.sha === action.sha && status.staging.mainSha === status.currentMain &&
      status.staging.mainFreshness === 'current' && status.staging.qa?.state !== 'running' ? undefined : 'Private staging is behind main, the exact commit changed or its QA is already running.';
    if (action.target === 'batch') return status.batch.sha === action.sha && status.batch.report?.mainSha === status.currentMain &&
      (['failed', 'unverified'].includes(status.batch.state) || status.batch.state === 'stale' && status.batch.qa?.state === 'stale' || status.batch.state === 'awaiting-tests') &&
      status.batch.qa?.state !== 'running' ? undefined : 'The combined candidate changed, needs a new preparation or already has current tests.';
    const request = status.openRequests.find(request => request.number === action.number && request.sha === action.sha && request.state === 'open');
    return request?.retestEligible && ['failed', 'stale'].includes(request.qa?.state ?? '') ? undefined : 'This request needs a current-base candidate or already has a current review.';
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
