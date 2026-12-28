import { appendFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

const repository = 'dalayonwebsite-continuum/company-portfolio';
const github = 'https://github.com/' + repository;
const qaWorkflow = 'system-updates.yml';
const stageBranch = 'cms-updates';
const stagePreview = 'https://cms-updates--dalayon-website-continuum.netlify.app';
const projectName = 'dalayon-website-continuum';
const deployIdPattern = /^[a-f0-9]{24}$/;
const releaseMarker = 'DALAYON_SYSTEM_RELEASE_V1: ';
const recoveryMarker = 'DALAYON_SYSTEM_RECOVERY_V1: ';
const shaPattern = /^[a-f0-9]{40}$/;
const isSha = value => typeof value === 'string' && shaPattern.test(value);
const validId = value => Number.isSafeInteger(value) && value > 0;

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function readDispatchIdentity(env) {
  requireCondition(env.GITHUB_REPOSITORY === repository && env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
    env.GITHUB_REF === 'refs/heads/main' && isSha(env.GITHUB_SHA), 'Dispatch from DALAYON main only.');
  const actors = [...new Set([env.GITHUB_ACTOR, env.GITHUB_TRIGGERING_ACTOR])];
  requireCondition(actors.every(actor => typeof actor === 'string' && /^[\w.-]+$/.test(actor)), 'Invalid administrator identity.');
  const runId = Number(env.GITHUB_RUN_ID);
  const runAttempt = Number(env.GITHUB_RUN_ATTEMPT);
  requireCondition(validId(runId) && validId(runAttempt), 'Invalid workflow run identity.');
  return { actors, workflowSha: env.GITHUB_SHA, runId, runAttempt };
}

export function readReleaseInputs(env, recovery = false) {
  const identity = readDispatchIdentity(env);
  const selectedSha = recovery ? env.RELEASE_COMMIT_SHA : env.EXPECTED_STAGING_SHA;
  requireCondition(isSha(selectedSha) && (recovery ? env.APPROVE_RECOVERY : env.APPROVE_PRIVATE_RELEASE) === 'true',
    'Explicit owner approval and the full exact commit SHA are required.');
  const deployId = env.VERIFIED_NETLIFY_DEPLOY_ID;
  if (!recovery) requireCondition(typeof deployId === 'string' && deployIdPattern.test(deployId),
    'Enter the exact Ready private staging deploy ID verified in Netlify.');
  const previousDeployId = env.PREVIOUS_READY_NETLIFY_DEPLOY_ID?.trim();
  if (!recovery && previousDeployId) requireCondition(deployIdPattern.test(previousDeployId) && previousDeployId !== deployId,
    'Enter the exact previous Ready deployment for current main, separate from private staging.');
  return { ...identity, selectedSha,
    ...(!recovery ? { deployId, ...(previousDeployId ? { previousDeployId } : {}) } : {}) };
}

export function readApplyInputs(env) {
  const identity = readDispatchIdentity(env);
  const number = Number(env.UPDATE_PR);
  requireCondition(/^[1-9]\d*$/.test(env.UPDATE_PR ?? '') && validId(number) &&
    isSha(env.EXPECTED_HEAD_SHA) && isSha(env.EXPECTED_BASE_SHA) && env.EXPECTED_BASE_SHA === identity.workflowSha &&
    env.APPROVE_APPLY === 'true',
    'Explicit owner approval, exact release PR head and the current main base are required.');
  return { ...identity, number, headSha: env.EXPECTED_HEAD_SHA };
}

function repositoryApi(token) {
  requireCondition(typeof token === 'string' && token.length > 0, 'Missing GitHub workflow token.');
  return {
    async request(path, { method = 'GET', body, allowMissing = false } = {}) {
      const response = await fetch('https://api.github.com/repos/' + repository + path, {
        method, headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}), redirect: 'error', signal: AbortSignal.timeout(30000),
      });
      if (allowMissing && response.status === 404) return null;
      requireCondition(response.ok, 'GitHub request failed: ' + method + ' ' + path + ' (HTTP ' + response.status + ').');
      return response.status === 204 ? null : response.json();
    },
  };
}

async function readRef(api, branch, allowMissing = false) {
  const ref = await api.request('/git/ref/heads/' + branch, { allowMissing });
  if (ref === null && allowMissing) return null;
  requireCondition(ref?.ref === 'refs/heads/' + branch && ref.object?.type === 'commit' && isSha(ref.object.sha),
    'Could not verify the ' + branch + ' branch.');
  return ref.object.sha;
}

async function readCommit(api, sha) {
  const commit = await api.request('/git/commits/' + sha);
  requireCondition(commit?.sha === sha && isSha(commit.tree?.sha) && Array.isArray(commit.parents) &&
    commit.parents.every(parent => isSha(parent.sha)) && typeof commit.message === 'string', 'Could not verify the commit.');
  return commit;
}

function receipt(commit, marker) {
  const records = commit.message.split('\n').filter(line => line.startsWith(marker));
  requireCondition(records.length === 1 && records[0].length <= 8192, 'The required trusted workflow receipt is missing.');
  try { return JSON.parse(records[0].slice(marker.length)); }
  catch { throw new Error('Invalid trusted workflow receipt.'); }
}

async function readTree(api, treeSha) {
  const result = await api.request('/git/trees/' + treeSha + '?recursive=1');
  requireCondition(result?.sha === treeSha && !result.truncated && Array.isArray(result.tree),
    'The complete candidate tree could not be verified.');
  const entries = result.tree.filter(entry => entry.type !== 'tree');
  requireCondition(entries.every(entry => typeof entry.path === 'string' && isSha(entry.sha) && typeof entry.mode === 'string') &&
    new Set(entries.map(entry => entry.path.toLowerCase())).size === entries.length, 'Invalid or ambiguous candidate paths.');
  return new Map(entries.map(({ path, mode, type, sha }) => [path, { mode, type, sha }]));
}

function changedPaths(before, after) {
  return [...new Set([...before.keys(), ...after.keys()])].filter(path =>
    !isDeepStrictEqual(before.get(path), after.get(path))).sort();
}

function verifyRegularChanges(before, after, paths) {
  requireCondition(paths.length > 0 && paths.length <= 200 && paths.every(path => [before.get(path), after.get(path)]
    .every(entry => !entry || (entry.type === 'blob' && entry.mode === '100644' && isSha(entry.sha)))),
  'Release changes must be regular non-executable files within the reviewed size limit.');
}

async function verifyAdmins(api, inputs) {
  for (const actor of inputs.actors) {
    const result = await api.request('/collaborators/' + encodeURIComponent(actor) + '/permission');
    requireCondition(result?.permission === 'admin', 'Only a DALAYON repository administrator may prepare a release or recovery.');
  }
  requireCondition(await readRef(api, 'main') === inputs.workflowSha, 'Main advanced after dispatch. Restart from the latest main.');
}

async function readWorkflow(api, filename, name) {
  const result = await api.request('/actions/workflows/' + filename);
  requireCondition(result?.name === name && result.path === '.github/workflows/' + filename && validId(result.id),
    'The expected trusted workflow is unavailable.');
  return result.id;
}

async function verifyWorkflowReceipt(api, record, filename, name) {
  requireCondition(validId(record.runId) && validId(record.runAttempt) && isSha(record.mainSha),
    'Invalid trusted approval receipt.');
  const workflowId = await readWorkflow(api, filename, name);
  const run = await api.request('/actions/runs/' + record.runId + '/attempts/' + record.runAttempt);
  requireCondition(run?.id === record.runId && run.run_attempt === record.runAttempt && run.workflow_id === workflowId &&
    run.name === name && run.head_branch === 'main' && run.head_sha === record.mainSha && run.event === 'workflow_dispatch' &&
    run.head_repository?.full_name === repository && run.status === 'completed' && run.conclusion === 'success',
    'The trusted owner approval workflow did not successfully complete for this exact receipt.');
  return run;
}

async function readExactQa(api, policy, branch, sha) {
  const workflowId = await readWorkflow(api, qaWorkflow, 'System Updates QA');
  const runs = await api.request('/actions/workflows/' + qaWorkflow + '/runs?branch=' + encodeURIComponent(branch) +
    '&event=workflow_dispatch&head_sha=' + sha + '&per_page=100');
  requireCondition(runs?.total_count <= 100 && Array.isArray(runs.workflow_runs), 'Could not verify exact QA history.');
  const latest = runs.workflow_runs.filter(run => run.workflow_id === workflowId && run.name === 'System Updates QA' &&
    run.head_sha === sha && run.head_branch === branch && run.event === 'workflow_dispatch' &&
    run.head_repository?.full_name === repository).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id)[0];
  requireCondition(latest?.status === 'completed' && latest.conclusion === 'success' && validId(latest.id) &&
    validId(latest.run_attempt), 'The latest exact private staging QA must pass before preparing a release.');
  const startedAt = policy.assertFreshQaRun(latest);
  const jobs = await api.request('/actions/runs/' + latest.id + '/attempts/' + latest.run_attempt + '/jobs?per_page=100');
  policy.verifyQaJobs(jobs?.jobs);
  return { id: latest.id, attempt: latest.run_attempt, startedAt };
}

function netlifyStageLabel(value) {
  return typeof value === 'string' && /netlify/i.test(value) && /dalayon-website-continuum/i.test(value) &&
    /(?:branch[- ]deploy|cms-updates)/i.test(value) && !/deploy[- ]preview/i.test(value);
}

function netlifyMainLabel(value) {
  return typeof value === 'string' && /netlify/i.test(value) && /dalayon-website-continuum/i.test(value) &&
    !/(?:branch[- ]deploy|cms-updates|deploy[- ]preview)/i.test(value);
}

// Only accept deployment IDs explicitly encoded in the trusted project's URL.
// A link to the stable branch or project alone cannot bind an exact deploy ID.
export function netlifyDeployIdFromUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
    if (url.hostname === 'app.netlify.com') {
      const path = url.pathname.split('/').filter(Boolean);
      if (['sites', 'projects'].includes(path[0]) && path[1] === projectName && path[2] === 'deploys' &&
        path.length === 4 && deployIdPattern.test(path[3])) return path[3];
    }
    const host = url.hostname.match(/^([a-f0-9]{24})--dalayon-website-continuum\.netlify\.app$/);
    if (host) return host[1];
  } catch { /* provider URL is absent or unusable */ }
  return null;
}

export async function verifyPrivateNetlifyAccess(deployId, fetcher = fetch) {
  requireCondition(deployIdPattern.test(deployId ?? ''), 'Invalid private staging deploy ID.');
  const deployOrigin = 'https://' + deployId + '--' + projectName + '.netlify.app';
  const result = {};
  for (const [name, url] of [['staging', stagePreview], ['deployment', deployOrigin], ['editor', deployOrigin + '/admin/index.html']]) {
    const response = await fetcher(url, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
    const status = response?.status;
    if (response?.body) await response.body.cancel().catch(() => {});
    requireCondition([401, 403].includes(status),
      'The exact private Netlify staging/preview did not deny anonymous access. Recheck its Ready status and access protection.');
    result[name] = status;
  }
  return result;
}

function trustedNetlifyActor(actor) {
  return ['netlify', 'netlify[bot]'].includes(actor?.login?.toLowerCase());
}

function deploymentEvidence(kind, deployId, urls = []) {
  const reportedIds = [...new Set(urls.map(netlifyDeployIdFromUrl).filter(Boolean))];
  requireCondition(!reportedIds.length || reportedIds.length === 1 && reportedIds[0] === deployId,
    'Netlify provider evidence names a different deployment ID. Review the exact Ready private deploy again.');
  return reportedIds.length ? { kind, deployId } :
    { kind: 'owner-verified-private-deploy', deployId, providerEvidence: kind };
}

// Only use trusted Netlify GitHub evidence associated with the exact commit.
// Anonymous privacy is checked without provider credentials. No secrets or
// actual customer records are needed for this release preflight.
async function verifyStageDeploy(api, sha, deployId, fetcher) {
  const [checks, statuses, deployments] = await Promise.all([
    api.request('/commits/' + sha + '/check-runs?per_page=100'),
    api.request('/commits/' + sha + '/status?per_page=100'),
    api.request('/deployments?sha=' + sha + '&ref=' + stageBranch + '&per_page=100'),
  ]);
  const check = checks?.check_runs?.find(item => item.head_sha === sha && item.app?.slug === 'netlify' && netlifyStageLabel(item.name));
  let evidence;
  if (check) {
    requireCondition(check.status === 'completed' && check.conclusion === 'success', 'The Netlify private staging check has not passed.');
    evidence = deploymentEvidence('github-netlify-check', deployId, [check.details_url]);
  }
  const status = statuses?.sha === sha && statuses.statuses?.find(item => netlifyStageLabel(item.context) && trustedNetlifyActor(item.creator));
  if (status) {
    requireCondition(status.state === 'success', 'The Netlify private staging status has not passed.');
    const statusEvidence = deploymentEvidence('github-netlify-status', deployId, [status.target_url]);
    if (!evidence || statusEvidence.kind !== 'owner-verified-private-deploy') evidence = statusEvidence;
  }
  const deployment = Array.isArray(deployments) && deployments.find(item => item.sha === sha && item.ref === stageBranch &&
    (item.performed_via_github_app?.slug === 'netlify' || trustedNetlifyActor(item.creator)));
  if ((!evidence || evidence.kind === 'owner-verified-private-deploy') && validId(deployment?.id)) {
    const history = await api.request('/deployments/' + deployment.id + '/statuses?per_page=100');
    const latest = history?.[0];
    requireCondition(latest?.state === 'success' && ([stagePreview, stagePreview + '/'].includes(latest.environment_url) ||
      netlifyDeployIdFromUrl(latest.environment_url) === deployId),
      'The exact Netlify private staging deployment has not passed.');
    evidence = deploymentEvidence('github-netlify-deployment', deployId, [latest.environment_url, latest.log_url, latest.target_url]);
  }
  // The private Netlify project does not consistently expose deployment
  // evidence in GitHub. Require and record explicit owner attestation of the
  // exact Ready deploy ID; never label the manual evidence an API check.
  requireCondition(typeof deployId === 'string' && deployIdPattern.test(deployId), 'An exact owner-verified Ready deploy ID is required.');
  return { ...(evidence ?? { kind: 'owner-verified-private-deploy', deployId }),
    anonymousAccess: await verifyPrivateNetlifyAccess(deployId, fetcher) };
}

async function verifyPreviousDeployReference(api, mainSha, deployId, stageDeployId) {
  requireCondition(!deployId || deployIdPattern.test(deployId) && deployId !== stageDeployId,
    'An exact previous Ready deployment ID, distinct from private staging, is required for a recovery reference.');
  const [checks, statuses] = await Promise.all([
    api.request('/commits/' + mainSha + '/check-runs?per_page=100'),
    api.request('/commits/' + mainSha + '/status?per_page=100'),
  ]);
  const candidates = [
    ...(checks?.check_runs ?? []).filter(item => item.head_sha === mainSha && item.app?.slug === 'netlify' && netlifyMainLabel(item.name))
      .map(item => ({ id: netlifyDeployIdFromUrl(item.details_url), passed: item.status === 'completed' && item.conclusion === 'success' })),
    ...(statuses?.sha === mainSha ? statuses.statuses ?? [] : []).filter(item => trustedNetlifyActor(item.creator) && netlifyMainLabel(item.context))
      .map(item => ({ id: netlifyDeployIdFromUrl(item.target_url), passed: item.state === 'success' })),
  ].filter(item => item.id);
  if (!deployId) {
    const verified = [...new Set(candidates.filter(item => item.passed && item.id !== stageDeployId).map(item => item.id))];
    // Automatically record a unique provider-bound baseline deployment. More
    // than one successful deployment needs an explicit owner selection.
    return verified.length === 1 ? { id: verified[0], verification: 'github-netlify' } : null;
  }
  if (candidates.length) requireCondition(candidates.some(item => item.id === deployId && item.passed),
    'The previous Ready deployment reference does not match successful Netlify evidence for current main.');
  // If GitHub only has a general project link (or no Netlify evidence), retain
  // the owner-attested deployment reference with a separate qualification.
  return { id: deployId, verification: candidates.length ? 'github-netlify' : 'owner-recorded' };
}

async function verifyStage(api, policy, inputs, fetcher) {
  requireCondition(await readRef(api, stageBranch) === inputs.selectedSha, 'Private staging changed after review.');
  const staged = await readCommit(api, inputs.selectedSha);
  const approval = receipt(staged, policy.stageApprovalMarker);
  requireCondition(['combined', 'routine', 'tinacms-v4', 'typescript-7', 'technology-major'].includes(approval?.kind) && approval.mainSha === inputs.workflowSha &&
    isSha(approval.candidateSha) && staged.parents.some(parent => parent.sha === approval.candidateSha),
  'This staging approval is stale or incomplete. Refresh and approve current main in private staging.');
  if (approval.kind === 'typescript-7') requireCondition(typeof approval.typescriptVersion === 'string' &&
    /^7\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/.test(approval.typescriptVersion),
    'The exact reviewed TypeScript compiler version is missing from the staging approval.');
  if (approval.kind === 'technology-major') policy.verifyTechnologyMajorReceipt(approval.majorVersions);
  const workflow = approval.kind === 'combined' ? ['approve-update-all.yml', 'Update All - Approve'] :
    ['stage-system-update.yml', 'Stage System Update'];
  await verifyWorkflowReceipt(api, approval, ...workflow);
  const source = await readCommit(api, approval.candidateSha);
  const base = await readCommit(api, inputs.workflowSha);
  requireCondition(source.tree.sha === staged.tree.sha, 'Staging tree differs from the approved candidate.');
  const [before, after, comparison] = await Promise.all([
    readTree(api, base.tree.sha), readTree(api, source.tree.sha),
    api.request('/compare/' + inputs.workflowSha + '...' + source.sha + '?per_page=100'),
  ]);
  const paths = changedPaths(before, after);
  verifyRegularChanges(before, after, paths);
  requireCondition(Array.isArray(comparison?.files) && comparison.files.length <= 200, 'Candidate changes could not be fully verified.');
  const comparedPaths = [...new Set(comparison.files.flatMap(file =>
    [file.filename, ...(file.previous_filename ? [file.previous_filename] : [])]))].sort();
  requireCondition(isDeepStrictEqual(paths, comparedPaths), 'Candidate tree changes differ from the reviewed file list.');
  const migration = ['typescript-7', 'technology-major'].includes(approval.kind) ? approval.kind : approval.kind === 'tinacms-v4';
  policy.verifyComparison(comparison, { changed_files: comparison.files.length }, inputs.workflowSha,
    approval.reviewedTinaLock === true, migration);
  if (approval.kind === 'combined') requireCondition(paths.every(path => ['package.json', 'package-lock.json'].includes(path)),
    'Combined release changed files outside the approved dependencies.');
  const qa = await readExactQa(api, policy, stageBranch, staged.sha);
  const deployment = await verifyStageDeploy(api, staged.sha, inputs.deployId, fetcher);
  const previousDeploy = await verifyPreviousDeployReference(api, inputs.workflowSha, inputs.previousDeployId, inputs.deployId);
  return { staged, approval, qa, paths, deployment, baselineTree: base.tree.sha, previousDeploy };
}

function candidateBranch(prefix, selectedSha, inputs) {
  return prefix + '/' + selectedSha + '-' + inputs.runId + '-' + inputs.runAttempt;
}

async function createCandidate(api, inputs, branch, message, tree, verifySource = async () => {}) {
  requireCondition(await readRef(api, 'main') === inputs.workflowSha, 'Main changed before candidate creation.');
  await verifySource();
  let sha = await readRef(api, branch, true);
  if (sha) {
    const existing = await readCommit(api, sha);
    requireCondition(existing.tree.sha === tree && existing.message === message &&
      isDeepStrictEqual(existing.parents.map(parent => parent.sha), [inputs.workflowSha]), 'The immutable candidate branch already exists with different contents.');
  } else {
    const commit = await api.request('/git/commits', { method: 'POST', body: { message, tree, parents: [inputs.workflowSha] } });
    requireCondition(isSha(commit?.sha) && commit.tree?.sha === tree &&
      isDeepStrictEqual(commit.parents?.map(parent => parent.sha), [inputs.workflowSha]), 'Created candidate did not match the verified tree.');
    sha = commit.sha;
    requireCondition(await readRef(api, 'main') === inputs.workflowSha && await readRef(api, branch, true) === null,
      'Main or the candidate branch changed during preparation.');
    await verifySource();
    await api.request('/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + branch, sha } });
  }
  requireCondition(await readRef(api, branch) === sha, 'Candidate branch could not be verified after creation.');
  await api.request('/actions/workflows/' + qaWorkflow + '/dispatches', { method: 'POST',
    body: { ref: branch, inputs: { expected_head_sha: sha } } });
  requireCondition(await readRef(api, 'main') === inputs.workflowSha, 'Main advanced during preparation. Review a fresh release candidate.');
  await verifySource();
  return { branch, sha };
}

export async function prepareRelease(api, policy, inputs, fetcher = fetch) {
  await verifyAdmins(api, inputs);
  const planned = await verifyStage(api, policy, inputs, fetcher);
  const latest = await verifyStage(api, policy, inputs, fetcher);
  requireCondition(isDeepStrictEqual(planned, latest), 'Private staging or its approval/QA evidence changed during preparation.');
  const record = { mainSha: inputs.workflowSha, stagingSha: latest.staged.sha,
    candidateSha: latest.approval.candidateSha, kind: latest.approval.kind,
    ...(latest.approval.kind === 'typescript-7' ? { typescriptVersion: latest.approval.typescriptVersion } : {}),
    ...(latest.approval.kind === 'technology-major' ? { majorVersions: latest.approval.majorVersions } : {}),
    stageApprovalRun: latest.approval.runId, stageApprovalAttempt: latest.approval.runAttempt,
    stageQaRun: latest.qa.id, stageQaAttempt: latest.qa.attempt, stageQaStartedAt: latest.qa.startedAt, deployment: latest.deployment,
    recoveryBaseline: { commit: inputs.workflowSha, tree: latest.baselineTree, previousDeploy: latest.previousDeploy },
    runId: inputs.runId, runAttempt: inputs.runAttempt };
  const branch = candidateBranch('cms-release', inputs.selectedSha, inputs);
  const result = await createCandidate(api, inputs, branch,
    'Prepare tested System Updates release\n\n' + releaseMarker + JSON.stringify(record), latest.staged.tree.sha, async () => {
      requireCondition(await readRef(api, stageBranch) === inputs.selectedSha, 'Private staging advanced during release preparation. Review the new stage.');
      requireCondition(isDeepStrictEqual(await readExactQa(api, policy, stageBranch, inputs.selectedSha), latest.qa),
        'Private staging QA changed during release preparation. Review the latest exact QA.');
    });
  return { ...result, record, paths: latest.paths };
}

async function verifyMainRequiredChecks(api) {
  const rules = await api.request('/rules/branches/main');
  requireCondition(Array.isArray(rules) && rules.some(rule => rule.type === 'required_status_checks' &&
    rule.parameters?.strict_required_status_checks_policy === true &&
    rule.parameters?.required_status_checks?.some(check => check.context === 'Compatibility and security')),
  'The active main ruleset must require up-to-date Compatibility and security checks before applying a release.');
}

async function readReleasePrQa(api, policy, pr, mainSha) {
  const workflowId = await readWorkflow(api, qaWorkflow, 'System Updates QA');
  const result = await api.request('/actions/workflows/' + qaWorkflow + '/runs?event=pull_request&head_sha=' +
    pr.head.sha + '&per_page=100');
  requireCondition(result?.total_count <= 100, 'Too many exact release PR QA results to verify safely.');
  const latest = policy.selectLatestQaRun(result.workflow_runs, pr, workflowId, mainSha);
  const jobs = await api.request('/actions/runs/' + latest.id + '/attempts/' + latest.run_attempt + '/jobs?per_page=100');
  policy.verifyQaJobs(jobs?.jobs);
  return { id: latest.id, attempt: latest.run_attempt, startedAt: policy.assertFreshQaRun(latest) };
}

async function verifyApplyEvidence(api, policy, inputs, fetcher) {
  const pr = await api.request('/pulls/' + inputs.number);
  requireCondition(pr?.number === inputs.number && pr.state === 'open' && pr.merged === false && pr.draft === false &&
    pr.mergeable === true && pr.head?.repo?.full_name === repository && pr.base?.repo?.full_name === repository &&
    pr.base.ref === 'main' && pr.base.sha === inputs.workflowSha && pr.head.sha === inputs.headSha &&
    /^cms-release\/[a-f0-9]{40}-[1-9]\d*-[1-9]\d*$/.test(pr.head.ref ?? ''),
  'Only an open, mergeable, exact same-repository prepared release PR against current main can be applied.');
  requireCondition(await readRef(api, pr.head.ref) === inputs.headSha, 'The prepared release branch changed after review.');
  const release = await readCommit(api, inputs.headSha);
  const record = receipt(release, releaseMarker);
  requireCondition(record?.mainSha === inputs.workflowSha && isSha(record.stagingSha) && isSha(record.candidateSha) &&
    validId(record.runId) && validId(record.runAttempt) &&
    pr.head.ref === candidateBranch('cms-release', record.stagingSha, record) &&
    isDeepStrictEqual(release.parents.map(parent => parent.sha), [inputs.workflowSha]),
  'The release PR is not an immutable prepared candidate directly based on the reviewed main revision.');
  requireCondition(record.recoveryBaseline?.commit === inputs.workflowSha && isSha(record.recoveryBaseline.tree) &&
    deployIdPattern.test(record.deployment?.deployId ?? '') &&
    ['staging', 'deployment', 'editor'].every(key => [401, 403].includes(record.deployment?.anonymousAccess?.[key])),
  'The release receipt must include the exact recovery baseline and independently verified private deploy.');
  await verifyWorkflowReceipt(api, record, 'prepare-system-release.yml', 'Prepare System Release');
  const stage = await verifyStage(api, policy, {
    workflowSha: inputs.workflowSha, selectedSha: record.stagingSha, deployId: record.deployment.deployId,
    previousDeployId: record.recoveryBaseline.previousDeploy?.id,
  }, fetcher);
  requireCondition(release.tree.sha === stage.staged.tree.sha && stage.baselineTree === record.recoveryBaseline.tree &&
    stage.approval.candidateSha === record.candidateSha && stage.approval.kind === record.kind &&
    stage.approval.runId === record.stageApprovalRun && stage.approval.runAttempt === record.stageApprovalAttempt &&
    isDeepStrictEqual(stage.approval.majorVersions, record.majorVersions) &&
    stage.approval.typescriptVersion === record.typescriptVersion &&
    stage.qa.id === record.stageQaRun && stage.qa.attempt === record.stageQaAttempt && stage.qa.startedAt === record.stageQaStartedAt,
  'Private staging approval, tested tree, exact versions or QA changed since release preparation. Prepare a fresh release.');
  requireCondition(isDeepStrictEqual(stage.deployment, record.deployment) &&
    isDeepStrictEqual(stage.previousDeploy, record.recoveryBaseline.previousDeploy),
  'Private deployment or recovery evidence changed. Verify and prepare a fresh release.');
  const comparison = await api.request('/compare/' + inputs.workflowSha + '...' + release.sha + '?per_page=100');
  const migration = ['typescript-7', 'technology-major'].includes(record.kind) ? record.kind : record.kind === 'tinacms-v4';
  policy.verifyComparison(comparison, pr, inputs.workflowSha, stage.approval.reviewedTinaLock === true, migration);
  const comparedPaths = [...new Set(comparison.files.flatMap(file =>
    [file.filename, ...(file.previous_filename ? [file.previous_filename] : [])]))].sort();
  requireCondition(comparison.ahead_by === 1 && isDeepStrictEqual(stage.paths, comparedPaths),
    'The release PR contains changes outside the verified private staging tree.');
  const qa = await readReleasePrQa(api, policy, pr, inputs.workflowSha);
  return { branch: pr.head.ref, release, record, qa, paths: stage.paths };
}

// The only mutation is GitHub's normal expected-head merge endpoint. The
// strict main rule remains responsible for rejecting a concurrent base change.
// Candidate code is never checked out or executed in this privileged workflow.
export async function applySystemRelease(api, policy, inputs, fetcher = fetch) {
  await verifyAdmins(api, inputs);
  await verifyMainRequiredChecks(api);
  const reviewed = await verifyApplyEvidence(api, policy, inputs, fetcher);
  const current = await verifyApplyEvidence(api, policy, inputs, fetcher);
  requireCondition(isDeepStrictEqual(reviewed, current), 'Release PR, private staging or QA evidence changed during review.');
  await verifyMainRequiredChecks(api);
  requireCondition(await readRef(api, 'main') === inputs.workflowSha && await readRef(api, current.branch) === inputs.headSha,
    'Main or the release PR head changed before applying the reviewed release.');
  const result = { pullRequest: inputs.number, baseSha: inputs.workflowSha, releaseSha: inputs.headSha, qaRun: current.qa.id };
  let merge;
  try {
    merge = await api.request('/pulls/' + inputs.number + '/merge', { method: 'PUT',
      body: { sha: inputs.headSha, merge_method: 'merge' } });
  } catch {
    // A timed-out or rejected mutation is never automatically retried. Read
    // the PR once to clarify whether GitHub actually completed the merge.
    let after;
    try { after = await api.request('/pulls/' + inputs.number); }
    catch { return { ...result, state: 'merge-outcome-unverified' }; }
    if (after?.merged === true && after.head?.sha === inputs.headSha && isSha(after.merge_commit_sha)) {
      merge = { merged: true, sha: after.merge_commit_sha };
    } else if (after?.merged === false && after.state === 'open') {
      throw new Error('GitHub did not apply the release. Recheck required reviews, latest base and branch rules before a fresh approval.');
    } else return { ...result, state: 'merge-outcome-unverified' };
  }
  if (merge?.merged === false) throw new Error('GitHub did not apply the release. Recheck main and required approvals before a fresh approval.');
  if (merge?.merged !== true || !isSha(merge.sha)) return { ...result, state: 'merge-outcome-unverified' };

  result.mergeSha = merge.sha;
  // Verify the actual returned merge commit preserves the approved release
  // tree and both exact parents before requesting post-merge checks.
  let mergedCommit, mainHead;
  try {
    mergedCommit = await readCommit(api, merge.sha);
    mainHead = await readRef(api, 'main');
  } catch { return { ...result, state: 'merged-unverified' }; }
  if (mergedCommit.tree.sha !== current.release.tree.sha ||
    !isDeepStrictEqual(mergedCommit.parents.map(parent => parent.sha), [inputs.workflowSha, inputs.headSha]))
    return { ...result, state: 'merged-unverified' };
  result.currentMain = mainHead;
  if (mainHead !== merge.sha) return { ...result, state: 'merged-main-advanced' };

  // Merges performed by GITHUB_TOKEN suppress ordinary Actions push event
  // triggers. Dispatch both exact-main checks and never dispatch a stale SHA.
  const checkWorkflows = [
    ['compatibility', qaWorkflow, 'System Updates QA'],
    ['security', 'security-advisory-monitor.yml', 'Security Advisory Monitor'],
  ];
  const checks = {};
  for (const [key, file, name] of checkWorkflows) {
    try {
      await readWorkflow(api, file, name);
      requireCondition(await readRef(api, 'main') === merge.sha, 'Main advanced after release.');
      await api.request('/actions/workflows/' + file + '/dispatches', { method: 'POST',
        body: { ref: 'main', inputs: { expected_head_sha: merge.sha } } });
      checks[key] = 'requested';
    } catch { checks[key] = 'dispatch-unconfirmed'; }
  }
  return { ...result, checks, state: Object.values(checks).every(value => value === 'requested') ? 'applied' : 'applied-checks-unconfirmed' };
}

export function recoveryChanges(before, released, current) {
  const paths = changedPaths(before, released);
  verifyRegularChanges(before, released, paths);
  requireCondition(paths.every(path => isDeepStrictEqual(current.get(path), released.get(path))),
    'A released file changed afterward. Automatic recovery is blocked to preserve subsequent work.');
  const expected = new Map(current);
  const changes = paths.map(path => {
    const original = before.get(path);
    if (original) {
      expected.set(path, original);
      return { path, ...original };
    }
    expected.delete(path);
    return { path, mode: '100644', type: 'blob', sha: null };
  });
  return { paths, expected, changes };
}

export async function prepareRecovery(api, policy, inputs) {
  await verifyAdmins(api, inputs);
  const release = await readCommit(api, inputs.selectedSha);
  const record = receipt(release, releaseMarker);
  requireCondition(record && isSha(record.mainSha) && isSha(record.stagingSha) && isSha(record.candidateSha) &&
    validId(record.runId) && validId(record.runAttempt) && isDeepStrictEqual(release.parents.map(parent => parent.sha), [record.mainSha]),
  'This commit is not an exact prepared release.');
  const branch = candidateBranch('cms-release', record.stagingSha, { runId: record.runId, runAttempt: record.runAttempt });
  requireCondition(await readRef(api, branch) === release.sha, 'The historical immutable release reference is missing or changed.');
  await verifyWorkflowReceipt(api, record, 'prepare-system-release.yml', 'Prepare System Release');
  const stage = await readCommit(api, record.stagingSha);
  requireCondition(stage.tree.sha === release.tree.sha, 'The release tree differs from its original private staging.');
  if (record.kind === 'technology-major') {
    const approval = receipt(stage, policy.stageApprovalMarker);
    policy.verifyTechnologyMajorReceipt(record.majorVersions);
    requireCondition(approval?.kind === record.kind && approval.mainSha === record.mainSha &&
      approval.candidateSha === record.candidateSha && approval.runId === record.stageApprovalRun &&
      approval.runAttempt === record.stageApprovalAttempt && isDeepStrictEqual(approval.majorVersions, record.majorVersions),
    'The released major technology versions differ from the original private staging approval.');
  }
  const comparison = await api.request('/compare/' + release.sha + '...' + inputs.workflowSha + '?per_page=1');
  requireCondition(comparison?.base_commit?.sha === release.sha && comparison.merge_base_commit?.sha === release.sha &&
    comparison.behind_by === 0 && ['ahead', 'identical'].includes(comparison.status),
  'The prepared release commit is not in current main history. Use a reviewed merge preserving the release commit.');
  const [previous, main] = await Promise.all([readCommit(api, record.mainSha), readCommit(api, inputs.workflowSha)]);
  if (record.recoveryBaseline) requireCondition(record.recoveryBaseline.commit === previous.sha &&
    record.recoveryBaseline.tree === previous.tree.sha &&
    (record.recoveryBaseline.previousDeploy === null ||
      (deployIdPattern.test(record.recoveryBaseline.previousDeploy?.id) &&
        ['github-netlify', 'owner-recorded'].includes(record.recoveryBaseline.previousDeploy?.verification))),
  'The recorded recovery baseline does not match the original release tree.');
  const [before, released, current] = await Promise.all([
    readTree(api, previous.tree.sha), readTree(api, release.tree.sha), readTree(api, main.tree.sha),
  ]);
  const plan = recoveryChanges(before, released, current);
  const tree = await api.request('/git/trees', { method: 'POST', body: { base_tree: main.tree.sha, tree: plan.changes } });
  requireCondition(isSha(tree?.sha) && !tree.truncated && isDeepStrictEqual(await readTree(api, tree.sha), plan.expected),
    'Generated recovery tree did not preserve all subsequent unrelated changes.');
  const recovery = { mainSha: inputs.workflowSha, releaseSha: release.sha, priorMainSha: previous.sha,
    runId: inputs.runId, runAttempt: inputs.runAttempt };
  const result = await createCandidate(api, inputs, candidateBranch('cms-recovery', inputs.selectedSha, inputs),
    'Prepare content-preserving System Updates recovery\n\n' + recoveryMarker + JSON.stringify(recovery), tree.sha);
  return { ...result, record: recovery, paths: plan.paths };
}

function writeSummary(env, result, recovery = false) {
  const text = [
    '## ' + (recovery ? 'System recovery prepared' : 'System release prepared'), '',
    '- Current main baseline: `' + result.record.mainSha + '`',
    '- Exact ' + (recovery ? 'recovery' : 'release') + ' candidate: `' + result.sha + '`',
    '- Candidate branch: `' + result.branch + '`',
    '- ' + (recovery ? 'Release selected for recovery: `' + result.record.releaseSha : 'Private staging verified: `' + result.record.stagingSha) + '`',
    ...(!recovery ? [
      '- Staging deploy: `' + result.record.deployment.deployId + '` (' + result.record.deployment.kind + ')',
      '- Anonymous access verified at stable staging, exact deploy and editor URL.',
      '- Private staging QA started: ' + result.record.stageQaStartedAt,
      '- Recovery source: exact baseline commit `' + result.record.recoveryBaseline.commit + '`, tree `' + result.record.recoveryBaseline.tree + '`.',
      result.record.recoveryBaseline.previousDeploy ?
        '- Previous Ready deployment: `' + result.record.recoveryBaseline.previousDeploy.id + '` (' + result.record.recoveryBaseline.previousDeploy.verification + ').' :
        '- Previous Ready deployment ID not recorded. Verify its exact ID before merging if deploy rollback is needed.',
      'The recovery receipt preserves version-controlled files. External services and their customer records require separately reviewed backup/restore procedures.',
    ] : []),
    '- Changed files: ' + result.paths.length,
    '- [Exact candidate commit](' + github + '/commit/' + result.sha + ')',
    '- [Review and open a pull request](' + github + '/compare/main...' + encodeURIComponent(result.branch) + '?expand=1)',
    '', 'Wait for the new exact candidate compatibility and security QA. Review the branch and use a merge which preserves the release commit SHA.',
    'The workflow only creates an isolated candidate and requests secret-free QA. No changes to main, deployment or publication were performed.', '',
  ].join('\n');
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, text + '\n');
  console.log(text);
}

export async function runPrepareRelease(policy, env = process.env) {
  const result = await prepareRelease(repositoryApi(env.GH_TOKEN), policy, readReleaseInputs(env));
  writeSummary(env, result);
  return result;
}

export async function runPrepareRecovery(policy, env = process.env) {
  const result = await prepareRecovery(repositoryApi(env.GH_TOKEN), policy, readReleaseInputs(env, true));
  writeSummary(env, result, true);
  return result;
}

export async function runApplyRelease(policy, env = process.env) {
  const result = await applySystemRelease(repositoryApi(env.GH_TOKEN), policy, readApplyInputs(env));
  const detail = {
    applied: 'The reviewed release was merged and both exact-main checks were requested. Wait for the checks and privately retest the resulting Netlify build.',
    'applied-checks-unconfirmed': 'The release was merged. One or both post-merge check requests could not be confirmed. Recheck Actions and dispatch only the missing checks, never repeat the merge.',
    'merged-main-advanced': 'The release was merged with its expected tree, but main subsequently advanced. Review and retest the current main revision before further release work.',
    'merged-unverified': 'GitHub reported a merge, but the resulting commit/tree could not be fully verified. Inspect main and the merged PR before any further action. Do not repeat the merge.',
    'merge-outcome-unverified': 'The merge outcome could not be safely determined. Inspect the PR and main first. Do not repeat the merge.',
  }[result.state];
  const summary = [
    '## Apply System Release', '',
    '- Exact prepared PR: #' + result.pullRequest,
    '- Reviewed main: `' + result.baseSha + '`',
    '- Reviewed release: `' + result.releaseSha + '`',
    '- Verified PR QA: ' + github + '/actions/runs/' + result.qaRun,
    ...(result.mergeSha ? ['- Merge commit: `' + result.mergeSha + '`'] : []),
    ...(result.currentMain ? ['- Verified current main: `' + result.currentMain + '`'] : []),
    ...Object.entries(result.checks ?? {}).map(([name, state]) => '- ' + name + ' check: ' + state),
    '', detail, 'Website publication remains a separate owner-approved action. No publish request was made.', '',
  ].join('\n');
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary + '\n');
  console.log(summary);
  if (result.state !== 'applied') process.exitCode = 1;
  return result;
}
