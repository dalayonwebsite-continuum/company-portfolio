import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import * as policy from './stage-system-update.mjs';
import { verifyMaintenanceScope, verifyPreparedEvidence, resolvePreparedUpdates } from './dependency-maintenance.mjs';
import { verifyRoutineRegistryArtifacts } from './registry-release-evidence.mjs';
import { verifyBatchLock, majorChange } from './update-all.mjs';
import { createOwnerCloudApprovalApi, loadCloudApprovals } from './cloud-update-approvals.mjs';
import { verifyCloudDeployment } from './cloud-update-deploy.mjs';
import { cloudNotificationKey, createCloudUpdateNotificationSender, sampleCloudNotificationEvent, verifyCloudUpdateNotificationConfiguration } from './cloud-update-notification.mjs';

const repository = 'dalayonwebsite-continuum/company-portfolio';
const stageBranch = 'cms-updates';
const statusBranch = 'cms-migration/cloud-owner-status';
const statusPath = 'owner-cloud-update-status.json';
const qaWorkflow = 'system-updates.yml';
const securityWorkflow = 'security-advisory-monitor.yml';
const marker = 'DALAYON_OWNER_CLOUD_UPDATE_V1: ';
const emptyStatus = () => ({ version: 1, entries: [], job: null });
const phases = new Set(['queued', 'cooldown', 'preparing', 'candidate-tests', 'staging', 'release-checks', 'applying', 'post-release', 'applied', 'already-installed', 'blocked', 'cancelled']);
const historyMaximum = 100;
const notificationMaximum = 250;
const isSha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const isId = value => Number.isSafeInteger(value) && value > 0;
const version = /^(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/;
const namePattern = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const dependencyFiles = ['package.json', 'package-lock.json'];
const monitoredTina = ['tinacms', '@tinacms/tinacms', '@tinacms/app', '@tinacms/graphql', '@tinacms/schema-tools', '@tinacms/search'];

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

const grantKey = grant => `${grant.runId}-${grant.runAttempt}`;
const targetList = grant => grant.targets.map(({ name, from, to, kind }) => ({ name, from, to, kind }));
const digest = (grantId, baseSha) => createHash('sha256').update(`${grantId}:${baseSha}`).digest('hex');
const branches = (grantId, baseSha) => ({ candidateBranch: `cms-migration/cloud-owner/${digest(grantId, baseSha)}`, releaseBranch: `cms-release/cloud-${digest(grantId, baseSha)}` });
const runUrl = runId => `https://github.com/${repository}/actions/runs/${runId}`;
const entryKey = entry => `${entry.grantId}:${entry.name}:${entry.from}:${entry.to}`;

export function verifyCloudTargetScope(base, candidate, targets) {
  requireCondition(Array.isArray(targets) && targets.length > 0 && targets.length <= 12 &&
    new Set(targets.map(target => target.name)).size === targets.length, 'Invalid exact owner update scope.');
  for (const target of targets) {
    requireCondition(namePattern.test(target.name) && version.test(target.from) && version.test(target.to) &&
      ['direct', 'transitive'].includes(target.kind), 'Invalid stable owner-approved version.');
    const from = target.from.split('.').map(Number), to = target.to.split('.').map(Number);
    requireCondition(from[0] === to[0] && (to[1] > from[1] || to[1] === from[1] && to[2] > from[2]),
      'Major or non-increasing versions need separate owner review.');
  }
  verifyBatchLock(base.manifest, base.lock);
  verifyMaintenanceScope(base, candidate, targets);
  verifyBatchLock(candidate.manifest, candidate.lock);
  policy.verifyManifest(base.manifest, candidate.manifest);
  policy.verifyRoutineCoreUpdate(base.lock, candidate.lock, base.manifest, candidate.manifest);
  requireCondition(!majorChange(base, candidate), 'Separate major update review is required.');
  const selected = new Map(targets.map(target => [target.name, target]));
  // A package that the owner has not selected cannot silently change, even
  // when npm re-resolves a monitored Tina dependency as a transitive package.
  for (const name of monitoredTina) {
    const installed = lock => Object.entries(lock.packages).filter(([path, entry]) => path &&
      (entry.name ?? path.split('node_modules/').at(-1)) === name).map(([, entry]) => entry.version);
    const before = new Set(installed(base.lock));
    const after = new Set(installed(candidate.lock));
    const target = selected.get(name);
    requireCondition(target ? [...after].every(value => before.has(value) || value === target.to) :
      isDeepStrictEqual([...before].sort(), [...after].sort()), 'An unrelated monitored TinaCMS version changed: ' + name + '.');
  }
}

async function readRef(api, branch, missing = false) {
  const result = await api.request('/git/ref/heads/' + branch, { allowMissing: missing });
  if (result === null && missing) return null;
  requireCondition(result?.ref === 'refs/heads/' + branch && result.object?.type === 'commit' && isSha(result.object.sha), 'Could not verify the exact branch head.');
  return result.object.sha;
}

async function commit(api, sha) {
  const value = await api.request('/git/commits/' + sha);
  requireCondition(value?.sha === sha && isSha(value.tree?.sha) && Array.isArray(value.parents) && value.parents.every(parent => isSha(parent.sha)), 'Invalid commit response.');
  return value;
}

async function readSnapshot(api, sha) {
  const source = await commit(api, sha);
  const tree = await api.request('/git/trees/' + source.tree.sha);
  requireCondition(tree?.sha === source.tree.sha && !tree.truncated && Array.isArray(tree.tree) &&
    new Set(tree.tree.map(entry => entry.path.toLowerCase())).size === tree.tree.length, 'Candidate tree could not be verified.');
  const read = async path => {
    const entry = tree.tree.find(item => item.path === path);
    requireCondition(entry?.type === 'blob' && entry.mode === '100644' && isSha(entry.sha), 'Expected regular dependency files.');
    const raw = await api.request(`/contents/${path}?ref=${sha}`, { raw: true });
    requireCondition(typeof raw === 'string' && Buffer.byteLength(raw) <= 16 * 1024 * 1024, 'Dependency evidence unavailable.');
    return JSON.parse(raw);
  };
  return { commit: source, tree: tree.tree, manifest: await read('package.json'), lock: await read('package-lock.json') };
}

function verifyTreeScope(base, target) {
  const unchanged = snapshot => snapshot.tree.filter(entry => !dependencyFiles.includes(entry.path))
    .map(({ path, mode, type, sha }) => ({ path, mode, type, sha })).sort((a, b) => a.path.localeCompare(b.path));
  requireCondition(isDeepStrictEqual(unchanged(base), unchanged(target)), 'Cloud update modified files outside dependency scope.');
}

function receipt(job, role) {
  return marker + JSON.stringify({ grantId: job.grantId, mainSha: job.baseSha, targets: job.targets, role });
}

function verifyReceipt(source, job, role, parents) {
  requireCondition(typeof source.message === 'string' && source.message.split('\n').filter(line => line.startsWith(marker)).length === 1 &&
    source.message.split('\n').includes(receipt(job, role)) &&
    isDeepStrictEqual(source.parents.map(parent => parent.sha), parents), 'Cloud candidate receipt or base changed.');
}

async function createCommit(api, message, tree, parents) {
  const result = await api.request('/git/commits', { method: 'POST', body: { message, tree, parents } });
  requireCondition(isSha(result?.sha) && result.tree?.sha === tree && isDeepStrictEqual(result.parents?.map(parent => parent.sha), parents), 'Created commit did not match the exact reviewed tree.');
  return result.sha;
}

async function createTree(api, base, candidate) {
  const changes = [];
  for (const [path, key] of [['package.json', 'manifest'], ['package-lock.json', 'lock']]) {
    if (isDeepStrictEqual(base[key], candidate[key])) continue;
    const blob = await api.request('/git/blobs', { method: 'POST', body: { content: Buffer.from(JSON.stringify(candidate[key], null, 2) + '\n').toString('base64'), encoding: 'base64' } });
    requireCondition(isSha(blob?.sha), 'Could not create dependency blob.');
    changes.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  requireCondition(changes.length > 0, 'No new exact dependency versions need applying.');
  const result = await api.request('/git/trees', { method: 'POST', body: { base_tree: base.commit.tree.sha, tree: changes } });
  requireCondition(isSha(result?.sha) && !result.truncated, 'Could not create the exact dependency-only tree.');
  return result.sha;
}

async function advanceRef(api, branch, old, sha) {
  requireCondition(await readRef(api, branch, true) === old, 'Destination branch changed. Wait for a fresh review.');
  if (!old) await api.request('/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + branch, sha } });
  else if (old !== sha) await api.request('/git/refs/heads/' + branch, { method: 'PATCH', body: { sha, force: false } });
  requireCondition(await readRef(api, branch) === sha, 'Destination branch advance could not be confirmed.');
}

async function loadStatus(api) {
  const head = await readRef(api, statusBranch, true);
  if (!head) return { data: emptyStatus(), head: null, saved: JSON.stringify(emptyStatus()) };
  const item = await api.request(`/contents/${statusPath}?ref=${head}`, { allowMissing: true });
  if (!item) return { data: emptyStatus(), head, saved: JSON.stringify(emptyStatus()) };
  requireCondition(item.type === 'file' && isSha(item.sha) && item.encoding === 'base64' && typeof item.content === 'string' && item.content.length <= 500000, 'Cloud progress record could not be read.');
  const data = JSON.parse(Buffer.from(item.content, 'base64').toString('utf8'));
  requireCondition(data?.version === 1 && Array.isArray(data.entries) && data.entries.length <= 250 && (data.job === null || typeof data.job === 'object'), 'Cloud progress record is invalid.');
  return { data, head, blob: item.sha, saved: JSON.stringify(data) };
}

async function saveStatus(api, state, baseSha) {
  const serialized = JSON.stringify(state.data);
  if (serialized === state.saved) return;
  const encoded = Buffer.from(serialized + '\n').toString('base64');
  requireCondition(encoded.length <= 500000, 'Cloud progress record exceeded its verified size limit.');
  if (!state.head) {
    requireCondition(await readRef(api, statusBranch, true) === null, 'Cloud progress branch changed. Wait for a fresh run.');
    await api.request('/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + statusBranch, sha: baseSha } });
    state.head = baseSha;
  }
  requireCondition(await readRef(api, statusBranch) === state.head, 'Cloud progress changed while processing. Wait for a fresh run.');
  const result = await api.request('/contents/' + statusPath, { method: 'PUT', body: {
    branch: statusBranch, message: 'Record exact owner cloud update progress',
    content: encoded, ...(state.blob ? { sha: state.blob } : {}),
  } });
  requireCondition(isSha(result?.content?.sha) && isSha(result?.commit?.sha), 'Cloud progress write could not be confirmed.');
  state.head = result.commit.sha;
  state.blob = result.content.sha;
  state.saved = serialized;
}

function updateEntries(state, grant, status, message, id, cancellable, phase, now) {
  const previousPhase = state.data.entries.find(previous => previous.grantId === grant.id);
  const updatedAt = new Date(now).toISOString();
  const lastPhase = phase === 'blocked' && previousPhase && (previousPhase.phase === 'blocked' ? previousPhase.lastPhase : previousPhase.phase);
  const previousKnown = phases.has(previousPhase?.phase) ? previousPhase.phase : undefined;
  const entries = grant.targets.map(target => {
    const entry = { grantId: grant.id, runId: grant.runId, runAttempt: grant.runAttempt,
      name: target.name, from: target.from, to: target.to, status, message, runUrl: runUrl(id), eligibleAt: target.eligibleAt,
      phase, updatedAt, ...(phases.has(lastPhase) ? { lastPhase } : {}), ...(!cancellable ? { cancellable: false } : {}) };
    return state.data.entries.find(previous => entryKey(previous) === entryKey(entry) && previous.status === status && previous.message === message &&
      previous.cancellable === entry.cancellable && previous.phase === phase && previous.lastPhase === entry.lastPhase) ?? entry;
  });
  const keys = new Set(entries.map(entryKey));
  state.data.entries = [...entries, ...state.data.entries.filter(entry => !keys.has(entryKey(entry)))].slice(0, 250);
  // A group changing phase creates one event, rather than one per package.
  // Missing legacy history is not reconstructed or assigned past timestamps.
  if (previousKnown !== phase && (state.data.events === undefined || Array.isArray(state.data.events) && state.data.events.length <= historyMaximum)) {
    const event = { id: createHash('sha256').update(`${grant.id}:${id}:${phase}:${updatedAt}`).digest('hex'),
      grantId: grant.id, runId: grant.runId, runAttempt: grant.runAttempt, phase, updatedAt, runUrl: runUrl(id), message,
      ...(phases.has(lastPhase) ? { lastPhase } : {}) };
    state.data.events = [event, ...(state.data.events ?? []).filter(item => item?.id !== event.id)].slice(0, historyMaximum);
  }
}

/** Persist a receipt before any delivery. The caller must supply an event
 * observed in the current trusted reconciliation, never replay an event just
 * because a branch writer stored a pending notification. Gmail's send API has
 * no idempotency key, so possibly accepted sends are never automatically retried. */
async function deliverLifecycle({ api, state, baseSha, grant, kind, phase, message, id, now, sender }) {
  try {
    if (state.data.notifications !== undefined && (!Array.isArray(state.data.notifications) || state.data.notifications.length > notificationMaximum)) return;
    // Older approvals cannot be revived under their immutable run identity.
    // Retain receipts for twice the 30-day approval lifetime and always retain
    // receipts for the exact grant currently being reconciled.
    const notices = (state.data.notifications ?? []).filter(notice => notice?.grantId === grant.id ||
      !Number.isFinite(Date.parse(notice?.updatedAt)) || now() - Date.parse(notice.updatedAt) < 60 * 24 * 60 * 60_000);
    const at = new Date(now()).toISOString();
    const event = { grantId: grant.id, targets: grant.targets.map(({ name, from, to }) => ({ name, from, to })), kind, runId: id, at,
      ...(kind === 'blocked' ? { reason: message } : {}) };
    const key = cloudNotificationKey(event);
    const matching = notices.filter(notice => notice?.id === key);
    if (matching.length > 1) return;
    let previous = matching[0];
    // The ledger is display/dedup evidence only. Unknown, in-flight or sent
    // results stay terminal even when a subsequent workflow run is interrupted.
    if (previous && (!['pending', 'not-configured', 'rejected'].includes(previous.status) ||
      previous.grantId !== grant.id || previous.kind !== kind || previous.runId !== grant.runId || previous.runAttempt !== grant.runAttempt)) return;
    const write = async (status, extra = {}) => {
      previous = { id: key, grantId: grant.id, runId: grant.runId, runAttempt: grant.runAttempt, kind, phase,
        updatedAt: new Date(now()).toISOString(), status, message, ...extra };
      state.data.notifications = [previous, ...notices.filter(notice => notice?.id !== key)].slice(0, notificationMaximum);
      await saveStatus(api, state, baseSha);
    };
    if (!previous) {
      // Keep all receipts during the grant lifetime. If the bounded ledger is
      // full, suppress new emails rather than pruning potentially live keys.
      if (notices.length >= notificationMaximum) return;
      await write(sender ? 'pending' : 'not-configured');
    }
    if (!sender) return;
    const attempts = previous.attempts ?? 0;
    if (!Number.isSafeInteger(attempts) || attempts < 0 || attempts >= 3 || previous.status === 'rejected' &&
      (!Number.isFinite(Date.parse(previous.updatedAt)) || now() - Date.parse(previous.updatedAt) < 30 * 60_000)) return;
    await write('processing', { attempts: attempts + 1 });
    let outcome;
    try { outcome = await sender(event); } catch { outcome = 'unknown'; }
    await write(['sent', 'rejected', 'unknown'].includes(outcome) ? outcome : 'unknown', { attempts: attempts + 1 });
  } catch {
    // A notification delivery or checkpoint failure cannot authorize, block,
    // or change the result of an unrelated compatibility or release decision.
    // A persisted processing claim is left untouched after ambiguous delivery.
    console.warn('The owner cloud update notification could not be confirmed.');
  }
}

async function activeGrant(api, job, readApprovals, now) {
  const { active } = await readApprovals(api, { now: now() });
  const grant = active.find(value => value.id === job.grantId && grantKey(value) === job.grantId);
  requireCondition(grant && grant.expiresAt > now() && grant.targets.every(entry => entry.eligibleAt <= now()) &&
    isDeepStrictEqual(targetList(grant), job.targets), 'The exact approval expired, was revoked, changed or is not eligible yet.');
  return grant;
}

async function assertCurrent(api, job, readApprovals, now) {
  const grant = await activeGrant(api, job, readApprovals, now);
  requireCondition(await readRef(api, 'main') === job.baseSha, 'Main changed after preparation. Fresh compatibility review is required.');
  return grant;
}

async function validateCandidate(api, job, base, verifyEvidence, verifyArtifacts, resolve, resolved) {
  requireCondition(isSha(job.candidateSha) && await readRef(api, job.candidateBranch) === job.candidateSha, 'Exact candidate branch changed.');
  const candidate = await readSnapshot(api, job.candidateSha);
  verifyReceipt(candidate.commit, job, 'candidate', [job.baseSha]);
  verifyTreeScope(base, candidate);
  verifyCloudTargetScope(base, candidate, job.targets);
  await verifyEvidence(base, job.targets);
  const expected = resolved ?? await resolve(base, job.targets);
  requireCondition(isDeepStrictEqual(candidate.manifest, expected.manifest) && isDeepStrictEqual(candidate.lock, expected.lock),
    'The candidate lock differs from resolving only the exact selected update scope. Fresh review is required.');
  await verifyArtifacts(base.lock, candidate.lock);
  return candidate;
}

async function workflow(api, file, label) {
  const value = await api.request('/actions/workflows/' + file);
  requireCondition(value?.path === '.github/workflows/' + file && value.name === label && isId(value.id) && value.state === 'active', 'Trusted verification workflow is unavailable.');
  return value.id;
}

async function readQa(api, branch, sha, pr, baseSha, file = qaWorkflow, now = Date.now()) {
  const label = file === qaWorkflow ? 'System Updates QA' : 'Security Advisory Monitor';
  const workflowId = await workflow(api, file, label);
  const event = pr ? 'pull_request' : 'workflow_dispatch';
  const result = await api.request(`/actions/workflows/${file}/runs?branch=${encodeURIComponent(branch)}&event=${event}&head_sha=${sha}&per_page=100`);
  requireCondition(Number.isSafeInteger(result?.total_count) && result.total_count <= 100 && Array.isArray(result.workflow_runs), 'Exact QA results are unavailable.');
  const runs = result.workflow_runs.filter(run => run.workflow_id === workflowId && run.name === label && run.head_sha === sha &&
    run.head_branch === branch && run.head_repository?.full_name === repository && run.event === event &&
    (!pr || run.pull_requests?.some(link => link.number === pr.number && link.head.sha === sha)));
  runs.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id);
  const latest = runs[0];
  if (!latest) return { state: 'missing' };
  if (latest.status !== 'completed') return { state: 'running' };
  if (latest.conclusion !== 'success') return { state: 'failed' };
  try { policy.assertFreshQaRun(latest, now); } catch { return { state: 'stale' }; }
  if (file === qaWorkflow) {
    if (pr) policy.selectLatestQaRun(runs, pr, workflowId, baseSha);
    else policy.selectLatestAutomaticQaRun(runs, sha, branch, workflowId);
    const jobs = await api.request(`/actions/runs/${latest.id}/attempts/${latest.run_attempt}/jobs?per_page=100`);
    policy.verifyQaJobs(jobs?.jobs);
  }
  return { state: 'passed', id: latest.id, attempt: latest.run_attempt };
}

async function dispatchQa(api, branch, sha, file = qaWorkflow) {
  await workflow(api, file, file === qaWorkflow ? 'System Updates QA' : 'Security Advisory Monitor');
  await api.request('/actions/workflows/' + file + '/dispatches', { method: 'POST', body: { ref: branch, inputs: { expected_head_sha: sha } } });
}

async function requestQaOnce(api, job, branch, sha, key, now, file = qaWorkflow) {
  // A previously accepted or uncertain dispatch is never repeated blindly;
  // allow an hour for the run to become observable. Limit recovery attempts.
  const prior = job.requests?.[key];
  if (prior && now < prior.at + 60 * 60 * 1000) return;
  requireCondition(!prior || prior.count < 2, 'Could not confirm verification dispatch. Review the cloud run.');
  job.requests ??= {};
  job.requests[key] = { at: now, count: (prior?.count ?? 0) + 1 };
  await dispatchQa(api, branch, sha, file);
}

async function stageAvailable(api, job, main) {
  const head = await readRef(api, stageBranch, true);
  if (!head) return null;
  const staged = await commit(api, head);
  // Reuse only an exact cloud stage for this job, or a stage tree already
  // present in the reviewed main history (including a previous applied release).
  if (staged.message?.split('\n').includes(receipt(job, 'stage')) && staged.parents.at(-1)?.sha === job.candidateSha) return head;
  if (staged.tree.sha === main.commit.tree.sha) return head;
  const history = await api.request('/commits?sha=' + job.baseSha + '&per_page=100');
  requireCondition(Array.isArray(history) && history.length <= 100, 'Could not verify private staging against main history.');
  const bySha = new Map(history.map(item => [item.sha, item]));
  // An unmerged topic's tree can also appear on the second parent of a
  // historical merge. Only an actual first-parent main tree frees staging.
  let next = main.commit.parents[0]?.sha;
  for (let index = 0; next && index < history.length; index++) {
    const item = bySha.get(next);
    if (item?.commit?.tree?.sha === staged.tree.sha) return head;
    next = item?.parents?.[0]?.sha;
  }
  throw new Error('Existing private staging has unapplied or unverifiable changes. Finish its owner review first.');
}

async function exactPr(api, job) {
  const result = await api.request(`/pulls?state=all&head=${encodeURIComponent(repository.split('/')[0] + ':' + job.releaseBranch)}&base=main&per_page=10`);
  requireCondition(Array.isArray(result) && result.length < 10 && result.length <= 1, 'Release pull request identity is ambiguous.');
  if (!result.length) return undefined;
  const pr = await api.request('/pulls/' + result[0].number);
  requireCondition(isId(pr?.number) && pr.head?.repo?.full_name === repository && pr.base?.repo?.full_name === repository &&
    pr.head.ref === job.releaseBranch && pr.head.sha === job.releaseSha && pr.base.ref === 'main', 'Cloud release pull request changed.');
  return pr;
}

async function verifyMainRules(api) {
  const rules = await api.request('/rules/branches/main');
  requireCondition(Array.isArray(rules) && rules.some(rule => rule.type === 'required_status_checks' &&
    rule.parameters?.strict_required_status_checks_policy === true && rule.parameters?.required_status_checks?.some(check => check.context === 'Compatibility and security')),
    'Main must retain the strict required Compatibility and security check.');
}

function validateJob(job) {
  requireCondition(job && /^\d+-\d+$/.test(job.grantId) && isSha(job.baseSha) && Array.isArray(job.targets) &&
    isDeepStrictEqual(branches(job.grantId, job.baseSha), { candidateBranch: job.candidateBranch, releaseBranch: job.releaseBranch }), 'Unverifiable cloud job identity.');
}

async function verifyStage(api, job, candidate) {
  requireCondition(isSha(job.stageSha) && await readRef(api, stageBranch) === job.stageSha, 'Private staging has changed.');
  const staged = await commit(api, job.stageSha);
  requireCondition(staged.tree.sha === candidate.commit.tree.sha && staged.message?.split('\n').includes(receipt(job, 'stage')) &&
    staged.parents.at(-1)?.sha === job.candidateSha && staged.parents.length <= 2, 'Private staging is not the exact approved candidate.');
  return staged;
}

async function verifyRelease(api, job, candidate) {
  requireCondition(isSha(job.releaseSha) && await readRef(api, job.releaseBranch) === job.releaseSha, 'Release branch changed.');
  const release = await commit(api, job.releaseSha);
  verifyReceipt(release, job, 'release', [job.baseSha]);
  requireCondition(release.tree.sha === candidate.commit.tree.sha, 'Release tree differs from the verified candidate.');
  return release;
}

const cleanMessage = error => String(error?.message ?? 'Cloud evidence is incomplete.').replace(/[\r\n]/g, ' ').slice(0, 240);

/** A single bounded reconciliation pass. Every release mutation is bound to a
 * freshly validated, immutable exact grant and verified actual GitHub state. */
export async function runCloudUpdates(api, options, {
  now = Date.now, readApprovals = loadCloudApprovals, verifyEvidence = verifyPreparedEvidence,
  resolve = resolvePreparedUpdates, verifyArtifacts = verifyRoutineRegistryArtifacts,
  verifyDeploy = verifyCloudDeployment, createPull = undefined, notificationSender = undefined,
} = {}) {
  const currentMain = await readRef(api, 'main');
  requireCondition(currentMain === options.workflowSha && isId(options.runId), 'Cloud workflow main revision changed.');
  const state = await loadStatus(api);
  const approved = await readApprovals(api, { now: now() });
  let job = state.data.job;
  // Only one active release can own private staging. Cancellation or failure
  // preserves the exact candidate/PR for owner inspection, rather than merging it.
  for (const grant of approved.active) {
    const prior = state.data.entries.find(entry => entry.grantId === grant.id);
    const cooling = grant.targets.some(target => target.eligibleAt > now());
    if (!prior || !prior.phase && ['waiting', 'approved'].includes(prior.status)) updateEntries(state, grant, cooling ? 'waiting' : 'approved',
      'Owner approved these exact versions. Cloud verification will run after the release cooldown.', options.runId, true, cooling ? 'cooldown' : 'queued', now());
  }
  for (const inactive of approved.history ?? []) {
    const prior = state.data.entries.find(entry => entry.grantId === inactive.id);
    if (inactive.id !== job?.grantId && ['cancelled', 'superseded'].includes(inactive.status) && prior?.cancellable !== false && ['waiting', 'approved'].includes(prior?.status))
      updateEntries(state, inactive, 'cancelled', 'Owner authorization is no longer active. No update will be applied.', options.runId, false, 'cancelled', now());
  }
  if (job) validateJob(job);
  let grant = job && approved.active.find(value => value.id === job.grantId);
  let postMergeVerified = false;

  const status = async (stateName, message, phase, notice) => {
    const display = grant ?? approved.history?.find(value => value.id === job?.grantId);
    if (display) updateEntries(state, display, stateName, message, options.runId, !job?.mergeAttemptedAt && !job?.appliedSha, phase, now());
    await saveStatus(api, state, currentMain);
    if (notice && display && job && grantKey(display) === job.grantId && isDeepStrictEqual(targetList(display), job.targets)) {
      let verified = postMergeVerified;
      if (!verified && notice !== 'applied') {
        try { await activeGrant(api, job, readApprovals, now); verified = true; } catch { /* Revoked or unverifiable approval cannot authorize a notice. */ }
      }
      if (verified) await deliverLifecycle({ api, state, baseSha: currentMain, grant: display, kind: notice, phase, message, id: options.runId, now, sender: notificationSender });
    }
    return { status: stateName, message };
  };

  try {
    // A successful but uncertain or interrupted merge must be reconciled using
    // the actual exact PR and merge parents before any new release work.
    if (job?.releaseSha && !job.appliedSha) {
      const pr = await exactPr(api, job);
      if (pr?.merged === true && isSha(pr.merge_commit_sha)) job.appliedSha = pr.merge_commit_sha;
    }
    if (job?.appliedSha) {
      requireCondition(isSha(job.appliedSha) && currentMain === job.appliedSha, 'Cloud merge completed but main has changed. Verify its latest private build manually.');
      const pr = await exactPr(api, job);
      const [applied, release] = await Promise.all([commit(api, job.appliedSha), commit(api, job.releaseSha)]);
      requireCondition(pr?.merged === true && pr.merge_commit_sha === job.appliedSha &&
        applied.tree.sha === release.tree.sha && isDeepStrictEqual(applied.parents.map(parent => parent.sha), [job.baseSha, job.releaseSha]), 'Actual cloud merge could not be verified.');
      verifyReceipt(release, job, 'release', [job.baseSha]);
      const [base, released] = await Promise.all([readSnapshot(api, job.baseSha), readSnapshot(api, job.releaseSha)]);
      verifyTreeScope(base, released);
      verifyCloudTargetScope(base, released, job.targets);
      postMergeVerified = true;
      // This is a post-merge check of actual repository state, not authority
      // to perform another merge. It may finish even after consent expires.
      const qa = await readQa(api, 'main', job.appliedSha, undefined, undefined, qaWorkflow, now());
      const security = await readQa(api, 'main', job.appliedSha, undefined, undefined, securityWorkflow, now());
      if (qa.state === 'failed' || security.state === 'failed') return status('blocked', 'Update was applied, but post-release tests failed. Review the private build before any further update.', 'blocked', 'blocked');
      if (qa.state !== 'passed' || security.state !== 'passed') {
        requireCondition(await readRef(api, 'main') === job.appliedSha, 'Main advanced before post-release checks.');
        if (['missing', 'stale'].includes(qa.state)) await requestQaOnce(api, job, 'main', job.appliedSha, 'main', now());
        if (['missing', 'stale'].includes(security.state)) await requestQaOnce(api, job, 'main', job.appliedSha, 'security', now(), securityWorkflow);
        return status('testing', 'Update applied to main. Exact post-release security and compatibility checks are still running.', 'post-release');
      }
      const deploy = await verifyDeploy({ api, sha: job.appliedSha, branch: 'main', netlifyToken: options.netlifyToken, siteId: options.siteId, liveVisibility: options.liveVisibility });
      requireCondition(deploy.publishedDeployId === job.publishedDeployId, 'The published deployment changed after the release. Review the deployment lock.');
      // Retain the job through status and notification checkpoint writes so a
      // restart between observing success and claiming delivery can reverify it.
      const completed = await status('applied', 'Cloud update and exact post-release checks passed. The new private build is Ready. Verify the signed-in editor before publication.', 'applied', 'applied');
      state.data.job = null;
      await saveStatus(api, state, currentMain);
      return completed;
    }
    if (job && (!grant || job.baseSha !== currentMain)) {
      if (grant) {
        const blocked = await status('blocked', 'Main changed during the approved cloud review. Inspect the isolated candidate and approve the exact versions again.', 'blocked', 'blocked');
        state.data.job = null;
        await saveStatus(api, state, currentMain);
        return blocked;
      }
      state.data.job = null;
      return status('cancelled', 'Owner authorization is no longer active. No further update or release will be applied.', 'cancelled');
    }
    if (!job) {
      grant = approved.active.find(value => value.targets.every(target => target.eligibleAt <= now()) &&
        !state.data.entries.some(entry => entry.grantId === value.id && ['applied', 'blocked', 'cancelled'].includes(entry.status)));
      if (!grant) {
        if (approved.active.length || state.head) await saveStatus(api, state, currentMain);
        return { status: 'waiting', message: 'No eligible exact owner-approved release requires processing.' };
      }
      requireCondition(grantKey(grant) === grant.id && grant.expiresAt > now(), 'Invalid current owner approval.');
      job = { grantId: grant.id, targets: targetList(grant), baseSha: currentMain, ...branches(grant.id, currentMain), requests: {} };
      state.data.job = job;
      await status('testing', 'Preparing only the owner-approved versions and their required dependency changes.', 'preparing');
    }
    grant = await assertCurrent(api, job, readApprovals, now);
    const base = await readSnapshot(api, job.baseSha);
    if (job.targets.every(target => base.lock.packages?.['node_modules/' + target.name]?.version === target.to)) {
      state.data.job = null;
      return status('applied', 'The owner-approved versions are already installed in current main. No duplicate release was created.', 'already-installed');
    }
    if (!job.candidateSha) {
      await verifyEvidence(base, job.targets);
      await assertCurrent(api, job, readApprovals, now);
      await status('testing', 'Preparing only the owner-approved versions and their required dependency changes.', 'preparing', 'started');
      const candidate = await resolve(base, job.targets);
      verifyCloudTargetScope(base, candidate, job.targets);
      await verifyArtifacts(base.lock, candidate.lock);
      await assertCurrent(api, job, readApprovals, now);
      const existing = await readRef(api, job.candidateBranch, true);
      if (existing) job.candidateSha = existing;
      else {
        const tree = await createTree(api, base, candidate);
        const sha = await createCommit(api, 'Prepare exact owner-approved cloud update\n\n' + receipt(job, 'candidate'), tree, [job.baseSha]);
        const created = await readSnapshot(api, sha);
        verifyTreeScope(base, created);
        requireCondition(isDeepStrictEqual(created.manifest, candidate.manifest) && isDeepStrictEqual(created.lock, candidate.lock), 'Created candidate differs from resolved exact package versions.');
        await assertCurrent(api, job, readApprovals, now);
        await advanceRef(api, job.candidateBranch, null, sha);
        job.candidateSha = sha;
      }
      await validateCandidate(api, job, base, verifyEvidence, verifyArtifacts, resolve, candidate);
      await assertCurrent(api, job, readApprovals, now);
      await requestQaOnce(api, job, job.candidateBranch, job.candidateSha, 'candidate', now());
      return status('testing', 'The exact approved candidate is isolated. Compatibility and security tests are running.', 'candidate-tests');
    }
    const candidate = await validateCandidate(api, job, base, verifyEvidence, verifyArtifacts, resolve);
    const candidateQa = await readQa(api, job.candidateBranch, job.candidateSha, undefined, undefined, qaWorkflow, now());
    if (candidateQa.state === 'failed') {
      const blocked = await status('blocked', 'The approved versions failed compatibility or security tests. Nothing was applied.', 'blocked', 'blocked');
      state.data.job = null;
      await saveStatus(api, state, currentMain);
      return blocked;
    }
    if (candidateQa.state !== 'passed') {
      if (['missing', 'stale'].includes(candidateQa.state)) {
        await assertCurrent(api, job, readApprovals, now);
        await requestQaOnce(api, job, job.candidateBranch, job.candidateSha, 'candidate', now());
      }
      return status('testing', 'Waiting for fresh exact candidate tests.', 'candidate-tests');
    }
    if (!job.stageSha) {
      // No staging mutation unless the provider confirms current private main
      // readiness and the publication lock. A manual stage is never replaced.
      requireCondition(typeof createPull === 'function', 'Candidate tests passed. A separately authorized cloud pull-request connection is required before staging.');
      await verifyMainRules(api);
      const baseline = await verifyDeploy({ api, sha: job.baseSha, branch: 'main', netlifyToken: options.netlifyToken, siteId: options.siteId, liveVisibility: options.liveVisibility });
      const previous = await stageAvailable(api, job, base);
      await assertCurrent(api, job, readApprovals, now);
      const stageCommit = previous && await commit(api, previous);
      if (stageCommit && stageCommit.tree.sha === candidate.commit.tree.sha && stageCommit.message?.split('\n').includes(receipt(job, 'stage')) && stageCommit.parents.at(-1)?.sha === job.candidateSha) job.stageSha = previous;
      else {
        const parents = [...new Set([...(previous ? [previous] : []), job.candidateSha])];
        const sha = await createCommit(api, 'Stage exact owner-approved cloud update\n\n' + receipt(job, 'stage'), candidate.commit.tree.sha, parents);
        await assertCurrent(api, job, readApprovals, now);
        requireCondition(await readRef(api, job.candidateBranch) === job.candidateSha, 'Candidate changed after exact tests.');
        await advanceRef(api, stageBranch, previous, sha);
        job.stageSha = sha;
      }
      job.publishedDeployId = baseline.publishedDeployId;
      await verifyStage(api, job, candidate);
      await assertCurrent(api, job, readApprovals, now);
      await requestQaOnce(api, job, stageBranch, job.stageSha, 'stage', now());
      return status('staging', 'Candidate tests passed. The exact private staging build is undergoing final checks.', 'staging');
    }
    await verifyStage(api, job, candidate);
    const stageQa = await readQa(api, stageBranch, job.stageSha, undefined, undefined, qaWorkflow, now());
    if (stageQa.state === 'failed') return status('blocked', 'Private staging tests failed. Nothing was applied to main.', 'blocked', 'blocked');
    if (stageQa.state !== 'passed') {
      if (['missing', 'stale'].includes(stageQa.state)) {
        await assertCurrent(api, job, readApprovals, now);
        await requestQaOnce(api, job, stageBranch, job.stageSha, 'stage', now());
      }
      return status('staging', 'Waiting for fresh exact private staging tests.', 'staging');
    }
    const verifyPrivateBuilds = async () => {
      const [baseline, staged] = await Promise.all([
        verifyDeploy({ api, sha: job.baseSha, branch: 'main', netlifyToken: options.netlifyToken, siteId: options.siteId, liveVisibility: options.liveVisibility }),
        verifyDeploy({ api, sha: job.stageSha, branch: stageBranch, netlifyToken: options.netlifyToken, siteId: options.siteId, liveVisibility: options.liveVisibility }),
      ]);
      requireCondition(typeof job.publishedDeployId === 'string' && baseline.publishedDeployId === job.publishedDeployId && staged.publishedDeployId === job.publishedDeployId,
        'Publication lock or published deployment changed; owner review is required.');
    };
    await verifyPrivateBuilds();
    if (!job.releaseSha) {
      await assertCurrent(api, job, readApprovals, now);
      const existing = await readRef(api, job.releaseBranch, true);
      if (existing) job.releaseSha = existing;
      else {
        const sha = await createCommit(api, 'Prepare tested exact owner cloud release\n\n' + receipt(job, 'release'), candidate.commit.tree.sha, [job.baseSha]);
        await assertCurrent(api, job, readApprovals, now);
        await advanceRef(api, job.releaseBranch, null, sha);
        job.releaseSha = sha;
      }
      await verifyRelease(api, job, candidate);
    }
    let pr = await exactPr(api, job);
    if (!pr) {
      requireCondition(typeof createPull === 'function', 'Private tests passed. A separately authorized cloud pull-request connection is required.');
      requireCondition(!job.pullAttemptedAt, 'The previous release pull-request creation could not be confirmed. Review it before retrying.');
      await assertCurrent(api, job, readApprovals, now);
      await verifyMainRules(api);
      job.pullAttemptedAt = now();
      await status('ready', 'Private staging passed. Creating the protected release pull request.', 'release-checks');
      await assertCurrent(api, job, readApprovals, now);
      await createPull({ title: 'Apply exact owner-approved cloud updates', body: 'Owner authorization ' + job.grantId + '. The trusted cloud workflow verifies exact versions, test results, private deployment evidence and protected branch checks before applying this release. Website publication remains separate.', head: job.releaseBranch, base: 'main', draft: false });
      pr = await exactPr(api, job);
      requireCondition(pr, 'Release pull request was not confirmed. Review it before retrying.');
      return status('ready', 'Private staging passed. The protected release pull request is undergoing final compatibility checks.', 'release-checks');
    }
    requireCondition(pr.state === 'open' && pr.merged === false && pr.draft === false && pr.base.sha === job.baseSha,
      'The exact release pull request no longer matches current main. Review it separately.');
    const releaseQa = await readQa(api, job.releaseBranch, job.releaseSha, pr, job.baseSha, qaWorkflow, now());
    if (releaseQa.state === 'failed') return status('blocked', 'The protected release pull request failed its compatibility or security checks. Nothing was applied.', 'blocked', 'blocked');
    if (releaseQa.state !== 'passed' || pr.mergeable !== true) return status('ready', 'Waiting for passing protected release pull-request tests and mergeability.', 'release-checks');
    requireCondition(!job.mergeAttemptedAt, 'A prior release merge could not be confirmed. Review the exact pull request before retrying.');
    // Reconfirm all independent gates immediately before the normal merge.
    await verifyMainRules(api);
    await verifyPrivateBuilds();
    await verifyStage(api, job, candidate);
    await verifyRelease(api, job, candidate);
    const latest = await exactPr(api, job);
    requireCondition(latest?.state === 'open' && latest.merged === false && latest.draft === false && latest.mergeable === true && latest.base.sha === job.baseSha,
      'Release pull request changed during verification.');
    const finalChecks = await Promise.all([
      readQa(api, job.candidateBranch, job.candidateSha, undefined, undefined, qaWorkflow, now()),
      readQa(api, stageBranch, job.stageSha, undefined, undefined, qaWorkflow, now()),
      readQa(api, job.releaseBranch, job.releaseSha, latest, job.baseSha, qaWorkflow, now()),
    ]);
    requireCondition(finalChecks.every(result => result.state === 'passed'), 'Fresh exact release tests are no longer passing.');
    job.mergeAttemptedAt = now();
    await status('ready', 'Final checks passed. The protected release is being applied.', 'applying', 'applying');
    // Delivery is best-effort and may take time. Recheck publication evidence
    // and exact owner authorization after it, immediately before the merge.
    await verifyPrivateBuilds();
    await assertCurrent(api, job, readApprovals, now);
    let merged;
    try { merged = await api.request('/pulls/' + latest.number + '/merge', { method: 'PUT', body: { sha: job.releaseSha, merge_method: 'merge' } }); }
    catch {
      const observed = await exactPr(api, job);
      requireCondition(observed?.merged === true && isSha(observed.merge_commit_sha), 'Release merge was rejected or could not be confirmed. Review the pull request.');
      merged = { merged: true, sha: observed.merge_commit_sha };
    }
    requireCondition(merged?.merged === true && isSha(merged.sha), 'Protected release merge did not pass.');
    job.appliedSha = merged.sha;
    // Next reconciliation independently checks exact merge parents, post-main
    // QA, security and private Ready build rather than reporting early success.
    return status('testing', 'The protected release was applied to main. Cloud workflow will verify the exact merged private build.', 'post-release');
  } catch (error) {
    const message = cleanMessage(error);
    // Persist a fail-closed, retryable state without mutating candidate or main.
    // Hard test failures stay blocked; unavailable evidence can be checked by
    // the next scheduled run while the exact owner authorization remains fresh.
    return status('blocked', message, 'blocked', 'blocked');
  }
}

/** An explicit owner-dispatched sample is completely independent of approvals,
 * package resolution, staging and release. Retrying its workflow can never
 * resend a potentially delivered sample. */
export async function runCloudNotificationSample(api, environment, { now = Date.now, sender } = {}) {
  const event = sampleCloudNotificationEvent(environment, now());
  requireCondition(event && environment.VERIFY_SETUP !== 'true' && await readRef(api, 'main') === environment.GITHUB_SHA,
    'The sample requires a separate owner-dispatched current main workflow.');
  const [project, run] = await Promise.all([api.request(''), api.request('/actions/runs/' + event.runId)]);
  const owner = project?.owner;
  requireCondition(project?.full_name === repository && owner?.login === repository.split('/')[0] && owner.type === 'User' && isId(owner.id) &&
    run?.id === event.runId && run.run_attempt === Number(environment.GITHUB_RUN_ATTEMPT) && run.event === 'workflow_dispatch' &&
    run.head_sha === environment.GITHUB_SHA && run.head_branch === 'main' && run.head_repository?.full_name === repository &&
    /^\.github\/workflows\/owner-cloud-updates\.yml(?:@refs\/heads\/main)?$/.test(run.path ?? '') &&
    [run.actor, run.triggering_actor].every(actor => actor?.type === 'User' && actor.login === owner.login && actor.id === owner.id),
    'The explicit DALAYON sample owner could not be verified.');
  if (!sender) return 'not-configured';
  const state = await loadStatus(api);
  requireCondition(state.data.samples === undefined || Array.isArray(state.data.samples) && state.data.samples.length <= 30,
    'Sample delivery history is unavailable.');
  const key = cloudNotificationKey(event);
  const previous = (state.data.samples ?? []).filter(sample => sample?.id === key);
  requireCondition(previous.length <= 1, 'Sample delivery history is inconsistent.');
  if (previous.length) {
    requireCondition(['processing', 'sent', 'rejected', 'unknown'].includes(previous[0].status), 'Sample delivery history is inconsistent.');
    return previous[0].status;
  }
  const samples = (state.data.samples ?? []).filter(sample => !Number.isFinite(Date.parse(sample?.updatedAt)) || now() - Date.parse(sample.updatedAt) < 60 * 24 * 60 * 60_000);
  requireCondition(samples.length < 30, 'Sample delivery history is full.');
  const record = async status => {
    state.data.samples = [{ id: key, runId: event.runId, status, updatedAt: new Date(now()).toISOString() }, ...samples];
    await saveStatus(api, state, environment.GITHUB_SHA);
  };
  await record('processing');
  let outcome;
  try { outcome = await sender(event); } catch { outcome = 'unknown'; }
  const result = ['sent', 'rejected', 'unknown'].includes(outcome) ? outcome : 'unknown';
  await record(result);
  return result;
}

async function main() {
  const env = process.env;
  requireCondition(env.GITHUB_REPOSITORY === repository && env.GITHUB_REF === 'refs/heads/main' &&
    ['schedule', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME) && isSha(env.GITHUB_SHA) && env.GH_TOKEN, 'Cloud runner must execute trusted DALAYON main.');
  const api = policy.createRepositoryApi(env.GH_TOKEN);
  const grantApi = createOwnerCloudApprovalApi(env.GH_TOKEN);
  api.downloadArtifact = grantApi.downloadArtifact;
  const notificationSender = createCloudUpdateNotificationSender(env);
  if (env.SEND_NOTIFICATION_SAMPLE === 'true') {
    const result = await runCloudNotificationSample(api, env, { sender: notificationSender });
    console.log(`Explicit owner sample email status: ${result}.`);
    if (result !== 'sent') process.exitCode = 1;
    return;
  }
  const prApi = env.DALAYON_CLOUD_UPDATE_PR_TOKEN ? policy.createRepositoryApi(env.DALAYON_CLOUD_UPDATE_PR_TOKEN) : undefined;
  if (env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.VERIFY_SETUP === 'true') {
    requireCondition(prApi, 'The DALAYON cloud pull-request credential is missing.');
    const response = await fetch('https://api.github.com/user', {
      headers: { Authorization: `Bearer ${env.DALAYON_CLOUD_UPDATE_PR_TOKEN}`, Accept: 'application/vnd.github+json' },
      redirect: 'error', signal: AbortSignal.timeout(15000),
    });
    requireCondition(response.ok && (await response.json()).login === repository.split('/')[0],
      'The cloud pull-request credential must belong to the DALAYON repository owner.');
    await prApi.request('/pulls?state=open&per_page=1');
    await verifyMainRules(api);
    const deploymentOptions = { api, netlifyToken: env.DALAYON_CLOUD_UPDATE_NETLIFY_TOKEN,
      siteId: env.DALAYON_CLOUD_UPDATE_NETLIFY_SITE_ID, liveVisibility: env.DALAYON_CLOUD_UPDATE_LIVE_VISIBILITY || 'private' };
    const stageSha = await readRef(api, stageBranch);
    const [deploy, stage] = await Promise.all([
      verifyCloudDeployment({ ...deploymentOptions, sha: env.GITHUB_SHA, branch: 'main' }),
      verifyCloudDeployment({ ...deploymentOptions, sha: stageSha, branch: stageBranch }),
    ]);
    requireCondition(deploy.publishedDeployId === stage.publishedDeployId, 'Published deployment changed during setup verification.');
    console.log(`Read-only cloud verification passed for private main ${deploy.deployId} and staging ${stage.deployId}. Published deploy ${deploy.publishedDeployId} remains locked.`);
    console.log(`Cloud email configuration: ${await verifyCloudUpdateNotificationConfiguration(env)}.`);
    return;
  }
  const result = await runCloudUpdates(api, { workflowSha: env.GITHUB_SHA, runId: Number(env.GITHUB_RUN_ID),
    netlifyToken: env.DALAYON_CLOUD_UPDATE_NETLIFY_TOKEN, siteId: env.DALAYON_CLOUD_UPDATE_NETLIFY_SITE_ID,
    liveVisibility: env.DALAYON_CLOUD_UPDATE_LIVE_VISIBILITY || 'private' },
  { createPull: prApi ? body => prApi.request('/pulls', { method: 'POST', body }) : undefined, notificationSender });
  console.log(`Cloud update status: ${result.status}. ${result.message}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(error => {
  console.error(cleanMessage(error));
  process.exitCode = 1;
});
