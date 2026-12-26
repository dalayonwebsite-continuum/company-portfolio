import { appendFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

const repository = 'dalayonwebsite-continuum/company-portfolio';
const github = 'https://github.com/' + repository;
const qaWorkflow = 'system-updates.yml';
const stageBranch = 'cms-updates';
const stagePreview = 'https://cms-updates--dalayon-website-continuum.netlify.app';
const releaseMarker = 'DALAYON_SYSTEM_RELEASE_V1: ';
const recoveryMarker = 'DALAYON_SYSTEM_RECOVERY_V1: ';
const shaPattern = /^[a-f0-9]{40}$/;
const isSha = value => typeof value === 'string' && shaPattern.test(value);
const validId = value => Number.isSafeInteger(value) && value > 0;

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

export function readReleaseInputs(env, recovery = false) {
  requireCondition(env.GITHUB_REPOSITORY === repository && env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
    env.GITHUB_REF === 'refs/heads/main' && isSha(env.GITHUB_SHA), 'Dispatch from DALAYON main only.');
  const actors = [...new Set([env.GITHUB_ACTOR, env.GITHUB_TRIGGERING_ACTOR])];
  requireCondition(actors.every(actor => typeof actor === 'string' && /^[\w.-]+$/.test(actor)), 'Invalid administrator identity.');
  const runId = Number(env.GITHUB_RUN_ID);
  const runAttempt = Number(env.GITHUB_RUN_ATTEMPT);
  requireCondition(validId(runId) && validId(runAttempt), 'Invalid workflow run identity.');
  const selectedSha = recovery ? env.RELEASE_COMMIT_SHA : env.EXPECTED_STAGING_SHA;
  requireCondition(isSha(selectedSha) && (recovery ? env.APPROVE_RECOVERY : env.APPROVE_PRIVATE_RELEASE) === 'true',
    'Explicit owner approval and the full exact commit SHA are required.');
  const deployId = env.VERIFIED_NETLIFY_DEPLOY_ID;
  if (!recovery) requireCondition(typeof deployId === 'string' && /^[a-f0-9]{24}$/.test(deployId),
    'Enter the exact Ready private staging deploy ID verified in Netlify.');
  return { actors, workflowSha: env.GITHUB_SHA, runId, runAttempt, selectedSha, ...(!recovery ? { deployId } : {}) };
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
  const jobs = await api.request('/actions/runs/' + latest.id + '/attempts/' + latest.run_attempt + '/jobs?per_page=100');
  policy.verifyQaJobs(jobs?.jobs);
  return { id: latest.id, attempt: latest.run_attempt };
}

function netlifyStageLabel(value) {
  return typeof value === 'string' && /netlify/i.test(value) && /dalayon-website-continuum/i.test(value) &&
    /(?:branch[- ]deploy|cms-updates)/i.test(value) && !/deploy[- ]preview/i.test(value);
}

// Only use public GitHub evidence associated with the exact commit and the
// known private staging project; the workflow never receives Netlify secrets.
async function verifyStageDeploy(api, sha, deployId) {
  const [checks, statuses, deployments] = await Promise.all([
    api.request('/commits/' + sha + '/check-runs?per_page=100'),
    api.request('/commits/' + sha + '/status?per_page=100'),
    api.request('/deployments?sha=' + sha + '&ref=' + stageBranch + '&per_page=100'),
  ]);
  const check = checks?.check_runs?.find(item => item.head_sha === sha && item.app?.slug === 'netlify' && netlifyStageLabel(item.name));
  if (check) {
    requireCondition(check.status === 'completed' && check.conclusion === 'success', 'The Netlify private staging check has not passed.');
    return { kind: 'github-netlify-check', deployId };
  }
  const status = statuses?.sha === sha && statuses.statuses?.find(item => netlifyStageLabel(item.context));
  if (status) {
    requireCondition(status.state === 'success', 'The Netlify private staging status has not passed.');
    return { kind: 'github-netlify-status', deployId };
  }
  const deployment = Array.isArray(deployments) && deployments.find(item => item.sha === sha && item.ref === stageBranch);
  if (validId(deployment?.id)) {
    const history = await api.request('/deployments/' + deployment.id + '/statuses?per_page=100');
    requireCondition(history?.[0]?.state === 'success' && [stagePreview, stagePreview + '/'].includes(history[0].environment_url),
      'The exact Netlify private staging deployment has not passed.');
    return { kind: 'github-netlify-deployment', deployId };
  }
  // The private Netlify project does not consistently expose deployment
  // evidence in GitHub. Require and record explicit owner attestation of the
  // exact Ready deploy ID; never label the manual evidence an API check.
  requireCondition(typeof deployId === 'string' && /^[a-f0-9]{24}$/.test(deployId), 'An exact owner-verified Ready deploy ID is required.');
  return { kind: 'owner-verified-private-deploy', deployId };
}

async function verifyStage(api, policy, inputs) {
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
  const deployment = await verifyStageDeploy(api, staged.sha, inputs.deployId);
  return { staged, approval, qa, paths, deployment };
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

export async function prepareRelease(api, policy, inputs) {
  await verifyAdmins(api, inputs);
  const planned = await verifyStage(api, policy, inputs);
  const latest = await verifyStage(api, policy, inputs);
  requireCondition(isDeepStrictEqual(planned, latest), 'Private staging or its approval/QA evidence changed during preparation.');
  const record = { mainSha: inputs.workflowSha, stagingSha: latest.staged.sha,
    candidateSha: latest.approval.candidateSha, kind: latest.approval.kind,
    ...(latest.approval.kind === 'typescript-7' ? { typescriptVersion: latest.approval.typescriptVersion } : {}),
    ...(latest.approval.kind === 'technology-major' ? { majorVersions: latest.approval.majorVersions } : {}),
    stageApprovalRun: latest.approval.runId, stageApprovalAttempt: latest.approval.runAttempt,
    stageQaRun: latest.qa.id, stageQaAttempt: latest.qa.attempt, deployment: latest.deployment,
    runId: inputs.runId, runAttempt: inputs.runAttempt };
  const branch = candidateBranch('cms-release', inputs.selectedSha, inputs);
  const result = await createCandidate(api, inputs, branch,
    'Prepare tested System Updates release\n\n' + releaseMarker + JSON.stringify(record), latest.staged.tree.sha, async () => {
      requireCondition(await readRef(api, stageBranch) === inputs.selectedSha, 'Private staging advanced during release preparation. Review the new stage.');
    });
  return { ...result, record, paths: latest.paths };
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
    ...(!recovery ? ['- Staging deploy: `' + result.record.deployment.deployId + '` (' + result.record.deployment.kind + ')'] : []),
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
