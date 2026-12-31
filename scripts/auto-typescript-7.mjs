import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { readTypeScriptMigrationObservation } from './typescript-migration-observation.mjs';
import { readOfficialTypeScriptLatest } from './prepare-typescript-7.mjs';
import { assertFreshQaRun, verifyQaJobs } from './stage-system-update.mjs';
import { readPublicationArtifact } from './auto-typescript-7-artifact.mjs';
import { managedAutomationRunTitle } from './github-automation-control.mjs';

export const repository = 'dalayonwebsite-continuum/company-portfolio';
const owner = 'dalayonwebsite-continuum';
const monitorWorkflow = 'monitor-typescript-7.yml';
const monitorName = 'TypeScript 7 compatibility monitor';
const autoWorkflow = 'auto-typescript-7.yml';
const autoName = 'Automatic TypeScript 7 migration candidate';
const qaWorkflow = 'system-updates.yml';
const qaName = 'System Updates QA';
const publicationJob = 'Publish guarded review branch';
const publicationStep = 'Validate candidate artifact and publish guarded branch';
const publicationUploadStep = 'Upload publication receipt';
const prepMarker = 'DALAYON_TYPESCRIPT7_PREPARATION_V1: ';
const candidateMarker = 'DALAYON_TYPESCRIPT7_AUTOMATIC_CANDIDATE_V1: ';
const candidateFiles = ['package.json', 'package-lock.json', 'tsconfig.json'];
const isSha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const isDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const isVersion = value => typeof value === 'string' && /^7\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/.test(value);
const isId = value => Number.isSafeInteger(value) && value > 0;
const sha256 = value => createHash('sha256').update(value).digest('hex');

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

export function candidateBranch(version, mainSha, revision) {
  requireCondition(isVersion(version) && isSha(mainSha) && isDigest(revision), 'Invalid automatic migration branch identity.');
  return `cms-migration/typescript-7-${version}-${mainSha}-auto-${revision.slice(0, 16)}`;
}

export function repositoryApi(token, fetcher = fetch) {
  requireCondition(typeof token === 'string' && token.length > 0, 'Missing scoped GitHub workflow token.');
  return { async request(path, { method = 'GET', body, allowMissing = false, redirectLocation = false } = {}) {
    requireCondition((path === '' || path.startsWith('/')) && !path.startsWith('//'), 'Invalid repository API path.');
    const response = await fetcher('https://api.github.com/repos/' + repository + path, {
      method, headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
      redirect: redirectLocation ? 'manual' : 'error', signal: AbortSignal.timeout(30000),
    });
    if (allowMissing && response.status === 404) return null;
    if (redirectLocation) {
      requireCondition(response.status === 302 && response.headers.get('Location'), 'Could not locate exact publication archive.');
      return response.headers.get('Location');
    }
    requireCondition(response.ok, `GitHub automatic migration request failed: ${method} ${path} (HTTP ${response.status}).`);
    return response.status === 204 ? null : response.json();
  } };
}

export function readInputs(env, event) {
  const input = { mainSha: env.GITHUB_SHA, runId: Number(env.GITHUB_RUN_ID), runAttempt: Number(env.GITHUB_RUN_ATTEMPT),
    event: env.GITHUB_EVENT_NAME, actor: env.GITHUB_ACTOR, triggeringActor: env.GITHUB_TRIGGERING_ACTOR, source: event.workflow_run };
  requireCondition(env.GITHUB_REPOSITORY === repository && env.GITHUB_REF === 'refs/heads/main' && isSha(input.mainSha) &&
    isId(input.runId) && isId(input.runAttempt) && ['workflow_run', 'workflow_dispatch'].includes(input.event), 'Automatic migration runs only from trusted DALAYON main.');
  return input;
}

async function readRef(api, branch, allowMissing = false) {
  const ref = await api.request('/git/ref/heads/' + branch, { allowMissing });
  if (allowMissing && ref === null) return null;
  requireCondition(ref?.ref === 'refs/heads/' + branch && ref.object?.type === 'commit' && isSha(ref.object.sha), 'Could not verify exact branch ref.');
  return ref.object.sha;
}

async function readCommit(api, sha) {
  const commit = await api.request('/git/commits/' + sha);
  requireCondition(commit?.sha === sha && isSha(commit.tree?.sha) && Array.isArray(commit.parents) &&
    commit.parents.every(parent => isSha(parent.sha)) && typeof commit.message === 'string', 'Could not verify exact commit tree.');
  return commit;
}

async function workflowIdentity(api, file, name) {
  const workflow = await api.request('/actions/workflows/' + file);
  requireCondition(workflow?.name === name && workflow.path === '.github/workflows/' + file && isId(workflow.id), 'Could not verify trusted workflow identity.');
  return workflow;
}

function runMatches(run, workflow, branch, head, events) {
  return (run?.name === workflow.name || workflow.name === monitorName && managedAutomationRunTitle(run)) && run.workflow_id === workflow.id && run.head_branch === branch &&
    run.head_sha === head && run.head_repository?.full_name === repository && events.includes(run.event) && isId(run.id) && isId(run.run_attempt);
}

export async function verifyTrigger(api, input) {
  if (await readRef(api, 'main') !== input.mainSha) return false;
  if (input.event === 'workflow_dispatch') {
    for (const actor of new Set([input.actor, input.triggeringActor])) {
      requireCondition(typeof actor === 'string' && /^[A-Za-z0-9_-]+$/.test(actor) &&
        (await api.request('/collaborators/' + actor + '/permission'))?.permission === 'admin', 'Manual fallback requires a DALAYON repository administrator.');
    }
    return true;
  }
  const source = input.source;
  const workflow = await workflowIdentity(api, monitorWorkflow, monitorName);
  if (!runMatches(source, workflow, 'main', input.mainSha, ['schedule', 'workflow_dispatch']) ||
    source.status !== 'completed' || source.conclusion !== 'success') return false;
  const run = await api.request(`/actions/runs/${source.id}/attempts/${source.run_attempt}`);
  return runMatches(run, workflow, 'main', input.mainSha, ['schedule', 'workflow_dispatch']) && run.id === source.id &&
    run.run_attempt === source.run_attempt && run.status === 'completed' && run.conclusion === 'success';
}

export async function inspect(api, input, readObservation, readOfficial = readOfficialTypeScriptLatest) {
  if (!await verifyTrigger(api, input)) return { state: 'waiting', reason: 'The source monitor or main revision changed. Wait for the next trusted scan.' };
  const observation = await readObservation();
  if (observation?.state !== 'review' || observation.prepareAllowed !== true) {
    requireCondition(observation && ['waiting', 'installed', 'review'].includes(observation.state), 'Could not establish current toolchain observation.');
    return { state: 'waiting', reason: 'Waiting for compatible upstream releases and completed issue evidence.' };
  }
  requireCondition(isVersion(observation.target) && isDigest(observation.revision), 'Invalid stable release or observation revision.');
  const official = await readOfficial(observation.target);
  const branch = candidateBranch(official.version, input.mainSha, observation.revision);
  const head = await readRef(api, branch, true);
  return { state: head ? 'existing' : 'generate', version: official.version, branch, observationRevision: observation.revision, official, head };
}

function parseMarker(message, marker) {
  const records = message.split('\n').filter(line => line.startsWith(marker));
  requireCondition(records.length === 1 && records[0].length <= 8192, 'The automatic migration receipt is missing or ambiguous. Preserve the branch for review.');
  return JSON.parse(records[0].slice(marker.length));
}

async function verifyPublicationJob(api, receipt) {
  const workflow = await workflowIdentity(api, autoWorkflow, autoName);
  const run = await api.request(`/actions/runs/${receipt.runId}/attempts/${receipt.runAttempt}`);
  requireCondition(runMatches(run, workflow, 'main', receipt.mainSha, ['workflow_run', 'workflow_dispatch']) &&
    run.id === receipt.runId && run.run_attempt === receipt.runAttempt, 'The automatic candidate publication workflow identity is unverifiable.');
  const result = await api.request(`/actions/runs/${receipt.runId}/attempts/${receipt.runAttempt}/jobs?per_page=100`);
  const job = Array.isArray(result?.jobs) && result.jobs.find(entry => entry.name === publicationJob);
  requireCondition(job && [publicationStep, publicationUploadStep].every(name =>
    job.steps?.some(step => step.name === name && step.conclusion === 'success')), 'The exact guarded publication steps did not succeed.');
}

export async function verifyExisting(api, input, state, readArtifact = readPublicationArtifact) {
  const head = await readRef(api, state.branch);
  const candidate = await readCommit(api, head);
  requireCondition(candidate.parents.length === 1, 'Existing automatic migration branch has changed. Preserve it for review.');
  const prep = await readCommit(api, candidate.parents[0].sha);
  const base = await readCommit(api, input.mainSha);
  const prepReceipt = parseMarker(prep.message, prepMarker);
  const receipt = parseMarker(candidate.message, candidateMarker);
  requireCondition(prep.tree.sha === base.tree.sha && candidate.tree.sha !== base.tree.sha &&
    isDeepStrictEqual(prep.parents.map(parent => parent.sha), [input.mainSha]) && prepReceipt.mode === 'automatic' &&
    prepReceipt.mainSha === input.mainSha && prepReceipt.version === state.version && prepReceipt.tarball === state.official.tarball &&
    prepReceipt.integrity === state.official.integrity && prepReceipt.observationRevision === state.observationRevision &&
    receipt.mainSha === input.mainSha && receipt.version === state.version && receipt.branch === state.branch &&
    receipt.preparationSha === prep.sha && receipt.observationRevision === state.observationRevision &&
    isId(receipt.runId) && isId(receipt.runAttempt) && prepReceipt.runId === receipt.runId && prepReceipt.runAttempt === receipt.runAttempt &&
    isDigest(receipt.artifactDigest), 'Existing automatic candidate receipt is unverifiable. Preserve the branch for review.');
  const expected = { ...receipt, headSha: head };
  // Trust an immutable publication artifact tied to the exact successful job,
  // rather than trusting a branch name or a commit-message claim alone.
  await verifyPublicationJob(api, expected);
  requireCondition(isDeepStrictEqual(await readArtifact(api, expected.runId, expected.runAttempt, expected.mainSha), expected),
    'The exact automatic candidate does not match its trusted publication receipt.');
  return expected;
}

export async function prepareCandidateCommit(api, input, state, artifact) {
  requireCondition(state.state === 'generate' && artifact.metadata.baseSha === input.mainSha && artifact.metadata.version === state.version &&
    artifact.metadata.observationRevision === state.observationRevision && isDeepStrictEqual(artifact.metadata.official, state.official) &&
    isDigest(artifact.digest), 'The validated candidate artifact no longer matches the current evidence.');
  const base = await readCommit(api, input.mainSha);
  const entries = [];
  for (const path of candidateFiles) {
    const bytes = artifact.files[path];
    requireCondition(Buffer.isBuffer(bytes) && bytes.length > 0 && sha256(bytes) === artifact.metadata.files[path], 'Candidate file digest mismatch.');
    const blob = await api.request('/git/blobs', { method: 'POST', body: { content: bytes.toString('base64'), encoding: 'base64' } });
    requireCondition(isSha(blob?.sha), 'Could not verify the prepared candidate blob.');
    entries.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  const tree = await api.request('/git/trees', { method: 'POST', body: { base_tree: base.tree.sha, tree: entries } });
  requireCondition(isSha(tree?.sha) && tree.sha !== base.tree.sha, 'Could not verify the prepared candidate tree.');
  const prepReceipt = { mode: 'automatic', mainSha: input.mainSha, version: state.version, tarball: state.official.tarball,
    integrity: state.official.integrity, observationRevision: state.observationRevision, runId: input.runId, runAttempt: input.runAttempt };
  const prep = await api.request('/git/commits', { method: 'POST', body: { message: 'Prepare automatic TypeScript 7 review\n\n' + prepMarker + JSON.stringify(prepReceipt),
    tree: base.tree.sha, parents: [input.mainSha] } });
  requireCondition(isSha(prep?.sha) && prep.tree?.sha === base.tree.sha && isDeepStrictEqual(prep.parents?.map(parent => parent.sha), [input.mainSha]),
    'Could not verify the automatic preparation commit.');
  const receipt = { mainSha: input.mainSha, version: state.version, branch: state.branch, preparationSha: prep.sha, runId: input.runId,
    runAttempt: input.runAttempt, artifactDigest: artifact.digest, observationRevision: state.observationRevision };
  const candidate = await api.request('/git/commits', { method: 'POST', body: { message: 'Prepare TypeScript 7 candidate for isolated QA\n\n' + candidateMarker + JSON.stringify(receipt),
    tree: tree.sha, parents: [prep.sha] } });
  requireCondition(isSha(candidate?.sha) && candidate.tree?.sha === tree.sha && isDeepStrictEqual(candidate.parents?.map(parent => parent.sha), [prep.sha]),
    'Could not verify the automatic candidate commit.');
  return { ...receipt, headSha: candidate.sha };
}

export async function finalizeCandidate(api, input, state, receipt) {
  // The exact validated receipt has been uploaded by the trusted preceding
  // step. Create the branch last so an interrupted upload cannot orphan it.
  requireCondition(state.state === 'generate' && receipt.branch === state.branch && receipt.mainSha === input.mainSha &&
    receipt.version === state.version && receipt.observationRevision === state.observationRevision &&
    receipt.runId === input.runId && receipt.runAttempt === input.runAttempt && isSha(receipt.headSha) &&
    await readRef(api, 'main') === input.mainSha && await readRef(api, state.branch, true) === null,
    'Main, upstream evidence or branch changed before publication. No review branch was created.');
  const created = await api.request('/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + state.branch, sha: receipt.headSha } });
  requireCondition(created?.ref === 'refs/heads/' + state.branch && created.object?.sha === receipt.headSha && created.object?.type === 'commit' &&
    await readRef(api, state.branch) === receipt.headSha, 'Could not verify the immutable automatic candidate branch.');
}
export async function latestCandidateQa(api, receipt, workflow) {
  const query = new URLSearchParams({ branch: receipt.branch, event: 'workflow_dispatch', head_sha: receipt.headSha, per_page: '100' });
  const result = await api.request(`/actions/workflows/${qaWorkflow}/runs?${query}`);
  requireCondition(Number.isSafeInteger(result?.total_count) && result.total_count <= 100 && Array.isArray(result.workflow_runs) &&
    result.workflow_runs.length === result.total_count, 'Could not establish the complete exact candidate QA history.');
  const runs = result.workflow_runs.filter(run => runMatches(run, workflow, receipt.branch, receipt.headSha, ['workflow_dispatch']));
  requireCondition(runs.length === result.workflow_runs.length, 'Candidate QA identity did not match the exact branch and head.');
  return runs.sort((a, b) => b.run_number - a.run_number || b.run_attempt - a.run_attempt || b.id - a.id)[0] ?? null;
}

export async function qaAndNotify(api, input, receipt, readCurrent, wait = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  async function isCurrent() {
    const state = await readCurrent();
    return state.state === 'existing' && state.branch === receipt.branch && state.head === receipt.headSha && await readRef(api, 'main') === input.mainSha;
  }
  if (!await isCurrent()) return 'stale';
  const workflow = await workflowIdentity(api, qaWorkflow, qaName);
  let run = await latestCandidateQa(api, receipt, workflow);
  if (!run) {
    await api.request(`/actions/workflows/${qaWorkflow}/dispatches`, { method: 'POST', body: { ref: receipt.branch, inputs: { expected_head_sha: receipt.headSha } } });
  } else if (run.status === 'completed' && run.conclusion === 'success' &&
    Date.now() - Date.parse(run.run_started_at || run.created_at) > 72 * 60 * 60 * 1000) {
    await api.request(`/actions/workflows/${qaWorkflow}/dispatches`, { method: 'POST', body: { ref: receipt.branch, inputs: { expected_head_sha: receipt.headSha } } });
    return 'testing';
  } else if (run.status === 'completed' && run.conclusion !== 'success' &&
    (input.event === 'workflow_dispatch' || run.run_attempt === 1 && run.conclusion === 'startup_failure')) {
    // Transient runner failures get one automatic retry. A trusted manual
    // fallback may retry an actual failed compatibility test after review.
    const previousAttempt = run.run_attempt;
    await api.request(`/actions/runs/${run.id}/rerun`, { method: 'POST' });
    for (let count = 0; count < 12; count++) {
      await wait(5000);
      run = await latestCandidateQa(api, receipt, workflow);
      if (run && run.run_attempt > previousAttempt) break;
    }
    if (!run || run.run_attempt <= previousAttempt) return 'testing';
  }
  for (let count = 0; count < 180 && (!run || run.status !== 'completed'); count++) {
    if (await readRef(api, 'main') !== input.mainSha || await readRef(api, receipt.branch) !== receipt.headSha) return 'stale';
    await wait(15000);
    run = await latestCandidateQa(api, receipt, workflow);
  }
  if (run?.status !== 'completed') return 'testing';
  if (run.conclusion !== 'success') return 'failed';
  assertFreshQaRun(run);
  const jobs = await api.request(`/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`);
  verifyQaJobs(jobs?.jobs);
  if (!await isCurrent()) return 'stale';
  // Never issue a readiness notice for an old successful attempt when a newer
  // one appeared or the main/evidence/branch changed during QA.
  const latest = await latestCandidateQa(api, receipt, workflow);
  if (latest?.id !== run.id || latest.run_attempt !== run.run_attempt || latest.conclusion !== 'success' || latest.status !== 'completed') return 'testing';
  return notifyOwner(api, receipt, run, async () => {
    if (!await isCurrent()) return false;
    const currentQa = await latestCandidateQa(api, receipt, workflow);
    if (currentQa?.id !== run.id || currentQa.run_attempt !== run.run_attempt || currentQa.status !== 'completed' || currentQa.conclusion !== 'success') return false;
    try { assertFreshQaRun(currentQa); return true; } catch { return false; }
  });
}

export async function notifyOwner(api, receipt, run, isCurrent) {
  const marker = `<!-- DALAYON_TYPESCRIPT7_READY_V1:${receipt.headSha} -->`;
  async function verifyOwner() {
    const repo = await api.request('');
    requireCondition(repo?.full_name === repository && repo.owner?.login === owner && repo.owner?.type === 'User' &&
      (await api.request(`/collaborators/${owner}/permission`))?.permission === 'admin', 'The DALAYON repository owner could not be verified.');
  }
  async function ensureAssignment(issue) {
    if (issue.assignees?.some(assignee => assignee.login === owner)) return 'already-notified';
    // Repair an interrupted issue creation on the same trusted open issue. Do
    // not overwrite another assignee or reopen a previously closed issue.
    if (issue.state !== 'open' || !Array.isArray(issue.assignees) || issue.assignees.length !== 0) return 'notification-needs-owner';
    await verifyOwner();
    if (!await isCurrent()) return 'stale';
    requireCondition(isId(issue.number), 'The existing readiness issue number could not be verified.');
    const assigned = await api.request(`/issues/${issue.number}/assignees`, { method: 'POST', body: { assignees: [owner] } });
    requireCondition(assigned?.number === issue.number && assigned.assignees?.some(assignee => assignee.login === owner),
      'Could not verify the owner assignment on the existing readiness issue.');
    return 'notified';
  }
  // Check all open and closed issues (the list endpoint is not search-indexed).
  // Workflow-level concurrency serializes notification attempts for this repository.
  for (let page = 1; page <= 100; page++) {
    const issues = await api.request(`/issues?state=all&per_page=100&page=${page}`);
    requireCondition(Array.isArray(issues), 'The readiness issue history is unverifiable.');
    const existing = issues.find(issue => !issue.pull_request && issue.user?.login === 'github-actions[bot]' && issue.user.type === 'Bot' &&
      typeof issue.body === 'string' && issue.body.includes(marker));
    if (existing) return ensureAssignment(existing);
    if (issues.length < 100) break;
    requireCondition(page < 100, 'Too many issues to establish notification idempotency safely.');
  }
  await verifyOwner();
  if (!await isCurrent()) return 'stale';
  const baseUrl = `https://github.com/${repository}`;
  const body = [marker, `The automatic TypeScript ${receipt.version} candidate completed the isolated compatibility and security tests.`, '',
    `- Candidate: [${receipt.headSha}](${baseUrl}/commit/${receipt.headSha})`,
    `- Review branch: [${receipt.branch}](${baseUrl}/tree/${receipt.branch})`,
    `- Tested main: ${receipt.mainSha}`, `- [Exact QA results](${baseUrl}/actions/runs/${run.id}/attempts/${run.run_attempt})`, '',
    'Review the exact candidate in System Updates. If you approve, use the owner-only TypeScript 7 private staging workflow with candidate type typescript-7-auto, the exact candidate SHA and version above, and the reviewed migration confirmation. Leave the PR number blank.',
    `[Open private staging approval](${baseUrl}/actions/workflows/stage-system-update.yml)`, '',
    'The candidate has not been staged, merged or published. Private preview verification and separate release approval are still required.'].join('\n');
  const issue = await api.request('/issues', { method: 'POST', body: { title: `TypeScript ${receipt.version} candidate ready for owner review`, body, assignees: [owner] } });
  requireCondition(isId(issue?.number) && issue.body?.includes(marker), 'The readiness issue could not be verified.');
  if (!issue.assignees?.some(assignee => assignee.login === owner)) return ensureAssignment(issue);
  return 'notified';
}

function output(env, values) {
  for (const [key, value] of Object.entries(values)) {
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${key}=${value}\n`);
  }
}

function summary(env, message) {
  console.log(message);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, message + '\n');
}

export async function runAutomatic(env = process.env, [command, artifactDir, receiptFile] = process.argv.slice(2)) {
  const api = repositoryApi(env.GH_TOKEN);
  const input = readInputs(env, JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')));
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  const readCurrent = () => inspect(api, input, () => readTypeScriptMigrationObservation(lock, undefined, env.GH_TOKEN));
  const state = await readCurrent();
  if (command === 'inspect') {
    summary(env, `Automatic TypeScript 7: ${state.state}. ${state.reason ?? state.branch}`);
    output(env, { state: state.state, version: state.version ?? '', revision: state.observationRevision ?? '' });
    return;
  }
  requireCondition(['publish', 'finalize', 'test'].includes(command), 'Unknown automatic migration task.');
  if (state.state === 'waiting' || state.version !== env.SYSTEM_UPDATE_EXPECTED_VERSION || state.observationRevision !== env.SYSTEM_UPDATE_EXPECTED_REVISION) {
    summary(env, 'Automatic TypeScript 7: current main or upstream evidence changed. No branch, QA dispatch or notification was performed.');
    output(env, { state: 'waiting' });
    return;
  }
  if (command === 'publish') {
    if (state.state === 'existing') {
      const receipt = await verifyExisting(api, input, state);
      summary(env, `Preserved exact existing automatic candidate ${receipt.headSha}.`);
      output(env, { state: 'existing' });
      return;
    }
    requireCondition(env.PREPARED_STATE === 'generate', 'A previously observed candidate branch disappeared. Preserve manual changes.');
    const metadataBytes = readFileSync(artifactDir + '/metadata.json');
    const artifact = { metadata: JSON.parse(metadataBytes), digest: sha256(metadataBytes),
      files: Object.fromEntries(candidateFiles.map(path => [path, readFileSync(artifactDir + '/' + path)])) };
    const receipt = await prepareCandidateCommit(api, input, state, artifact);
    writeFileSync(receiptFile, JSON.stringify(receipt), { flag: 'wx' });
    output(env, { state: 'prepared' });
    summary(env, `Prepared isolated review commit ${receipt.headSha}; the branch will be created only after the receipt upload.`);
    return;
  }
  if (command === 'finalize') {
    const receipt = JSON.parse(readFileSync(receiptFile, 'utf8'));
    await finalizeCandidate(api, input, state, receipt);
    summary(env, `Created isolated review candidate ${receipt.headSha}. No staging or release.`);
    return;
  }
  if (state.state !== 'existing') {
    summary(env, 'The exact automatic branch was not created. No QA dispatch or notification.');
    return;
  }
  const receipt = await verifyExisting(api, input, state);
  const status = await qaAndNotify(api, input, receipt, readCurrent);
  summary(env, `Automatic TypeScript 7 candidate ${receipt.headSha}: ${status}. Only exact successful QA can trigger an owner notice; private staging requires separate approval.`);
}
