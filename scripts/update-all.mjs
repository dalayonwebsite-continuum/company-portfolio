import { isDeepStrictEqual } from 'node:util';
import { appendFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readOfficialRegistryRelease, retryEvidenceRead, verifyRoutineRegistryArtifacts } from './registry-release-evidence.mjs';
import { discoverPreparedUpdates, maintenanceSelection, resolvePreparedUpdates, verifyMaintenanceScope, verifyPreparedEvidence, verifyPreparedReport } from './dependency-maintenance.mjs';
import { authorizedManagedDispatch, loadAutomationState, managedAutomationRunTitle } from './github-automation-control.mjs';

const repository = 'dalayonwebsite-continuum/company-portfolio';
export const batchBranch = 'cms-update-all';
const stageBranch = 'cms-updates';
const prepareWorkflow = 'update-all.yml';
const qaWorkflow = 'system-updates.yml';
const automaticWorkflow = 'auto-review-technology.yml';
const automaticWorkflowName = 'Technology stack automatic review';
const manifestPath = 'package.json';
const lockPath = 'package-lock.json';
const allowedPaths = new Set([manifestPath, lockPath]);
const dependencyFields = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
const packagePath = /^(?:node_modules\/(?:@[A-Za-z0-9][A-Za-z0-9._-]*\/)?[A-Za-z0-9][A-Za-z0-9._-]*)(?:\/node_modules\/(?:@[A-Za-z0-9][A-Za-z0-9._-]*\/)?[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
const shaPattern = /^[a-f0-9]{40}$/;
const stableVersion = /^\d{1,9}\.\d{1,9}\.\d{1,9}$/;
const reportMarker = 'Update-All: ';
const absent = Symbol('absent');

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isSha = value => typeof value === 'string' && shaPattern.test(value);
const validId = value => Number.isSafeInteger(value) && value > 0;
const valueAt = (value, key) => Object.hasOwn(value, key) ? value[key] : absent;

export function readBatchInputs(env, approval = false) {
  requireCondition(env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REF === 'refs/heads/main' &&
    env.GITHUB_REPOSITORY === repository && isSha(env.GITHUB_SHA), 'Dispatch Update All from DALAYON main only.');
  const actors = [...new Set([env.GITHUB_ACTOR, env.GITHUB_TRIGGERING_ACTOR])];
  const runId = Number(env.GITHUB_RUN_ID);
  const runAttempt = Number(env.GITHUB_RUN_ATTEMPT);
  requireCondition(validId(runId) && validId(runAttempt), 'Invalid GitHub workflow identity.');
  const automatic = [env.AUTOMATIC_REVIEW_RUN, env.AUTOMATIC_REVIEW_ATTEMPT, env.AUTOMATIC_MAIN_SHA, env.AUTOMATIC_PLAN_KEY].some(Boolean);
  let source;
  if (automatic) {
    source = { runId: Number(env.AUTOMATIC_REVIEW_RUN), runAttempt: Number(env.AUTOMATIC_REVIEW_ATTEMPT), planKey: env.AUTOMATIC_PLAN_KEY };
    requireCondition(!approval && actors.length === 1 && actors[0] === 'github-actions[bot]' && validId(source.runId) &&
      validId(source.runAttempt) && env.AUTOMATIC_MAIN_SHA === env.GITHUB_SHA && /^[a-f0-9]{64}$/.test(source.planKey ?? ''),
      'Automated preparation requires the exact trusted technology review dispatch.');
  } else requireCondition(actors.every(actor => typeof actor === 'string' && /^[\w.-]+$/.test(actor)),
    'Only a repository administrator may run Update All.');
  if (approval) requireCondition(env.APPROVE_COMBINED_UPDATE === 'true' && isSha(env.EXPECTED_HEAD_SHA),
    'Confirm approval and enter the exact full tested combined candidate SHA.');
  const maintenance = maintenanceSelection(env.MAINTENANCE_MODE, env.MAINTENANCE_PACKAGE);
  requireCondition(!approval || !maintenance, 'Approval must use the recorded candidate maintenance selection.');
  requireCondition(!source || !maintenance || maintenance.mode === 'all', 'Automatic maintenance must use the complete discovered update plan.');
  return { actors, workflowSha: env.GITHUB_SHA, runId, runAttempt,
    ...(source ? { automatic: source } : {}), ...(approval ? { candidateSha: env.EXPECTED_HEAD_SHA } : {}), ...(maintenance ? { maintenance } : {}) };
}

// Merge only changes measured against the immutable main baseline. A package
// entry is atomic, so different proposals cannot silently replace each other
// or combine pieces of incompatible resolved packages.
function mergeValue(base, current, proposed, path, recursive) {
  if (isDeepStrictEqual(base, proposed)) return current;
  if (isDeepStrictEqual(base, current) || isDeepStrictEqual(current, proposed)) return proposed;
  requireCondition(recursive(path) && [base, current, proposed].every(isObject),
    'Conflicting changes to ' + path.join('/') + '. Review separately.');
  return mergeObject(base, current, proposed, path, recursive);
}

function mergeObject(base, current, proposed, path, recursive) {
  return Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(current), ...Object.keys(proposed)])].flatMap(key => {
    const value = mergeValue(valueAt(base, key), valueAt(current, key), valueAt(proposed, key), [...path, key], recursive);
    return value === absent ? [] : [[key, value]];
  }));
}

export function combineDependencyChanges(base, current, proposed) {
  return {
    manifest: mergeObject(base.manifest, current.manifest, proposed.manifest, ['manifest'], () => true),
    lock: mergeObject(base.lock, current.lock, proposed.lock, ['lock'], path =>
      path.length === 2 && path[1] === 'packages' || path[2] === ''),
  };
}

function registryTarball(value) {
  if (typeof value !== 'string' || !value.startsWith('https://registry.npmjs.org/')) return false;
  try {
    const url = new URL(value);
    return url.origin === 'https://registry.npmjs.org' && !url.username && !url.password && !url.search && !url.hash && url.pathname.endsWith('.tgz');
  } catch { return false; }
}

export function verifyBatchLock(manifest, lock) {
  requireCondition(isObject(manifest) && isObject(lock) && lock.lockfileVersion === 3 && isObject(lock.packages) && isObject(lock.packages['']) &&
    manifest.name === lock.name && manifest.name === lock.packages[''].name && manifest.version === lock.version &&
    manifest.version === lock.packages[''].version && dependencyFields.every(field =>
      isDeepStrictEqual(lock.packages[''][field] ?? {}, manifest[field] ?? {})), 'The npm lockfile does not match the dependency manifest.');
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path) continue;
    requireCondition(packagePath.test(path) && isObject(entry) && !entry.link && typeof entry.version === 'string' &&
      registryTarball(entry.resolved) && typeof entry.integrity === 'string' && /^sha512-[A-Za-z0-9+/]{86}==$/.test(entry.integrity),
    'The lockfile must resolve regular npm registry packages with SHA-512 integrity only.');
  }
}

export function majorChange(base, proposed) {
  for (const field of dependencyFields) {
    const before = base.manifest[field] ?? {};
    const after = proposed.manifest[field] ?? {};
    for (const name of Object.keys(after)) {
      const oldVersion = base.lock.packages?.['node_modules/' + name]?.version;
      const newVersion = proposed.lock.packages?.['node_modules/' + name]?.version;
      if (!Object.hasOwn(before, name) || oldVersion === undefined || newVersion === undefined) {
        if (name === 'tinacms' || name === '@tinacms/tinacms') return 'TinaCMS core changes require the separate reviewed migration workflow.';
        throw new Error('Could not confirm the direct dependency version for ' + name + '.');
      }
      if (oldVersion === newVersion) continue;
      requireCondition(stableVersion.test(oldVersion) && stableVersion.test(newVersion), 'A non-stable direct release requires individual review: ' + name + '.');
      if (oldVersion.split('.')[0] !== newVersion.split('.')[0]) return 'Major version change for ' + name + ' (' + oldVersion + ' to ' + newVersion + ') requires individual review.';
    }
  }
  return undefined;
}

function verifyRoutine(policy, base, proposed) {
  policy.verifyManifest(base.manifest, proposed.manifest);
  verifyBatchLock(proposed.manifest, proposed.lock);
  policy.verifyRoutineCoreUpdate(base.lock, proposed.lock, base.manifest, proposed.manifest);
  requireCondition(!majorChange(base, proposed), 'Major updates require individual review.');
  for (const field of dependencyFields) for (const name of Object.keys(proposed.manifest[field] ?? {})) {
    const oldVersion = base.lock.packages['node_modules/' + name]?.version;
    const newVersion = proposed.lock.packages['node_modules/' + name]?.version;
    if (oldVersion === newVersion) continue;
    const previous = oldVersion.split('.').map(Number);
    const updated = newVersion.split('.').map(Number);
    requireCondition(updated[1] > previous[1] || updated[1] === previous[1] && updated[2] > previous[2],
      'A direct dependency downgrade requires individual review: ' + name + '.');
  }
}

function repositoryApi(token) {
  requireCondition(typeof token === 'string' && token.length > 0, 'Missing GitHub workflow token.');
  const registryEvidence = new Map();
  return {
    async readRegistryRelease(name, version) {
      const identity = `${name}@${version}`;
      if (!registryEvidence.has(identity)) registryEvidence.set(identity, readOfficialRegistryRelease(name, version).catch(error => {
        registryEvidence.delete(identity);
        throw error;
      }));
      return registryEvidence.get(identity);
    },
    async request(path, { method = 'GET', body, allowMissing = false, raw = false } = {}) {
      const response = await retryEvidenceRead(fetch, 'https://api.github.com/repos/' + repository + path, {
        method, headers: { Authorization: 'Bearer ' + token, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}), redirect: 'error', timeoutMs: 30000,
      });
      if (allowMissing && response.status === 404) return null;
      requireCondition(response.ok, 'GitHub request failed: ' + method + ' ' + path + ' (HTTP ' + response.status + ').');
      if (response.status === 204) return null;
      return raw ? response.text() : response.json();
    },
  };
}

async function readRef(api, branch, allowMissing = false) {
  const ref = await api.request('/git/ref/heads/' + branch, { allowMissing });
  if (ref === null && allowMissing) return null;
  requireCondition(ref?.ref === 'refs/heads/' + branch && ref.object?.type === 'commit' && isSha(ref.object.sha), 'Could not verify ' + branch + ' ref.');
  return ref.object.sha;
}

async function readCommit(api, sha) {
  const commit = await api.request('/git/commits/' + sha);
  requireCondition(commit?.sha === sha && isSha(commit.tree?.sha) && Array.isArray(commit.parents), 'Invalid candidate git commit.');
  return commit;
}

async function readTree(api, sha) {
  const tree = await api.request('/git/trees/' + sha);
  requireCondition(tree?.sha === sha && !tree.truncated && Array.isArray(tree.tree), 'Could not verify the complete candidate tree.');
  requireCondition(new Set(tree.tree.map(entry => entry.path.toLowerCase())).size === tree.tree.length, 'Candidate tree contains path collisions.');
  return tree.tree;
}

async function readSnapshot(api, sha) {
  const commit = await readCommit(api, sha);
  const tree = await readTree(api, commit.tree.sha);
  const read = async path => {
    const entry = tree.find(item => item.path === path);
    requireCondition(entry?.type === 'blob' && entry.mode === '100644' && isSha(entry.sha), 'Dependency files must remain regular non-executable files.');
    const raw = await api.request('/contents/' + path + '?ref=' + sha, { raw: true });
    requireCondition(typeof raw === 'string' && Buffer.byteLength(raw, 'utf8') <= 16 * 1024 * 1024, 'Unable to read candidate dependency file.');
    return JSON.parse(raw);
  };
  return { manifest: await read(manifestPath), lock: await read(lockPath), tree, treeSha: commit.tree.sha, commit };
}

async function verifyAdmins(api, inputs) {
  for (const actor of inputs.actors) {
    const access = await api.request('/collaborators/' + encodeURIComponent(actor) + '/permission');
    requireCondition(access?.permission === 'admin', 'Only a DALAYON repository administrator may prepare or approve Update All.');
  }
  requireCondition(await readRef(api, 'main') === inputs.workflowSha, 'Main advanced after dispatch. Refresh and retry on current main.');
}

async function verifyAutomaticPreparation(api, inputs) {
  const workflowId = await readWorkflow(api, automaticWorkflow, automaticWorkflowName);
  const source = inputs.automatic;
  const run = await api.request('/actions/runs/' + source.runId + '/attempts/' + source.runAttempt);
  requireCondition(run?.id === source.runId && run.run_attempt === source.runAttempt && run.workflow_id === workflowId &&
    (run.name === automaticWorkflowName || managedAutomationRunTitle(run)) && ['schedule', 'workflow_dispatch', 'push', 'workflow_run'].includes(run.event) &&
    run.head_branch === 'main' && run.head_sha === inputs.workflowSha && run.head_repository?.full_name === repository &&
    (run.status === 'in_progress' || run.status === 'completed' && run.conclusion === 'success'),
    'The exact current technology review run could not be verified.');
  requireCondition(await readRef(api, 'main') === inputs.workflowSha, 'Main changed after the automatic review.');
}

function isUpdateRequest(pr) {
  return pr?.user?.login === 'dependabot[bot]' || pr?.head?.ref?.startsWith('cms-migration/v4') ||
    pr?.head?.ref?.startsWith('cms-migration/typescript-7-') || pr?.head?.ref?.startsWith('cms-migration/technology-') ||
    pr?.head?.ref?.startsWith('cms-migration/runtime-') || pr?.head?.ref?.startsWith('cms-migration/actions-');
}

async function readOpenRequests(api) {
  const result = [];
  for (let page = 1; page <= 10; page++) {
    const list = await api.request('/pulls?state=open&base=main&per_page=100&page=' + page);
    requireCondition(Array.isArray(list), 'Could not verify the open update requests.');
    result.push(...list.filter(isUpdateRequest));
    if (list.length < 100) {
      requireCondition(result.every(pr => validId(pr.number) && isSha(pr.head?.sha) && typeof pr.title === 'string') &&
        new Set(result.map(pr => pr.number)).size === result.length, 'Invalid open update request snapshot.');
      return result.sort((a, b) => a.number - b.number);
    }
  }
  throw new Error('Too many open requests to enumerate safely.');
}

function snapshotIdentity(requests) {
  return requests.map(pr => ({ number: pr.number, sha: pr.head.sha, title: pr.title, draft: pr.draft, branch: pr.head.ref,
    baseSha: pr.base?.sha, changedFiles: pr.changed_files, login: pr.user?.login }));
}

function reportEntry(pr) {
  return { number: pr.number, sha: pr.head.sha, title: pr.title.slice(0, 240).replace(/[\r\n]/g, ' ') };
}

function priorExclusion(pr) {
  if (pr.head.ref.startsWith('cms-migration/v4')) return 'TinaCMS major migration uses its separately reviewed workflow.';
  if (pr.head.ref.startsWith('cms-migration/typescript-7-')) return 'TypeScript major migration uses its separately reviewed workflow.';
  if (pr.head.ref.startsWith('cms-migration/technology-')) return 'Technology major migration uses its separately reviewed staging workflow.';
  if (pr.head.ref.startsWith('cms-migration/runtime-') || pr.head.ref.startsWith('cms-migration/actions-')) return 'Runtime or automation changes require their separate trusted review.';
  if (pr.head.ref.startsWith('dependabot/github_actions/')) return 'GitHub Actions workflow changes require individual review.';
  return undefined;
}

function verifyNpmPrIdentity(pr) {
  requireCondition(pr.user?.type === 'Bot' && pr.user.login === 'dependabot[bot]' && pr.head.ref.startsWith('dependabot/npm_and_yarn/') &&
    pr.head.repo?.full_name === repository && pr.base?.repo?.full_name === repository && pr.base.ref === 'main' &&
    pr.state === 'open' && !pr.merged && pr.draft === false, 'Only ready, same-repository Dependabot npm requests are eligible.');
}

function verifyFiles(comparison, pr) {
  const files = comparison?.files;
  requireCondition(Array.isArray(files) && files.length >= 1 && files.length <= 2 && files.length === pr.changed_files &&
    new Set(files.map(file => file.filename)).size === files.length && files.every(file => allowedPaths.has(file.filename) &&
      file.status === 'modified' && !file.previous_filename) && files.some(file => file.filename === lockPath),
    'Request changes protected files, the schema lock, or an unsupported file scope. Review individually.');
}

function verifyTreeScope(before, proposed) {
  const otherEntries = tree => tree.filter(file => !allowedPaths.has(file.path));
  requireCondition(isDeepStrictEqual(otherEntries(before.tree), otherEntries(proposed.tree)),
    'The candidate modifies files outside the approved dependency inputs.');
}

async function readWorkflow(api, filename, name) {
  const workflow = await api.request('/actions/workflows/' + filename);
  requireCondition(workflow?.name === name && workflow.path === '.github/workflows/' + filename && validId(workflow.id), 'The expected trusted workflow is unavailable.');
  return workflow.id;
}

async function readPrQa(api, policy, pr, mainSha, workflowId, ancestorSha = mainSha) {
  const results = await api.request('/actions/workflows/' + qaWorkflow + '/runs?event=pull_request&head_sha=' + pr.head.sha + '&per_page=100');
  requireCondition(results?.total_count <= 100, 'Too many candidate QA runs to verify safely.');
  let run;
  try { run = policy.selectLatestQaRun(results.workflow_runs, pr, workflowId, mainSha); }
  catch (error) {
    if (ancestorSha === mainSha) throw error;
    // A stale PR may have passed on its original ancestor. The newest run
    // still has to pass; a failed or mismatched newer run is never bypassed.
    run = policy.selectLatestQaRun(results.workflow_runs, pr, workflowId, ancestorSha);
  }
  const result = await api.request('/actions/runs/' + run.id + '/attempts/' + run.run_attempt + '/jobs?per_page=100');
  policy.verifyQaJobs(result.jobs);
  return { qaRunId: run.id, qaAttempt: run.run_attempt };
}

// Enumerate every relevant request. Unavailable, stale, conflicting and
// failed compatible proposals block combined approval. Separate major and
// protected-workflow proposals remain visible as explicit exclusions.
export async function discoverBatch(api, policy, mainSha, maintenance) {
  const base = await readSnapshot(api, mainSha);
  verifyBatchLock(base.manifest, base.lock);
  const requests = await readOpenRequests(api);
  const included = [];
  const blocked = [];
  const excluded = [];
  const qaId = await readWorkflow(api, qaWorkflow, 'System Updates QA');
  const releases = new Map();
  const readRelease = (name, version) => {
    const identity = `${name}@${version}`;
    if (!releases.has(identity)) releases.set(identity, (api.readRegistryRelease ?? readOfficialRegistryRelease)(name, version));
    return releases.get(identity);
  };
  let combined = { manifest: base.manifest, lock: base.lock };
  for (const pr of requests) {
    const info = reportEntry(pr);
    try {
      const exclusion = priorExclusion(pr);
      if (exclusion) { excluded.push({ ...info, reason: exclusion }); continue; }
      if (maintenance && maintenance.mode !== 'all') { excluded.push({ ...info, reason: 'Separate update request; review the selected individual maintenance package first.' }); continue; }
      verifyNpmPrIdentity(pr);
      // Pull-request list payloads do not reliably include changed_files.
      const fullPr = await api.request('/pulls/' + pr.number);
      requireCondition(fullPr.head?.sha === pr.head.sha && fullPr.base?.sha === pr.base.sha && fullPr.title === pr.title,
        'Request changed while preparing the batch. Refresh and retry.');
      verifyNpmPrIdentity(fullPr);
      const comparison = await api.request('/compare/' + mainSha + '...' + pr.head.sha + '?per_page=100');
      verifyFiles(comparison, fullPr);
      requireCondition(isSha(comparison.merge_base_commit?.sha), 'Could not verify the request baseline.');
      const ancestor = comparison.merge_base_commit.sha === mainSha ? base : await readSnapshot(api, comparison.merge_base_commit.sha);
      const proposed = await readSnapshot(api, pr.head.sha);
      verifyTreeScope(ancestor, proposed);
      verifyBatchLock(proposed.manifest, proposed.lock);
      const major = majorChange(ancestor, proposed);
      if (major) { excluded.push({ ...info, reason: major }); continue; }
      const ancestorSha = comparison.merge_base_commit.sha;
      if (ancestorSha === mainSha) {
        policy.verifyPullRequest(fullPr, { number: pr.number, headSha: pr.head.sha }, mainSha);
        policy.verifyComparison(comparison, fullPr, mainSha, false);
      } else {
        requireCondition([ancestorSha, mainSha].includes(fullPr.base.sha), 'The stale pull request metadata does not match its verified merge base.');
        policy.verifyPullRequest(fullPr, { number: pr.number, headSha: pr.head.sha }, fullPr.base.sha);
        requireCondition(comparison.status === 'diverged' && comparison.base_commit?.sha === mainSha &&
          Number.isInteger(comparison.ahead_by) && comparison.ahead_by > 0 && Number.isInteger(comparison.behind_by) &&
          comparison.behind_by > 0 && isDeepStrictEqual(ancestor.manifest, base.manifest) && isDeepStrictEqual(ancestor.lock, base.lock),
          'Stale request has a changed dependency baseline. Refresh the pull request before combined review.');
        // Only approved dependency file deltas are reapplied to current main.
        // The combined candidate keeps current main code and receives fresh QA.
      }
      verifyRoutine(policy, ancestor, proposed);
      await verifyRoutineRegistryArtifacts(ancestor.lock, proposed.lock, readRelease);
      const qa = await readPrQa(api, policy, fullPr, mainSha, qaId, ancestorSha);
      const next = combineDependencyChanges(base, combined, proposed);
      verifyRoutine(policy, base, next);
      await verifyRoutineRegistryArtifacts(base.lock, next.lock, readRelease);
      combined = next;
      included.push({ ...info, ...qa, ancestorSha, reapplied: ancestorSha !== mainSha });
    } catch (error) {
      blocked.push({ ...info, reason: String(error?.message ?? 'Unable to validate update.').slice(0, 350).replace(/[\r\n]/g, ' ') });
    }
  }
  return { base, combined, included, blocked, excluded, snapshot: snapshotIdentity(requests) };
}

const hasBatchUpdates = plan => plan.included.length > 0 || (plan.prepared?.length ?? 0) > 0;

async function addMaintenancePlan(api, plan, maintenance, recorded) {
  if (!maintenance) return plan;
  let prepared;
  if (recorded !== undefined) {
    prepared = recorded;
    await verifyPreparedEvidence(plan.combined, prepared, api.maintenanceDependencies);
  } else prepared = await discoverPreparedUpdates(plan.combined, maintenance, api.maintenanceDependencies);
  return { ...plan, maintenanceMode: maintenance.mode, ...(maintenance.name ? { maintenancePackage: maintenance.name } : {}), prepared };
}

async function discoverPlan(api, policy, mainSha, maintenance, recorded) {
  return addMaintenancePlan(api, await discoverBatch(api, policy, mainSha, maintenance), maintenance, recorded);
}

async function resolvePlan(api, policy, plan) {
  if (!plan.prepared?.length) return plan;
  const combined = await (api.resolvePreparedUpdates ?? resolvePreparedUpdates)(plan.combined, plan.prepared, api.maintenanceDependencies);
  verifyMaintenanceScope(plan.combined, combined, plan.prepared);
  verifyRoutine(policy, plan.base, combined);
  await verifyRoutineRegistryArtifacts(plan.base.lock, combined.lock, api.readRegistryRelease ?? readOfficialRegistryRelease);
  return { ...plan, combined };
}

function reportFor(plan, inputs) {
  return { version: 1, runId: inputs.runId, runAttempt: inputs.runAttempt, mainSha: inputs.workflowSha,
    included: plan.included, blocked: plan.blocked, excluded: plan.excluded,
    ...(plan.maintenanceMode ? { maintenanceMode: plan.maintenanceMode, ...(plan.maintenancePackage ? { maintenancePackage: plan.maintenancePackage } : {}), prepared: plan.prepared } : {}) };
}

export function batchPlanFingerprint(plan) {
  return createHash('sha256').update(JSON.stringify({ snapshot: plan.snapshot, included: plan.included, blocked: plan.blocked, excluded: plan.excluded,
    ...(plan.maintenanceMode ? { maintenanceMode: plan.maintenanceMode, maintenancePackage: plan.maintenancePackage, prepared: plan.prepared } : {}) })).digest('hex');
}

export function readBatchReport(commit) {
  const lines = typeof commit?.message === 'string' ? commit.message.split('\n') : [];
  const reports = lines.filter(line => line.startsWith(reportMarker));
  requireCondition(lines[0] === 'Prepare Update All candidate' && reports.length === 1 && reports[0].length <= 500 * 1024,
    'The branch head is missing its trusted preparation report.');
  const report = JSON.parse(reports[0].slice(reportMarker.length));
  requireCondition(report?.version === 1 && validId(report.runId) && validId(report.runAttempt) && isSha(report.mainSha) &&
    ['included', 'blocked', 'excluded'].every(field => Array.isArray(report[field])) && commit.parents.some(parent => parent.sha === report.mainSha),
    'Invalid combined preparation report.');
  verifyPreparedReport(report);
  return report;
}

async function createDependencyTree(api, plan) {
  const changes = await Promise.all([...allowedPaths].map(async path => {
    const key = path === manifestPath ? 'manifest' : 'lock';
    if (isDeepStrictEqual(plan.base[key], plan.combined[key])) return null;
    const content = JSON.stringify(plan.combined[key], null, 2) + '\n';
    const blob = await api.request('/git/blobs', { method: 'POST', body: { content: Buffer.from(content).toString('base64'), encoding: 'base64' } });
    requireCondition(isSha(blob?.sha), 'Could not create a combined dependency blob.');
    return { path, mode: '100644', type: 'blob', sha: blob.sha };
  }));
  const tree = changes.filter(Boolean);
  if (!tree.length) return plan.base.treeSha;
  const result = await api.request('/git/trees', { method: 'POST', body: { base_tree: plan.base.treeSha, tree } });
  requireCondition(isSha(result?.sha) && !result.truncated, 'Could not create the combined dependency tree.');
  return result.sha;
}

async function assertCurrent(api, mainSha, plan) {
  requireCondition(await readRef(api, 'main') === mainSha &&
    isDeepStrictEqual(snapshotIdentity(await readOpenRequests(api)), plan.snapshot),
    'Main or an update request changed during preparation. Refresh and review a new batch.');
}

async function createCommit(api, message, tree, parents) {
  const commit = await api.request('/git/commits', { method: 'POST', body: { message, tree, parents } });
  requireCondition(isSha(commit?.sha) && commit.tree?.sha === tree && isDeepStrictEqual(commit.parents?.map(parent => parent.sha), parents),
    'Created commit does not match the verified tree and parent history.');
  return commit.sha;
}

async function advanceRef(api, branch, previous, sha) {
  requireCondition(await readRef(api, branch, true) === previous, 'The destination branch changed during preparation. Refresh and retry.');
  if (!previous) await api.request('/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + branch, sha } });
  else if (previous !== sha) await api.request('/git/refs/heads/' + branch, { method: 'PATCH', body: { sha, force: false } });
  requireCondition(await readRef(api, branch) === sha, 'Destination branch did not move to the verified commit.');
}

async function dispatchQa(api, branch, sha) {
  await api.request('/actions/workflows/' + qaWorkflow + '/dispatches', { method: 'POST', body: { ref: branch, inputs: { expected_head_sha: sha } } });
}

export async function prepareBatch(api, policy, inputs) {
  if (inputs.automatic) await verifyAutomaticPreparation(api, inputs);
  else await verifyAdmins(api, inputs);
  let plan = await discoverPlan(api, policy, inputs.workflowSha, inputs.maintenance);
  if (inputs.automatic) requireCondition(inputs.automatic.planKey === batchPlanFingerprint(plan),
    'The exact update plan changed after automatic dispatch. Wait for fresh automatic review.');
  const old = await readRef(api, batchBranch, true);
  if (inputs.automatic && inputs.maintenance && old) {
    const previous = await readCommit(api, old);
    const report = readBatchReport(previous);
    if (report.mainSha === inputs.workflowSha && hasBatchUpdates(report)) {
      const preparation = await api.request('/actions/runs/' + report.runId + '/attempts/' + report.runAttempt);
      requireCondition((preparation.display_title || preparation.name) !== 'Prepare DALAYON Update All manual',
        'A current manually prepared candidate awaits explicit owner review. Scheduled preparation will not replace it.');
    }
  }
  plan = await resolvePlan(api, policy, plan);
  const report = reportFor(plan, inputs);
  const tree = await createDependencyTree(api, plan);
  const parents = [...new Set([...(old ? [old] : []), inputs.workflowSha])];
  const message = 'Prepare Update All candidate\n\n' + reportMarker + JSON.stringify(report);
  const sha = await createCommit(api, message, tree, parents);
  const candidate = await readSnapshot(api, sha);
  verifyTreeScope(plan.base, candidate);
  requireCondition(isDeepStrictEqual(candidate.manifest, plan.combined.manifest) && isDeepStrictEqual(candidate.lock, plan.combined.lock),
    'Generated candidate does not match the reviewed dependency plan.');
  await assertCurrent(api, inputs.workflowSha, plan);
  await advanceRef(api, batchBranch, old, sha);
  if (hasBatchUpdates(report)) await dispatchQa(api, batchBranch, sha);
  return { report, sha, qaRequested: hasBatchUpdates(report) };
}

function latestRun(runs, match) {
  requireCondition(runs?.total_count <= 100 && Array.isArray(runs.workflow_runs), 'Could not verify the latest matching workflow runs.');
  return runs.workflow_runs.filter(match).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id)[0];
}

async function latestPrepareRun(api) {
  const workflowId = await readWorkflow(api, prepareWorkflow, 'Update All - Prepare');
  const results = await api.request('/actions/workflows/' + prepareWorkflow + '/runs?event=workflow_dispatch&branch=main&per_page=100');
  // Recent runs are sorted by GitHub. The latest one must match the report,
  // including rerun attempt, so an old success cannot override a new failure.
  return latestRun({ ...results, total_count: Math.min(results.total_count, 100) }, run => run.workflow_id === workflowId &&
    run.event === 'workflow_dispatch' && run.head_branch === 'main' && run.head_repository?.full_name === repository);
}

async function verifyPrepareRun(api, report) {
  const latest = await latestPrepareRun(api);
  requireCondition(latest?.id === report.runId && latest.run_attempt === report.runAttempt && latest.head_sha === report.mainSha &&
    latest.status === 'completed' && latest.conclusion === 'success', 'Latest Update All preparation has not successfully completed for this report.');
  return latest;
}

export function verifyExactBatchQa(runs, candidateSha, workflowId) {
  const latest = latestRun(runs, run => run.workflow_id === workflowId && run.event === 'workflow_dispatch' &&
    run.head_sha === candidateSha && run.head_branch === batchBranch && run.head_repository?.full_name === repository);
  requireCondition(latest?.name === 'System Updates QA' && latest.status === 'completed' && latest.conclusion === 'success' &&
    validId(latest.id) && validId(latest.run_attempt), 'The latest exact combined compatibility and security QA must pass before approval.');
  return latest;
}

async function readCombinedQa(api, policy, candidateSha) {
  const id = await readWorkflow(api, qaWorkflow, 'System Updates QA');
  const runs = await api.request('/actions/workflows/' + qaWorkflow + '/runs?event=workflow_dispatch&branch=' + batchBranch + '&head_sha=' + candidateSha + '&per_page=100');
  const run = verifyExactBatchQa(runs, candidateSha, id);
  policy.assertFreshQaRun(run);
  const jobs = await api.request('/actions/runs/' + run.id + '/attempts/' + run.run_attempt + '/jobs?per_page=100');
  policy.verifyQaJobs(jobs.jobs);
  return run;
}

async function latestCombinedQa(api, candidateSha) {
  const id = await readWorkflow(api, qaWorkflow, 'System Updates QA');
  const runs = await api.request('/actions/workflows/' + qaWorkflow + '/runs?event=workflow_dispatch&branch=' + batchBranch + '&head_sha=' + candidateSha + '&per_page=100');
  return latestRun(runs, run => run.workflow_id === id && run.event === 'workflow_dispatch' && run.head_sha === candidateSha &&
    run.head_branch === batchBranch && run.head_repository?.full_name === repository && run.name === 'System Updates QA');
}

// Compare the current complete dependency plan with the latest preparation.
// Scheduled scans preserve an unchanged candidate, even while its tests run.
export async function inspectAutomaticBatch(api, policy, mainSha, includeMaintenance = false) {
  requireCondition(await readRef(api, 'main') === mainSha, 'Main changed during the scheduled review.');
  let plan = await discoverBatch(api, policy, mainSha);
  if (!includeMaintenance && !hasBatchUpdates(plan)) return { state: 'waiting', plan };
  const latest = await latestPrepareRun(api);
  if (latest?.head_sha === mainSha && latest.status !== 'completed') return { state: 'preparing', plan };
  const sha = await readRef(api, batchBranch, true);
  if (includeMaintenance && sha && latest?.head_sha === mainSha && latest.conclusion === 'success') {
    const candidate = await readSnapshot(api, sha);
    const manual = (latest.display_title || latest.name) === 'Prepare DALAYON Update All manual';
    let report;
    try {
      report = readBatchReport(candidate.commit);
      if (report.mainSha === mainSha && hasBatchUpdates(report) && (manual || report.maintenanceMode)) {
        const selection = verifyPreparedReport(report);
        const baseline = selection && selection.mode !== 'all' ? await discoverBatch(api, policy, mainSha, selection) : plan;
        const recorded = selection ? { ...baseline, maintenanceMode: selection.mode, ...(selection.name ? { maintenancePackage: selection.name } : {}), prepared: report.prepared } : baseline;
        const expected = reportFor(recorded, { workflowSha: mainSha, runId: report.runId, runAttempt: report.runAttempt });
        requireCondition(latest.id === report.runId && latest.run_attempt === report.runAttempt && isDeepStrictEqual(report, expected),
          'The open update requests or individual review evidence changed.');
        verifyTreeScope(recorded.base, candidate);
        if (report.prepared?.length) {
          verifyMaintenanceScope(recorded.combined, candidate, report.prepared);
          verifyRoutine(policy, recorded.base, candidate);
          await verifyRoutineRegistryArtifacts(recorded.base.lock, candidate.lock, api.readRegistryRelease ?? readOfficialRegistryRelease);
        } else requireCondition(isDeepStrictEqual(candidate.manifest, recorded.combined.manifest) &&
          isDeepStrictEqual(candidate.lock, recorded.combined.lock), 'The candidate differs from its verified review plan.');
        // Preserve exact successful preparations while the owner reviews and
        // tests them. Later registry releases remain visible in the dashboard.
        return { state: 'candidate', plan: { ...recorded, combined: { manifest: candidate.manifest, lock: candidate.lock } }, sha, report };
      }
    } catch {
      if (manual && report?.mainSha === mainSha && hasBatchUpdates(report)) return { state: 'manual review pending', plan, sha, report };
    }
  }
  if (includeMaintenance) {
    try { plan = await addMaintenancePlan(api, plan, { mode: 'all' }); }
    catch (error) { console.warn('Discovered release review unavailable; retaining existing pull-request review:', String(error?.message ?? '').slice(0, 350)); }
  }
  if (!hasBatchUpdates(plan)) return { state: 'waiting', plan };
  const fingerprint = batchPlanFingerprint(plan);
  const samePlan = latest?.head_sha === mainSha && (latest.display_title || latest.name) === 'Prepare DALAYON Update All ' + fingerprint;
  if (samePlan && latest.status === 'completed' && latest.conclusion === 'startup_failure' && latest.run_attempt === 1) {
    return { state: 'retry preparation startup', plan, run: latest };
  }
  if (samePlan && latest.status === 'completed' && latest.conclusion !== 'success') return { state: 'preparation failed', plan, run: latest };
  if (sha && latest?.conclusion === 'success' && latest.head_sha === mainSha) {
    const candidate = await readSnapshot(api, sha);
    try {
      const report = readBatchReport(candidate.commit);
      const expected = reportFor(plan, { workflowSha: mainSha, runId: report.runId, runAttempt: report.runAttempt });
      requireCondition(latest.id === report.runId && latest.run_attempt === report.runAttempt && isDeepStrictEqual(report, expected),
        'A fresh preparation is required for changed requests.');
      verifyTreeScope(plan.base, candidate);
      requireCondition(isDeepStrictEqual(candidate.manifest, plan.combined.manifest) && isDeepStrictEqual(candidate.lock, plan.combined.lock),
        'The existing candidate differs from the verified plan.');
      return { state: 'candidate', plan, sha, report };
    } catch { /* Prepare a newly verified candidate using trusted main. */ }
  }
  return { state: 'prepare', plan };
}

export async function notifyTechnologyOwner(api, identity, isCurrent) {
  const owner = 'dalayonwebsite-continuum';
  const marker = '<!-- DALAYON_TECHNOLOGY_READY_V1:' + identity.key + ' -->';
  let existing;
  for (let page = 1; page <= 100; page++) {
    const issues = await api.request('/issues?state=all&per_page=100&page=' + page);
    requireCondition(Array.isArray(issues), 'Owner notification history could not be verified.');
    existing = issues.find(issue => !issue.pull_request && issue.user?.type === 'Bot' && issue.user.login === 'github-actions[bot]' &&
      typeof issue.body === 'string' && issue.body.includes(marker));
    if (existing || issues.length < 100) break;
    requireCondition(page < 100, 'Too many issues to safely verify notification history.');
  }
  if (existing?.assignees?.some(user => user.login === owner)) return 'already-notified';
  const repo = await api.request('');
  requireCondition(repo?.full_name === repository && repo.owner?.login === owner && repo.owner.type === 'User' &&
    (await api.request('/collaborators/' + owner + '/permission'))?.permission === 'admin', 'The DALAYON owner could not be verified.');
  if (!await isCurrent()) return 'stale';
  let issue;
  if (existing) {
    requireCondition(existing.state === 'open' && validId(existing.number) && existing.assignees?.length === 0,
      'The existing readiness issue requires owner review of its assignment.');
    issue = await api.request('/issues/' + existing.number, { method: 'PATCH', body: { assignees: [owner] } });
  } else {
    issue = await api.request('/issues', { method: 'POST', body: { title: identity.title, body: marker + '\n' + identity.body, assignees: [owner] } });
  }
  requireCondition(validId(issue?.number) && issue.assignees?.length === 1 && issue.assignees[0].login === owner,
    'The readiness issue was not assigned to the verified owner.');
  return 'notified';
}

export async function reviewAutomaticBatch(api, policy, inputs, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), includeMaintenance = false) {
  let inspection = await inspectAutomaticBatch(api, policy, inputs.workflowSha, includeMaintenance);
  if (['waiting', 'preparation failed', 'manual review pending'].includes(inspection.state)) return inspection;
  if (inspection.state === 'retry preparation startup') {
    if (await readRef(api, 'main') !== inputs.workflowSha) return { ...inspection, state: 'stale' };
    await api.request('/actions/runs/' + inspection.run.id + '/rerun', { method: 'POST' });
    return { ...inspection, state: 'infrastructure retry requested' };
  }
  if (inspection.state === 'prepare') {
    await api.request('/actions/workflows/' + prepareWorkflow + '/dispatches', { method: 'POST', body: { ref: 'main', inputs: {
      automatic_review_run: String(inputs.runId), automatic_review_attempt: String(inputs.runAttempt), automatic_main_sha: inputs.workflowSha,
      automatic_plan_key: batchPlanFingerprint(inspection.plan),
      ...(inspection.plan.maintenanceMode ? { maintenance_mode: inspection.plan.maintenanceMode } : {}),
    } } });
  }
  // A scheduled scan never repeats the dispatch in this run. The existing
  // preparation workflow owns candidate writes and the staging lock.
  for (let attempt = 0; attempt < 60 && !['candidate', 'waiting', 'manual review pending', 'preparation failed'].includes(inspection.state); attempt++) {
    await wait(15000);
    if (await readRef(api, 'main') !== inputs.workflowSha) return { ...inspection, state: 'stale' };
    inspection = await inspectAutomaticBatch(api, policy, inputs.workflowSha, includeMaintenance);
  }
  if (inspection.state !== 'candidate') return inspection;
  const { sha, report, plan } = inspection;
  if (report.blocked.length) return { ...inspection, state: 'blocked' };
  const current = async () => await readRef(api, 'main') === inputs.workflowSha && await readRef(api, batchBranch) === sha;
  let qa = await latestCombinedQa(api, sha);
  for (let attempt = 0; attempt < 150 && (!qa || qa.status !== 'completed'); attempt++) {
    await wait(15000);
    if (!await current()) return { ...inspection, state: 'stale' };
    qa = await latestCombinedQa(api, sha);
  }
  if (!qa || qa.status !== 'completed') return { ...inspection, state: 'testing' };
  // A workflow that never started is an infrastructure failure. One rerun of
  // the exact candidate is safe; real test failures still require review.
  if (qa.conclusion === 'startup_failure' && qa.run_attempt === 1 && await current()) {
    await api.request('/actions/runs/' + qa.id + '/rerun', { method: 'POST' });
    return { ...inspection, state: 'infrastructure retry requested' };
  }
  if (qa.conclusion !== 'success') return { ...inspection, state: 'failed' };
  if (isExpiredPassingReview(qa) && await current()) {
    await dispatchQa(api, batchBranch, sha);
    return { ...inspection, state: 'fresh QA requested' };
  }
  const verifiedQa = await readCombinedQa(api, policy, sha);
  const isReady = async () => {
    if (!await current()) return false;
    const latest = await inspectAutomaticBatch(api, policy, inputs.workflowSha, includeMaintenance);
    if (latest.state !== 'candidate' || latest.sha !== sha || !isDeepStrictEqual(latest.report, report) || latest.report.blocked.length) return false;
    const confirmed = await readCombinedQa(api, policy, sha);
    if (confirmed.id !== verifiedQa.id || confirmed.run_attempt !== verifiedQa.run_attempt) return false;
    const staged = await readRef(api, stageBranch, true);
    if (staged) {
      const commit = await readCommit(api, staged);
      if (typeof commit.message === 'string' && commit.message.split('\n').includes('Update-All approved: ' + sha)) return false;
    }
    return true;
  };
  if (!await isReady()) return { ...inspection, state: 'stale' };
  const baseUrl = 'https://github.com/' + repository;
  const notice = await notifyTechnologyOwner(api, {
    key: 'batch:' + sha, title: 'DALAYON technology updates ready for approval',
    body: ['The exact combined candidate passed compatibility and security QA.', '',
      'Candidate: [' + sha + '](' + baseUrl + '/commit/' + sha + ')',
      '[Exact test results](' + baseUrl + '/actions/runs/' + verifiedQa.id + '/attempts/' + verifiedQa.run_attempt + ')',
      '[Review and approve private staging](' + baseUrl + '/actions/workflows/approve-update-all.yml)', '',
      'Review the included updates and the separate major/runtime requests in System Updates. Approval is required before private staging and release.'].join('\n'),
  }, isReady);
  return { state: notice === 'stale' ? 'stale' : 'ready', sha, report, plan, notice, qa: verifiedQa };
}

// Each supported major has its own current, dependency-only candidate and QA.
// Major upgrades never enter a combined compatible batch merely because tests
// pass, and first TinaCMS/TypeScript migrations retain their dedicated gates.
export async function reviewAutomaticTechnologyMajors(api, policy, inputs, plan, fetcher = fetch) {
  const separate = plan.excluded.filter(entry => entry.reason.startsWith('Major version change for ') ||
    entry.reason.startsWith('Technology major migration'));
  if (!separate.length) return [];
  const workflowId = await readWorkflow(api, qaWorkflow, 'System Updates QA');
  const results = [];
  for (const entry of separate) {
    async function verifyCandidate() {
      requireCondition(await readRef(api, 'main') === inputs.workflowSha, 'Main changed during major update review.');
      const pr = await api.request('/pulls/' + entry.number);
      const migration = { kind: 'technology-major', reviewed: true };
      policy.verifyPullRequest(pr, { number: entry.number, headSha: entry.sha, migration }, inputs.workflowSha);
      const comparison = await api.request('/compare/' + inputs.workflowSha + '...' + entry.sha + '?per_page=100');
      policy.verifyComparison(comparison, pr, inputs.workflowSha, false, 'technology-major');
      const candidate = await readSnapshot(api, entry.sha);
      verifyTreeScope(plan.base, candidate);
      policy.verifyTechnologyMajorManifest(plan.base.manifest, candidate.manifest, migration);
      const scope = policy.verifyTechnologyMajorLock(plan.base.manifest, candidate.manifest, plan.base.lock, candidate.lock, pr);
      await policy.verifyOfficialTechnologyReleases(scope.changes, candidate.lock, fetcher);
      const qa = await readPrQa(api, policy, pr, inputs.workflowSha, workflowId);
      return qa;
    }
    try {
      const qa = await verifyCandidate();
      const stage = await readRef(api, stageBranch, true);
      if (stage) {
        const staged = await readCommit(api, stage);
        if (staged.parents.some(parent => parent.sha === entry.sha) && typeof staged.message === 'string' &&
          staged.message.includes('"kind":"technology-major"')) {
          results.push({ ...entry, state: 'staged' });
          continue;
        }
      }
      const baseUrl = 'https://github.com/' + repository;
      const notice = await notifyTechnologyOwner(api, {
        key: 'major:' + entry.sha, title: 'DALAYON major technology update ready for approval',
        body: ['The current individually checked major candidate passed the required compatibility and security QA.', '',
          '[Update request #' + entry.number + '](' + baseUrl + '/pull/' + entry.number + ')',
          'Exact candidate: `' + entry.sha + '`',
          '[Exact test results](' + baseUrl + '/actions/runs/' + qa.qaRunId + '/attempts/' + qa.qaAttempt + ')',
          '[Open private staging approval](' + baseUrl + '/actions/workflows/stage-system-update.yml)', '',
          'From main, choose technology-major, enter the PR number and exact candidate SHA, and confirm the reviewed migration checkbox after reviewing the changes. Release and publication require separate owner approval.'].join('\n'),
      }, async () => {
        const latest = await verifyCandidate().catch(() => undefined);
        return latest?.qaRunId === qa.qaRunId && latest.qaAttempt === qa.qaAttempt;
      });
      results.push({ ...entry, state: notice === 'stale' ? 'stale' : 'ready', notice });
    } catch (error) {
      results.push({ ...entry, state: 'review', reason: String(error?.message ?? 'Separated migration requires review.').slice(0, 350).replace(/[\r\n]/g, ' ') });
    }
  }
  return results;
}

const reviewWorkflows = {
  node: { file: 'review-node-runtime.yml', name: 'Review Node.js Runtime', jobs: [
    'Verify trusted runtime and candidate scope', 'Exact Node runtime website and integration compatibility', 'Confirm exact successful runtime review'],
    testStep: 'Run complete isolated website, CMS and integration QA' },
  actions: { file: 'review-github-actions.yml', name: 'Review GitHub Actions Updates', jobs: [
    'Verify exact official action releases and protected changes', 'Isolated least-privilege action and application compatibility', 'Confirm the exact successful action review'],
    testStep: 'Run complete isolated website, CMS and integration QA' },
};

function isExpiredPassingReview(run, now = Date.now()) {
  const startedAt = Date.parse(run?.run_started_at || run?.created_at);
  return run?.status === 'completed' && run.conclusion === 'success' && Number.isFinite(startedAt) &&
    now - startedAt > 72 * 60 * 60 * 1000;
}

async function currentPlatformPr(api, pr, mainSha) {
  if (await readRef(api, 'main') !== mainSha) return false;
  const current = await api.request('/pulls/' + pr.number);
  if (current?.number !== pr.number || current.state !== 'open' || current.merged !== false || current.draft !== false ||
      current.head?.sha !== pr.head.sha || current.head.ref !== pr.head.ref || current.user?.login !== pr.user?.login || current.user?.type !== pr.user?.type ||
      current.head.repo?.full_name !== repository || current.base?.repo?.full_name !== repository || current.base?.ref !== 'main' || current.base.sha !== mainSha) return false;
  const comparison = await api.request('/compare/' + mainSha + '...' + pr.head.sha + '?per_page=100');
  return comparison?.status === 'ahead' && comparison.behind_by === 0 && comparison.base_commit?.sha === mainSha && comparison.merge_base_commit?.sha === mainSha;
}

export async function reviewAutomaticPlatforms(api, inputs, nodeTarget, reviewActionBaseline = false) {
  const requests = await readOpenRequests(api);
  const specs = [], results = [];
  if (nodeTarget && stableVersion.test(nodeTarget)) specs.push({ kind: 'node', title: 'Node runtime ' + nodeTarget + ' baseline',
    workflowInputs: { expected_node_version: nodeTarget } });
  if (reviewActionBaseline) specs.push({ kind: 'actions', title: 'GitHub Actions review baseline baseline', workflowInputs: {} });
  for (const pr of requests) {
    const branch = pr.head?.ref ?? '';
    const actions = branch.startsWith('dependabot/github_actions/') && pr.user?.login === 'dependabot[bot]' ||
      branch.startsWith('cms-migration/actions-') && pr.user?.type === 'User';
    const runtime = branch.startsWith('cms-migration/runtime-') && pr.user?.type === 'User';
    if (!actions && !runtime) continue;
    try {
      if (!await currentPlatformPr(api, pr, inputs.workflowSha)) continue;
      const workflowInputs = { pull_request_number: String(pr.number), expected_head_sha: pr.head.sha };
      if (actions) specs.push({ kind: 'actions', title: 'GitHub Actions review ' + pr.number + ' ' + pr.head.sha, workflowInputs, pr });
      else {
        const config = await api.request('/contents/netlify.toml?ref=' + pr.head.sha, { raw: true });
        const pin = typeof config === 'string' && /^\s*NODE_VERSION\s*=\s*"(\d+\.\d+\.\d+)"\s*$/m.exec(config)?.[1];
        if (pin && stableVersion.test(pin)) specs.push({ kind: 'node', title: 'Node runtime ' + pin + ' ' + pr.head.sha,
          workflowInputs: { ...workflowInputs, expected_node_version: pin }, pr });
        else results.push({ title: 'Node runtime PR #' + pr.number, state: 'review required', reason: 'The runtime target must be pinned exactly.' });
      }
    } catch (error) {
      results.push({ title: 'Platform PR #' + pr.number, state: 'review required', reason: String(error?.message ?? 'Review evidence unavailable.').slice(0, 200).replace(/[\r\n]/g, ' ') });
    }
  }
  for (const spec of specs) {
    const workflow = reviewWorkflows[spec.kind];
    try {
      const id = await readWorkflow(api, workflow.file, workflow.name);
      const query = '/actions/workflows/' + workflow.file + '/runs?event=workflow_dispatch&branch=main&head_sha=' + inputs.workflowSha + '&per_page=100';
      // GitHub's workflow run API can expose a custom run-name in `name` as
      // well as `display_title`. The trusted workflow ID, main SHA, event,
      // repository and exact target title establish the review identity.
      const readLatest = async () => latestRun(await api.request(query), run => run.workflow_id === id &&
        run.event === 'workflow_dispatch' && run.head_branch === 'main' && run.head_sha === inputs.workflowSha &&
        run.head_repository?.full_name === repository && (run.display_title || run.name) === spec.title);
      const latest = await readLatest();
      const isCurrent = async () => await readRef(api, 'main') === inputs.workflowSha && (!spec.pr || await currentPlatformPr(api, spec.pr, inputs.workflowSha));
      if (!await isCurrent()) { results.push({ title: spec.title, state: 'stale' }); continue; }
      if (!latest) {
        await api.request('/actions/workflows/' + workflow.file + '/dispatches', { method: 'POST', body: { ref: 'main', inputs: {
          ...spec.workflowInputs, automatic_review_run: String(inputs.runId), automatic_review_attempt: String(inputs.runAttempt),
        } } });
        results.push({ title: spec.title, state: 'testing requested' });
        continue;
      }
      if (latest.status === 'completed' && latest.conclusion === 'startup_failure' && latest.run_attempt === 1) {
        await api.request('/actions/runs/' + latest.id + '/rerun', { method: 'POST' });
        results.push({ title: spec.title, state: 'infrastructure retry requested' });
        continue;
      }
      if (isExpiredPassingReview(latest)) {
        await api.request('/actions/workflows/' + workflow.file + '/dispatches', { method: 'POST', body: { ref: 'main', inputs: {
          ...spec.workflowInputs, automatic_review_run: String(inputs.runId), automatic_review_attempt: String(inputs.runAttempt),
        } } });
        results.push({ title: spec.title, state: 'fresh review requested' });
        continue;
      }
      if (latest.status !== 'completed' || latest.conclusion !== 'success') {
        results.push({ title: spec.title, state: latest.status === 'completed' ? 'review failed' : 'testing' });
        continue;
      }
      const verifyRun = async () => {
        const run = await readLatest();
        if (run?.id !== latest.id || run.run_attempt !== latest.run_attempt || run.status !== 'completed' || run.conclusion !== 'success') return false;
        const testedAt = Date.parse(run.run_started_at || run.created_at);
        if (!Number.isFinite(testedAt) || Date.now() - testedAt > 72 * 60 * 60 * 1000 || testedAt > Date.now() + 300000) return false;
        const result = await api.request('/actions/runs/' + run.id + '/attempts/' + run.run_attempt + '/jobs?per_page=100');
        return workflow.jobs.every(name => result.jobs?.some(job => job.name === name && job.conclusion === 'success')) &&
          result.jobs?.some(job => job.name === workflow.jobs[1] && job.steps?.some(step => step.name === workflow.testStep && step.conclusion === 'success')) &&
          result.jobs?.some(job => job.name === workflow.jobs[2] && job.steps?.some(step => step.name === 'Record next owner review step' && step.conclusion === 'success'));
      };
      if (!await verifyRun()) { results.push({ title: spec.title, state: 'unverified' }); continue; }
      // A baseline runtime test is evidence for preparation, not an approved
      // deployment change. Only an exact current PR receives a readiness notice.
      if (!spec.pr) { results.push({ title: spec.title, state: 'baseline tests passed' }); continue; }
      const baseUrl = 'https://github.com/' + repository;
      const notice = await notifyTechnologyOwner(api, { key: spec.kind + ':' + spec.pr.head.sha,
        title: 'DALAYON ' + (spec.kind === 'node' ? 'Node.js runtime' : 'GitHub Actions') + ' update ready for owner review',
        body: ['The exact scoped PR passed the dedicated trusted review and application QA.', '',
          '[Review PR #' + spec.pr.number + '](' + baseUrl + '/pull/' + spec.pr.number + ')',
          '[Exact test results](' + baseUrl + '/actions/runs/' + latest.id + '/attempts/' + latest.run_attempt + ')', '',
          'Review the candidate changes and provider compatibility before separately approving its merge and private deployment. No release or publication was performed.'].join('\n'),
      }, async () => await isCurrent() && await verifyRun());
      results.push({ title: spec.title, state: notice === 'stale' ? 'stale' : 'review ready', notice });
    } catch (error) {
      results.push({ title: spec.title, state: 'review required', reason: String(error?.message ?? 'Platform review unavailable.').slice(0, 200).replace(/[\r\n]/g, ' ') });
    }
  }
  return results;
}

// Fresh evidence is automatically requested only for a current exact package
// PR whose latest run passed but expired, or never started. A compatibility
// failure, stale branch, rejected release or changed candidate stays blocked.
export async function refreshExactPrEvidence(api, inputs, plan) {
  const results = [];
  if (!plan) return results;
  const workflowId = await readWorkflow(api, qaWorkflow, 'System Updates QA');
  for (const entry of [...plan.blocked, ...plan.excluded]) {
    try {
      const pr = await api.request('/pulls/' + entry.number);
      const eligible = pr?.head?.ref?.startsWith('dependabot/npm_and_yarn/') && pr.user?.login === 'dependabot[bot]' ||
        pr?.head?.ref?.startsWith('cms-migration/technology-') && pr.user?.type === 'User';
      if (!eligible || pr.head.sha !== entry.sha || !await currentPlatformPr(api, pr, inputs.workflowSha)) continue;
      const runs = await api.request('/actions/workflows/' + qaWorkflow + '/runs?event=pull_request&head_sha=' + entry.sha + '&per_page=100');
      const run = latestRun(runs, item => item.workflow_id === workflowId && item.name === 'System Updates QA' && item.event === 'pull_request' &&
        item.head_sha === entry.sha && item.head_branch === pr.head.ref && item.head_repository?.full_name === repository &&
        item.pull_requests?.some(link => link.number === pr.number && link.head?.sha === entry.sha));
      if (!run || !run.pull_requests?.some(link => link.number === pr.number && link.head?.sha === entry.sha &&
          link.base?.ref === 'main' && link.base.sha === inputs.workflowSha) || !validId(run.id) || !validId(run.run_attempt) || !(isExpiredPassingReview(run) ||
          run.status === 'completed' && run.conclusion === 'startup_failure' && run.run_attempt === 1)) continue;
      if (!await currentPlatformPr(api, pr, inputs.workflowSha)) continue;
      await api.request('/actions/runs/' + run.id + '/rerun', { method: 'POST' });
      results.push({ number: entry.number, state: 'fresh exact PR QA requested' });
    } catch (error) {
      results.push({ number: entry.number, state: 'refresh needs review', reason: String(error?.message ?? 'Unavailable review evidence').slice(0, 200) });
    }
  }
  return results;
}

export async function prepareAutomaticTinaV4(api, inputs, packageName, version) {
  if (!['tinacms', '@tinacms/tinacms'].includes(packageName) || !/^4\.\d{1,9}\.\d{1,9}$/.test(version ?? '')) return { state: 'waiting' };
  requireCondition(await readRef(api, 'main') === inputs.workflowSha, 'Main changed before the TinaCMS preparation request.');
  const branch = 'cms-migration/v4-' + version;
  const prior = await readRef(api, branch, true);
  if (prior) return { state: 'isolated branch available', branch, sha: prior };
  const file = 'prepare-tinacms-v4.yml';
  const workflowId = await readWorkflow(api, file, 'Prepare TinaCMS v4 migration');
  const query = '/actions/workflows/' + file + '/runs?event=workflow_dispatch&branch=main&head_sha=' + inputs.workflowSha + '&per_page=100';
  const title = 'Prepare TinaCMS v4 ' + packageName + ' ' + version;
  const latest = latestRun(await api.request(query), run => run.workflow_id === workflowId && run.event === 'workflow_dispatch' &&
    run.head_branch === 'main' && run.head_sha === inputs.workflowSha && run.head_repository?.full_name === repository && (run.display_title || run.name) === title);
  if (latest) return { state: latest.status === 'completed' ? (latest.conclusion === 'success' ? 'awaiting verified branch' : 'preparation needs review') : 'preparing' };
  if (await readRef(api, 'main') !== inputs.workflowSha) return { state: 'stale' };
  await api.request('/actions/workflows/' + file + '/dispatches', { method: 'POST', body: { ref: 'main', inputs: {
    v4_core_package: packageName, expected_v4_version: version, automatic_review_run: String(inputs.runId),
    automatic_review_attempt: String(inputs.runAttempt), automatic_main_sha: inputs.workflowSha,
  } } });
  return { state: 'isolated preparation requested', branch };
}

export async function approveBatch(api, policy, inputs) {
  requireCondition(!inputs.automatic, 'Private staging requires explicit owner approval.');
  await verifyAdmins(api, inputs);
  requireCondition(await readRef(api, batchBranch) === inputs.candidateSha, 'Combined candidate changed after review. Review the new batch.');
  const candidate = await readSnapshot(api, inputs.candidateSha);
  const report = readBatchReport(candidate.commit);
  requireCondition(report.mainSha === inputs.workflowSha && hasBatchUpdates(report) && report.blocked.length === 0,
    'No combined update can be approved while compatible requests remain blocked or the batch is stale.');
  await verifyPrepareRun(api, report);
  const maintenance = verifyPreparedReport(report);
  const plan = await resolvePlan(api, policy, await discoverPlan(api, policy, inputs.workflowSha, maintenance, report.prepared));
  const expected = reportFor(plan, { ...inputs, runId: report.runId, runAttempt: report.runAttempt });
  requireCondition(isDeepStrictEqual(report, expected), 'Open update requests or their individual review results changed. Prepare and test Update All again.');
  verifyTreeScope(plan.base, candidate);
  requireCondition(isDeepStrictEqual(candidate.manifest, plan.combined.manifest) && isDeepStrictEqual(candidate.lock, plan.combined.lock),
    'Combined candidate dependency files no longer match the exact reviewed proposals.');
  verifyRoutine(policy, plan.base, candidate);
  const qa = await readCombinedQa(api, policy, inputs.candidateSha);
  const old = await readRef(api, stageBranch, true);
  const message = 'Stage Update All candidate\n\nUpdate-All approved: ' + inputs.candidateSha +
    '\nCombined QA: ' + qa.id + ' (attempt ' + qa.run_attempt + ')\n' + policy.stageApprovalReceipt(inputs, 'combined', inputs.candidateSha);
  let staged;
  if (old) {
    const previous = await readCommit(api, old);
    if (previous.tree.sha === candidate.treeSha && previous.parents.some(parent => parent.sha === inputs.candidateSha) && previous.message === message) staged = old;
  }
  if (!staged) staged = await createCommit(api, message, candidate.treeSha,
    [...new Set([...(old ? [old] : []), inputs.candidateSha])]);
  await assertCurrent(api, inputs.workflowSha, plan);
  requireCondition(await readRef(api, batchBranch) === inputs.candidateSha, 'Combined candidate changed during approval.');
  await verifyPrepareRun(api, report);
  const latest = await readCombinedQa(api, policy, inputs.candidateSha);
  requireCondition(latest.id === qa.id && latest.run_attempt === qa.run_attempt, 'A newer QA run appeared. Review it before approval.');
  await advanceRef(api, stageBranch, old, staged);
  try { await dispatchQa(api, stageBranch, staged); }
  catch { throw new Error('Private staging branch advanced to ' + staged + ', but QA dispatch failed. Retry approval or request exact staging QA.'); }
  requireCondition(await readRef(api, 'main') === inputs.workflowSha, 'Main advanced during approval. Refresh private staging before release.');
  return { staged, report, candidateSha: inputs.candidateSha, qaRunId: qa.id };
}

function writeSummary(env, summary) {
  const output = summary.join('\n') + '\n';
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, output);
  console.log(output);
}

export async function runUpdateAll(policy, env = process.env) {
  const result = await prepareBatch(repositoryApi(env.GH_TOKEN), policy, readBatchInputs(env));
  const { report } = result;
  writeSummary(env, ['## Update All preparation', '', 'Combined candidate: `' + result.sha + '`', '',
    ...(report.prepared ? ['### Registry and advisory updates', '', ...(report.prepared.length ? report.prepared.map(item =>
      '- `' + item.name + '` ' + item.from + ' → ' + item.to + ' (' + item.kind + ')') : ['None']), ''] : []),
    ...['included', 'blocked', 'excluded'].flatMap(field => ['### ' + field, '', ...(report[field].length ? report[field].map(item =>
      '- PR #' + item.number + ' (`' + item.sha + '`)' + (item.reason ? ' — ' + item.reason : ' — individual QA passed')) : ['None']), '']),
    result.qaRequested ? 'Exact combined compatibility QA was requested. Owner approval remains locked until passing QA and zero blockers.' :
      'No compatible updates passed review. No dependency QA or private staging was requested.',
    '', 'This workflow never changes main or publishes a website.']);
  return result;
}

export async function runAutomaticTechnologyReview(policy, env = process.env) {
  requireCondition(['schedule', 'workflow_dispatch', 'push', 'workflow_run'].includes(env.GITHUB_EVENT_NAME) && env.GITHUB_REPOSITORY === repository &&
    env.GITHUB_REF === 'refs/heads/main' && isSha(env.GITHUB_SHA), 'Run the technology review from trusted DALAYON main.');
  const runId = Number(env.GITHUB_RUN_ID), runAttempt = Number(env.GITHUB_RUN_ATTEMPT);
  requireCondition(validId(runId) && validId(runAttempt), 'Invalid technology review workflow identity.');
  const inputs = { workflowSha: env.GITHUB_SHA, runId, runAttempt, actors: [...new Set([env.GITHUB_ACTOR, env.GITHUB_TRIGGERING_ACTOR])] };
  const api = repositoryApi(env.GH_TOKEN);
  if (env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
    if (env.AUTOMATION_RUN) {
      const { data } = await loadAutomationState(api);
      requireCondition(authorizedManagedDispatch(data, 'technology-review', env.AUTOMATION_RUN, env), 'Technology review requires a trusted claimed automation dispatch.');
    } else {
      requireCondition(inputs.actors.every(actor => typeof actor === 'string' && /^[\w.-]+$/.test(actor)), 'Only the owner may manually trigger technology review.');
      await verifyAdmins(api, inputs);
    }
  }
  const platforms = await reviewAutomaticPlatforms(api, inputs, env.STACK_NODE_UPDATE_AVAILABLE === 'true' ? env.STACK_NODE_TARGET : undefined,
    env.GITHUB_EVENT_NAME === 'push');
  const tina = await prepareAutomaticTinaV4(api, inputs, env.STACK_TINA_V4_PACKAGE, env.STACK_TINA_V4_VERSION)
    .catch(error => ({ state: 'preparation needs review', reason: String(error?.message ?? 'Unavailable TinaCMS evidence').slice(0, 200) }));
  const result = await reviewAutomaticBatch(api, policy, inputs, undefined, true);
  const majors = result.plan && await readRef(api, 'main') === inputs.workflowSha ?
    await reviewAutomaticTechnologyMajors(api, policy, inputs, result.plan) : [];
  const refreshed = await refreshExactPrEvidence(api, inputs, result.plan);
  writeSummary(env, ['## Technology stack automatic review', '', 'Status: ' + result.state + '.',
    ...(result.plan?.prepared ? ['### Registry and advisory updates', '', ...(result.plan.prepared.length ? result.plan.prepared.map(item =>
      '- `' + item.name + '` ' + item.from + ' → ' + item.to + ' (' + item.kind + ')') : ['None'])] : []),
    ...['included', 'blocked', 'excluded'].flatMap(field => ['### ' + field, '', ...(result.plan?.[field]?.length ? result.plan[field].map(item =>
      '- PR #' + item.number + ' — ' + (item.reason ?? 'individual compatibility QA passed')) : ['None'])]),
    ...(result.sha ? ['Candidate: `' + result.sha + '`'] : []), ...(result.notice ? ['Owner notification: ' + result.notice] : []),
    '', '### Separate major reviews', '', ...(majors.length ? majors.map(item => '- PR #' + item.number + ': ' + item.state + ' — ' + (item.notice ?? item.reason)) : ['None']),
    '', '### Exact evidence refreshes', '', ...(refreshed.length ? refreshed.map(item => '- PR #' + item.number + ': ' + item.state + (item.reason ? ' — ' + item.reason : '')) : ['None']),
    '', '### Runtime and Actions reviews', '', ...(platforms.length ? platforms.map(item => '- ' + item.title + ': ' + item.state + (item.notice ? ' — ' + item.notice : '') + (item.reason ? ' — ' + item.reason : '')) : ['No new platform review target.']),
    '', '### TinaCMS v4 isolated preparation', '- ' + tina.state + (tina.branch ? ' (`' + tina.branch + '`)' : '') + (tina.reason ? ' — ' + tina.reason : ''),
    '- Future migration code, schema and provider compatibility require developer review and successful exact QA before owner approval.',
    '', 'Private staging and publication require separate owner approval.']);
  return { ...result, majors, platforms, tina, refreshed };
}

export async function runApproveUpdateAll(policy, env = process.env) {
  const result = await approveBatch(repositoryApi(env.GH_TOKEN), policy, readBatchInputs(env, true));
  writeSummary(env, ['## Update All approved for private staging', '', '- Combined candidate: `' + result.candidateSha + '`',
    '- Verified combined QA: https://github.com/' + repository + '/actions/runs/' + result.qaRunId,
    '- Private staging: `' + result.staged + '`', '', 'Exact staging QA was requested. Review the verified private deployment before any release. Main and publication were not changed.']);
  return result;
}
