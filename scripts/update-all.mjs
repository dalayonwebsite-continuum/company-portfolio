import { isDeepStrictEqual } from 'node:util';
import { appendFileSync } from 'node:fs';

const repository = 'dalayonwebsite-continuum/company-portfolio';
export const batchBranch = 'cms-update-all';
const stageBranch = 'cms-updates';
const prepareWorkflow = 'update-all.yml';
const qaWorkflow = 'system-updates.yml';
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
  requireCondition(actors.every(actor => typeof actor === 'string' && /^[\w.-]+$/.test(actor)), 'Only a repository administrator may run Update All.');
  const runId = Number(env.GITHUB_RUN_ID);
  const runAttempt = Number(env.GITHUB_RUN_ATTEMPT);
  requireCondition(validId(runId) && validId(runAttempt), 'Invalid GitHub workflow identity.');
  if (approval) requireCondition(env.APPROVE_COMBINED_UPDATE === 'true' && isSha(env.EXPECTED_HEAD_SHA),
    'Confirm approval and enter the exact full tested combined candidate SHA.');
  return { actors, workflowSha: env.GITHUB_SHA, runId, runAttempt,
    ...(approval ? { candidateSha: env.EXPECTED_HEAD_SHA } : {}) };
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
}

function repositoryApi(token) {
  requireCondition(typeof token === 'string' && token.length > 0, 'Missing GitHub workflow token.');
  return {
    async request(path, { method = 'GET', body, allowMissing = false, raw = false } = {}) {
      const response = await fetch('https://api.github.com/repos/' + repository + path, {
        method, headers: { Authorization: 'Bearer ' + token, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}), redirect: 'error', signal: AbortSignal.timeout(30_000),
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

function isUpdateRequest(pr) {
  return pr?.user?.login === 'dependabot[bot]' || pr?.head?.ref?.startsWith('cms-migration/v4') ||
    pr?.head?.ref?.startsWith('cms-migration/typescript-7-');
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
export async function discoverBatch(api, policy, mainSha) {
  const base = await readSnapshot(api, mainSha);
  verifyBatchLock(base.manifest, base.lock);
  const requests = await readOpenRequests(api);
  const included = [];
  const blocked = [];
  const excluded = [];
  const qaId = await readWorkflow(api, qaWorkflow, 'System Updates QA');
  let combined = { manifest: base.manifest, lock: base.lock };
  for (const pr of requests) {
    const info = reportEntry(pr);
    try {
      const exclusion = priorExclusion(pr);
      if (exclusion) { excluded.push({ ...info, reason: exclusion }); continue; }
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
      const qa = await readPrQa(api, policy, fullPr, mainSha, qaId, ancestorSha);
      const next = combineDependencyChanges(base, combined, proposed);
      verifyRoutine(policy, base, next);
      combined = next;
      included.push({ ...info, ...qa, ancestorSha, reapplied: ancestorSha !== mainSha });
    } catch (error) {
      blocked.push({ ...info, reason: String(error?.message ?? 'Unable to validate update.').slice(0, 350).replace(/[\r\n]/g, ' ') });
    }
  }
  return { base, combined, included, blocked, excluded, snapshot: snapshotIdentity(requests) };
}

function reportFor(plan, inputs) {
  return { version: 1, runId: inputs.runId, runAttempt: inputs.runAttempt, mainSha: inputs.workflowSha,
    included: plan.included, blocked: plan.blocked, excluded: plan.excluded };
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
  await verifyAdmins(api, inputs);
  const plan = await discoverBatch(api, policy, inputs.workflowSha);
  const report = reportFor(plan, inputs);
  const old = await readRef(api, batchBranch, true);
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
  if (report.included.length) await dispatchQa(api, batchBranch, sha);
  return { report, sha, qaRequested: report.included.length > 0 };
}

function latestRun(runs, match) {
  requireCondition(runs?.total_count <= 100 && Array.isArray(runs.workflow_runs), 'Could not verify the latest matching workflow runs.');
  return runs.workflow_runs.filter(match).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id)[0];
}

async function verifyPrepareRun(api, report) {
  const workflowId = await readWorkflow(api, prepareWorkflow, 'Update All - Prepare');
  const results = await api.request('/actions/workflows/' + prepareWorkflow + '/runs?event=workflow_dispatch&branch=main&per_page=100');
  // Recent runs are sorted by GitHub. The latest one must match the report,
  // including rerun attempt, so an old success cannot override a new failure.
  const latest = latestRun({ ...results, total_count: Math.min(results.total_count, 100) }, run => run.workflow_id === workflowId &&
    run.event === 'workflow_dispatch' && run.head_branch === 'main' && run.head_repository?.full_name === repository);
  requireCondition(latest?.id === report.runId && latest.run_attempt === report.runAttempt && latest.head_sha === report.mainSha &&
    latest.status === 'completed' && latest.conclusion === 'success', 'Latest Update All preparation has not successfully completed for this report.');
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
  const jobs = await api.request('/actions/runs/' + run.id + '/attempts/' + run.run_attempt + '/jobs?per_page=100');
  policy.verifyQaJobs(jobs.jobs);
  return run;
}

export async function approveBatch(api, policy, inputs) {
  await verifyAdmins(api, inputs);
  requireCondition(await readRef(api, batchBranch) === inputs.candidateSha, 'Combined candidate changed after review. Review the new batch.');
  const candidate = await readSnapshot(api, inputs.candidateSha);
  const report = readBatchReport(candidate.commit);
  requireCondition(report.mainSha === inputs.workflowSha && report.included.length > 0 && report.blocked.length === 0,
    'No combined update can be approved while compatible requests remain blocked or the batch is stale.');
  await verifyPrepareRun(api, report);
  const plan = await discoverBatch(api, policy, inputs.workflowSha);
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
    ...['included', 'blocked', 'excluded'].flatMap(field => ['### ' + field, '', ...(report[field].length ? report[field].map(item =>
      '- PR #' + item.number + ' (`' + item.sha + '`)' + (item.reason ? ' — ' + item.reason : ' — individual QA passed')) : ['None']), '']),
    result.qaRequested ? 'Exact combined compatibility QA was requested. Owner approval remains locked until passing QA and zero blockers.' :
      'No compatible updates passed review. No dependency QA or private staging was requested.',
    '', 'This workflow never changes main or publishes a website.']);
  return result;
}

export async function runApproveUpdateAll(policy, env = process.env) {
  const result = await approveBatch(repositoryApi(env.GH_TOKEN), policy, readBatchInputs(env, true));
  writeSummary(env, ['## Update All approved for private staging', '', '- Combined candidate: `' + result.candidateSha + '`',
    '- Verified combined QA: https://github.com/' + repository + '/actions/runs/' + result.qaRunId,
    '- Private staging: `' + result.staged + '`', '', 'Exact staging QA was requested. Review the verified private deployment before any release. Main and publication were not changed.']);
  return result;
}
