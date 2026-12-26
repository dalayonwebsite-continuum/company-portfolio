import { isDeepStrictEqual } from 'node:util';
import { appendFileSync } from 'node:fs';

const repositoryName = 'dalayonwebsite-continuum/company-portfolio';
const mainBranch = 'main';
const stagingBranch = 'cms-updates';
const qaWorkflow = 'system-updates.yml';
const allowedPaths = new Set(['package.json', 'package-lock.json', 'tina/tina-lock.json']);
const dependencyFields = new Set(['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'overrides']);
const directDependencyFields = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
const corePackages = ['tinacms', '@tinacms/tinacms'];
const maxMigrationFiles = 200;
const migrationEditorPaths = new Set([
  'src/editor/BlogPreview.astro', 'src/editor/EditorArticle.astro', 'src/editor/HomePreview.astro',
  'src/editor/PagePreview.astro', 'src/editor/ProjectPreview.astro', 'src/editor/SettingsBody.astro',
  'src/editor/SettingsPreview.astro', 'src/editor/SitePagePreview.astro', 'src/editor/StandalonePreview.astro',
  'src/editor/WorkPreview.astro', 'src/editor/content-updates.mjs', 'src/editor/data.ts', 'src/editor/islands.ts',
]);
const requiredQaSteps = [
  'Verify checked-out revision',
  'Install locked dependencies',
  'Test the security policy',
  'Test the staging policy',
  'Evaluate production and development advisories',
  'Install Chromium for browser checks',
  'Run isolated update compatibility tests',
];

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function isSha(value) {
  return typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
}

function isStableV4(value) {
  return typeof value === 'string' && /^4\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/.test(value);
}

function verifyMigrationSelection(migration) {
  requireCondition(migration?.reviewed === true, 'Explicit review of the v4 migration is required.');
  requireCondition(corePackages.includes(migration.packageName), 'Select the official TinaCMS core package for the migration.');
  requireCondition(isStableV4(migration.version), 'Enter the exact stable TinaCMS v4 version (4.x.y).');
}

function isMigrationBranch(branch) {
  return typeof branch === 'string' && branch.length <= 150 &&
    /^cms-migration\/v4(?:[-/][A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*)?$/.test(branch);
}

export function readStageInputs(env) {
  const number = Number(env.UPDATE_PR);
  requireCondition(/^[1-9]\d*$/.test(env.UPDATE_PR ?? '') && Number.isSafeInteger(number),
    'Enter a valid positive candidate pull request number.');
  requireCondition(isSha(env.EXPECTED_HEAD_SHA), 'Enter the full, lowercase 40-character tested PR head SHA.');
  requireCondition(env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REF === 'refs/heads/main' &&
    env.GITHUB_REPOSITORY === repositoryName && isSha(env.GITHUB_SHA), 'Dispatch the workflow from DALAYON main only.');
  const actors = [...new Set([env.GITHUB_ACTOR, env.GITHUB_TRIGGERING_ACTOR])];
  requireCondition(actors.every(actor => typeof actor === 'string' && /^[\w.-]+$/.test(actor)),
    'An authenticated repository administrator must dispatch this workflow.');
  const runId = Number(env.GITHUB_RUN_ID);
  const runAttempt = Number(env.GITHUB_RUN_ATTEMPT);
  requireCondition(Number.isSafeInteger(runId) && runId > 0 && Number.isSafeInteger(runAttempt) && runAttempt > 0,
    'Invalid staging workflow identity.');
  const candidateType = env.CANDIDATE_TYPE || 'dependabot';
  requireCondition(['dependabot', 'tinacms-v4'].includes(candidateType), 'Choose a supported update type.');
  const migration = candidateType === 'tinacms-v4' ? {
    reviewed: env.REVIEWED_MIGRATION === 'true',
    packageName: env.V4_CORE_PACKAGE,
    version: env.EXPECTED_V4_VERSION,
  } : undefined;
  if (migration) verifyMigrationSelection(migration);
  return {
    number,
    headSha: env.EXPECTED_HEAD_SHA,
    workflowSha: env.GITHUB_SHA,
    runId, runAttempt,
    reviewedTinaLock: env.REVIEWED_TINA_LOCK === 'true',
    actors,
    ...(migration ? { migration } : {}),
  };
}

export const stageApprovalMarker = 'DALAYON_STAGE_APPROVAL_V1: ';

export function stageApprovalReceipt(inputs, kind, candidateSha) {
  return stageApprovalMarker + JSON.stringify({ kind, mainSha: inputs.workflowSha, candidateSha,
    runId: inputs.runId, runAttempt: inputs.runAttempt,
    reviewedTinaLock: inputs.reviewedTinaLock === true,
    ...(inputs.number ? { pullRequest: inputs.number } : {}),
  });
}

export function verifyPullRequest(pr, inputs, mainSha) {
  requireCondition(pr?.number === inputs.number && pr.state === 'open' && !pr.merged && pr.draft === false,
    'The candidate PR must be open and ready for review.');
  const sameRepository = pr.head?.repo?.full_name === repositoryName && pr.base?.repo?.full_name === repositoryName;
  if (inputs.migration) {
    verifyMigrationSelection(inputs.migration);
    requireCondition(sameRepository && pr.user?.type === 'User' && typeof pr.user.login === 'string' &&
      isMigrationBranch(pr.head.ref), 'A v4 migration must be a reviewed, same-repository human-authored cms-migration/v4 branch PR.');
  } else {
    requireCondition(sameRepository && pr.user?.login === 'dependabot[bot]' && pr.user?.type === 'Bot' &&
      pr.head?.ref?.startsWith('dependabot/'), 'Only same-repository Dependabot update PRs can use this staging workflow.');
  }
  requireCondition(pr.base.ref === mainBranch && pr.base.sha === mainSha,
    'The candidate must target the current main commit.');
  requireCondition(pr.head.sha === inputs.headSha, 'The PR head changed after review. Verify the new SHA and run QA again.');
  requireCondition(Number.isInteger(pr.changed_files) && pr.changed_files >= 1 &&
    pr.changed_files <= (inputs.migration ? maxMigrationFiles : allowedPaths.size),
    inputs.migration ? 'The migration file set is too large for this reviewed workflow.' :
      'The update must contain dependency manifest or lockfile changes only.');
}

function isMigrationPath(path) {
  if (typeof path !== 'string' || !path.split('/').every(segment => /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(segment)) ||
    path.split('/').some(segment => ['node_modules', '__generated__'].includes(segment))) return false;
  return allowedPaths.has(path) || migrationEditorPaths.has(path) ||
    /^tina\.config\.(?:ts|mts|js|mjs)$/.test(path) ||
    /^tina\/.+\.(?:ts|tsx|mts|js|jsx|mjs|astro|css)$/.test(path);
}

function verifyMigrationFiles(files, reviewedTinaLock) {
  const touched = files.flatMap(file => [file.filename, ...(file.previous_filename ? [file.previous_filename] : [])]);
  requireCondition(new Set(touched.map(path => String(path).toLowerCase())).size === touched.length &&
    files.every(file => isMigrationPath(file.filename) &&
      (file.status === 'renamed' ? isMigrationPath(file.previous_filename) :
        ['added', 'modified', 'removed'].includes(file.status) && !file.previous_filename)),
    'The migration changes protected files or unsupported paths. Review outside the migration staging workflow.');
  requireCondition(['package.json', 'package-lock.json'].every(path =>
    files.some(file => file.filename === path && file.status === 'modified')),
    'A v4 migration must change the existing package.json and resolved package-lock.json.');
  requireCondition(reviewedTinaLock || !touched.includes('tina/tina-lock.json'),
    'Review the generated Tina schema lock changes and confirm them in the dispatch before staging.');
  return files;
}

export function verifyComparison(compare, pr, mainSha, reviewedTinaLock, migration = false) {
  requireCondition(compare?.status === 'ahead' && compare.behind_by === 0 && compare.ahead_by > 0 &&
    compare.base_commit?.sha === mainSha && compare.merge_base_commit?.sha === mainSha,
    'Main must be an ancestor of the tested candidate. Update the PR from main and rerun QA.');
  const files = compare.files;
  requireCondition(Array.isArray(files) && files.length === pr.changed_files,
    'Could not confirm the complete candidate file change list.');
  if (migration) return verifyMigrationFiles(files, reviewedTinaLock);
  requireCondition(new Set(files.map(file => file.filename)).size === files.length &&
    files.every(file => allowedPaths.has(file.filename) && file.status === 'modified' && !file.previous_filename),
    'Candidates changing anything outside existing dependency and schema lockfiles require separate review.');
  requireCondition(files.some(file => file.filename === 'package-lock.json'),
    'A dependency update must include the resolved package-lock.json.');
  requireCondition(reviewedTinaLock || !files.some(file => file.filename === 'tina/tina-lock.json'),
    'Review the generated Tina schema lock changes and confirm them in the dispatch before staging.');
  return files.map(file => file.filename);
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Dependabot updates normally retain the direct dependency names and replace
// version specifications. Manifest scripts and dependency sources must not
// change in the automatic staging path.
function safeVersionChanges(previous, proposed) {
  if (isDeepStrictEqual(previous, proposed)) return true;
  if (isObject(previous) && isObject(proposed)) {
    const keys = Object.keys(previous);
    return keys.length === Object.keys(proposed).length &&
      keys.every(key => Object.hasOwn(proposed, key) && safeVersionChanges(previous[key], proposed[key]));
  }
  // Allow standard stable registry versions and ranges, never URLs, paths,
  // package aliases or executable scripts.
  return typeof previous === 'string' && isRegistryVersionRange(proposed);
}

function isRegistryVersionRange(value) {
  return typeof value === 'string' && value.length <= 150 &&
    /^(?=[0-9~^*<>=xX|\s.]*\d)[0-9~^*<>=xX|\s.]+$/.test(value);
}

export function verifyManifest(previous, proposed) {
  requireCondition(isObject(previous) && isObject(proposed), 'Invalid dependency manifest.');
  for (const key of new Set([...Object.keys(previous), ...Object.keys(proposed)])) {
    if (isDeepStrictEqual(previous[key], proposed[key])) continue;
    requireCondition(dependencyFields.has(key) && safeVersionChanges(previous[key], proposed[key]),
      'The manifest contains changes beyond existing registry dependency versions. Use normal developer review.');
  }
}

function isTinaPackage(name) {
  return name === 'tinacms' || /^@tinacms\/[a-z0-9][a-z0-9._-]*$/.test(name);
}

function directCores(manifest) {
  return directDependencyFields.flatMap(field => corePackages.flatMap(packageName => {
    const dependencies = manifest[field] ?? {};
    return Object.hasOwn(dependencies, packageName) ? [{ field, packageName, version: dependencies[packageName] }] : [];
  }));
}

export function verifyMigrationManifest(previous, proposed, migration) {
  verifyMigrationSelection(migration);
  requireCondition(isObject(previous) && isObject(proposed), 'Invalid migration dependency manifest.');
  requireCondition(directDependencyFields.every(field => [previous, proposed].every(manifest =>
    !Object.hasOwn(manifest, field) || isObject(manifest[field]))), 'Invalid migration dependency manifest.');
  for (const field of new Set([...Object.keys(previous), ...Object.keys(proposed)])) {
    if (isDeepStrictEqual(previous[field], proposed[field])) continue;
    const before = previous[field] ?? {};
    const after = proposed[field] ?? {};
    if (directDependencyFields.includes(field)) {
      requireCondition(isObject(before) && isObject(after) &&
        Object.keys(before).every(name => Object.hasOwn(after, name) || isTinaPackage(name)) &&
        Object.entries(after).every(([name, spec]) => (Object.hasOwn(before, name) || isTinaPackage(name)) && isRegistryVersionRange(spec)),
        'Migration dependency changes must use supported registry versions and add or remove TinaCMS packages only.');
    } else {
      requireCondition(field === 'overrides' && safeVersionChanges(before, after),
        'Migration changes to manifest scripts, runtime settings or unsupported dependency overrides require separate review.');
    }
  }
  const cores = directCores(proposed);
  requireCondition(cores.length === 1 && ['dependencies', 'devDependencies'].includes(cores[0].field) &&
    cores[0].packageName === migration.packageName && cores[0].version === migration.version,
    'The reviewed migration must pin exactly one official TinaCMS core directly to the selected stable v4 version.');
}

function coreMajor(lock, name) {
  const entry = lock?.packages?.[`node_modules/${name}`];
  if (!entry) return undefined;
  const version = entry.version;
  requireCondition(typeof version === 'string' && /^\d{1,9}\.\d{1,9}\.\d{1,9}(?:[-+][A-Za-z0-9.-]+)?$/.test(version),
    'The resolved TinaCMS core version could not be verified.');
  return Number(version.split('.')[0]);
}

export function verifyRoutineCoreUpdate(previousLock, proposedLock, previousManifest, proposedManifest) {
  requireCondition(isObject(previousLock?.packages) && isObject(proposedLock?.packages),
    'The resolved dependency lockfiles could not be verified.');
  for (const [lock, manifest] of [[previousLock, previousManifest], [proposedLock, proposedManifest]]) {
    if (!manifest) continue;
    for (const direct of directCores(manifest)) {
      requireCondition(coreMajor(lock, direct.packageName) !== undefined &&
        lock.packages['']?.[direct.field]?.[direct.packageName] === direct.version,
        'The direct TinaCMS core declaration does not match the resolved lockfile.');
    }
  }
  for (const name of corePackages) {
    const previous = coreMajor(previousLock, name);
    const proposed = coreMajor(proposedLock, name);
    requireCondition(proposed === undefined || proposed < 4 || previous === proposed,
      'A TinaCMS core major migration requires the explicit reviewed v4 migration staging path.');
  }
}

function isRegistryTarball(value) {
  if (typeof value !== 'string' || !value.startsWith('https://registry.npmjs.org/')) return false;
  try {
    const url = new URL(value);
    return url.origin === 'https://registry.npmjs.org' && !url.username && !url.password && !url.search && !url.hash &&
      url.pathname.endsWith('.tgz');
  } catch {
    return false;
  }
}

function isIntegrity(value) {
  return typeof value === 'string' && /^sha512-[A-Za-z0-9+/]{86}==$/.test(value);
}

const installedPackagePath = /^(?:node_modules\/(?:@[A-Za-z0-9][A-Za-z0-9._-]*\/)?[A-Za-z0-9][A-Za-z0-9._-]*)(?:\/node_modules\/(?:@[A-Za-z0-9][A-Za-z0-9._-]*\/)?[A-Za-z0-9][A-Za-z0-9._-]*)*$/;

export async function verifyOfficialV4Release(migration, fetcher = fetch) {
  verifyMigrationSelection(migration);
  const response = await fetcher('https://registry.npmjs.org/' + encodeURIComponent(migration.packageName) + '/latest', {
    headers: { Accept: 'application/json', 'User-Agent': 'DALAYON-System-Updates' },
    redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  requireCondition(response.ok, 'Could not verify the official stable TinaCMS v4 release. Check npm before retrying.');
  const raw = await response.text();
  requireCondition(raw.length <= 2 * 1024 * 1024, 'Invalid official TinaCMS release metadata.');
  const release = JSON.parse(raw);
  requireCondition(release.name === migration.packageName && release.version === migration.version && isStableV4(release.version) &&
    isRegistryTarball(release.dist?.tarball) && isIntegrity(release.dist?.integrity),
    'The selected exact version is not the verified latest stable official TinaCMS v4 release.');
  return { tarball: release.dist.tarball, integrity: release.dist.integrity };
}

export function verifyMigrationLock(manifest, lock, migration, official) {
  requireCondition(isObject(lock) && lock.lockfileVersion === 3 && isObject(lock.packages) && isObject(lock.packages['']) &&
    lock.name === manifest.name && lock.packages[''].name === manifest.name && lock.version === manifest.version &&
    lock.packages[''].version === manifest.version && directDependencyFields.every(field =>
      isDeepStrictEqual(lock.packages[''][field] ?? {}, manifest[field] ?? {})),
    'The npm lockfile does not match the reviewed package manifest.');
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path) continue;
    requireCondition(installedPackagePath.test(path) && isObject(entry) && !entry.link && typeof entry.version === 'string' &&
      isRegistryTarball(entry.resolved) && isIntegrity(entry.integrity),
      'The migration lockfile must resolve regular npm registry packages with SHA-512 integrity only.');
  }
  const core = lock.packages['node_modules/' + migration.packageName];
  requireCondition(core?.version === migration.version && core.resolved === official.tarball && core.integrity === official.integrity,
    'The selected core is not locked to the exact official stable v4 package.');
}

export function selectLatestQaRun(runs, pr, workflowId, mainSha) {
  requireCondition(Array.isArray(runs), 'GitHub did not return the candidate QA results.');
  const matches = runs.filter(run => run.event === 'pull_request' && run.workflow_id === workflowId &&
    run.head_sha === pr.head.sha && run.head_branch === pr.head.ref && run.head_repository?.full_name === repositoryName &&
    run.pull_requests?.some(link => link.number === pr.number && link.head?.sha === pr.head.sha));
  matches.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id);
  const latest = matches[0];
  requireCondition(latest?.name === 'System Updates QA' && latest.status === 'completed' && latest.conclusion === 'success' &&
    Number.isSafeInteger(latest.id) && Number.isInteger(latest.run_attempt) && latest.run_attempt > 0,
    'The latest System Updates QA pull-request run for this exact head must complete successfully.');
  requireCondition(latest.pull_requests.some(link => link.number === pr.number &&
    link.head.sha === pr.head.sha && link.base?.ref === mainBranch && link.base.sha === mainSha),
    'The successful run tested a different main commit. Refresh the candidate and run QA again.');
  return latest;
}

export function verifyQaJobs(jobs) {
  const job = Array.isArray(jobs) && jobs.find(item => item.name === 'Compatibility and security');
  requireCondition(job && job.conclusion === 'success' && Array.isArray(job.steps) &&
    requiredQaSteps.every(name => job.steps.some(step => step.name === name && step.conclusion === 'success')),
    'The latest candidate QA did not pass every required compatibility and security check.');
}

function createRepositoryApi(token) {
  requireCondition(typeof token === 'string' && token.length > 0, 'The staging workflow is missing its GitHub token.');
  const baseUrl = 'https://api.github.com/repos/' + repositoryName;
  async function request(path, options = {}) {
    const { method = 'GET', body, raw = false, allowMissing = false } = options;
    const response = await fetch(baseUrl + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
    });
    if (allowMissing && response.status === 404) return null;
    requireCondition(response.ok, 'GitHub API request failed: ' + method + ' ' + path + ' (HTTP ' + response.status + ').');
    if (response.status === 204) return null;
    return raw ? response.text() : response.json();
  }
  return { request };
}

async function readRef(api, branch, allowMissing = false) {
  const ref = await api.request('/git/ref/heads/' + branch, { allowMissing });
  if (ref === null && allowMissing) return null;
  requireCondition(ref?.ref === 'refs/heads/' + branch && ref.object?.type === 'commit' && isSha(ref.object.sha),
    'Could not verify the requested branch ref.');
  return ref.object.sha;
}

async function readCommit(api, sha) {
  const commit = await api.request('/git/commits/' + sha);
  requireCondition(commit?.sha === sha && isSha(commit.tree?.sha), 'Could not verify the candidate commit tree.');
  return commit;
}

async function verifyManifestFiles(api, commit, files) {
  const root = await api.request('/git/trees/' + commit.tree.sha);
  requireCondition(root && !root.truncated && Array.isArray(root.tree), 'Could not verify the dependency file types.');
  for (const file of files) {
    let entry;
    if (file === 'tina/tina-lock.json') {
      const directory = root.tree.find(item => item.path === 'tina');
      requireCondition(directory?.type === 'tree' && isSha(directory.sha), 'Invalid Tina schema directory.');
      const subtree = await api.request('/git/trees/' + directory.sha);
      requireCondition(subtree && !subtree.truncated && Array.isArray(subtree.tree), 'Could not verify the Tina schema lock file.');
      entry = subtree.tree.find(item => item.path === 'tina-lock.json');
    } else {
      entry = root.tree.find(item => item.path === file);
    }
    requireCondition(entry?.type === 'blob' && entry.mode === '100644' && isSha(entry.sha),
      'Dependency files must remain regular, non-executable files.');
  }
}

async function readRecursiveTree(api, commit) {
  const result = await api.request('/git/trees/' + commit.tree.sha + '?recursive=1');
  requireCondition(result && !result.truncated && Array.isArray(result.tree), 'Could not verify the complete migration file tree.');
  return result.tree;
}

function verifyRegularPath(tree, path) {
  const entries = tree.filter(item => typeof item.path === 'string' && item.path.toLowerCase() === path.toLowerCase());
  requireCondition(entries.length === 1 && entries[0].path === path && entries[0].type === 'blob' &&
    entries[0].mode === '100644' && isSha(entries[0].sha),
    'Migration files must remain regular, non-executable files without case collisions.');
}

async function verifyMigrationFileTypes(api, commit, mainSha, files) {
  const tree = await readRecursiveTree(api, commit);
  for (const file of files) {
    if (file.status !== 'removed') verifyRegularPath(tree, file.filename);
  }
  const removals = files.filter(file => file.status === 'removed' || file.status === 'renamed');
  if (removals.length) {
    const original = await readRecursiveTree(api, await readCommit(api, mainSha));
    for (const file of removals) verifyRegularPath(original, file.previous_filename ?? file.filename);
  }
}

async function readJsonFile(api, file, sha, maxBytes) {
  const text = await api.request('/contents/' + file + '?ref=' + sha, { raw: true });
  requireCondition(typeof text === 'string' && Buffer.byteLength(text, 'utf8') <= maxBytes, 'Could not read ' + file + '.');
  return JSON.parse(text);
}

const readManifest = (api, sha) => readJsonFile(api, 'package.json', sha, 1024 * 1024);
const readLockfile = (api, sha) => readJsonFile(api, 'package-lock.json', sha, 16 * 1024 * 1024);

async function readLatestQa(api, pr, mainSha) {
  const workflow = await api.request('/actions/workflows/' + qaWorkflow);
  requireCondition(workflow?.name === 'System Updates QA' && workflow.path === '.github/workflows/' + qaWorkflow &&
    Number.isSafeInteger(workflow.id), 'The expected System Updates QA workflow is missing.');
  const results = await api.request('/actions/workflows/' + qaWorkflow + '/runs?event=pull_request&head_sha=' + pr.head.sha + '&per_page=100');
  requireCondition(results?.total_count <= 100, 'Too many candidate QA runs to verify safely.');
  const latest = selectLatestQaRun(results?.workflow_runs, pr, workflow.id, mainSha);
  const jobs = await api.request('/actions/runs/' + latest.id + '/attempts/' + latest.run_attempt + '/jobs?per_page=100');
  verifyQaJobs(jobs?.jobs);
  return latest;
}

async function verifyAdministrators(api, actors) {
  for (const actor of actors) {
    const access = await api.request('/collaborators/' + encodeURIComponent(actor) + '/permission');
    requireCondition(access?.permission === 'admin',
      'Only a DALAYON repository administrator may stage a candidate.');
  }
}

async function verifyCurrentCandidate(api, inputs, mainSha, originalQa) {
  requireCondition(await readRef(api, mainBranch) === mainSha, 'Main advanced during staging. Update the PR and rerun QA.');
  const pr = await api.request('/pulls/' + inputs.number);
  verifyPullRequest(pr, inputs, mainSha);
  const latest = await readLatestQa(api, pr, mainSha);
  requireCondition(latest.id === originalQa.id && latest.run_attempt === originalQa.run_attempt,
    'A newer candidate QA run appeared during staging. Review it before trying again.');
}

export async function stageUpdate(api, inputs, fetcher = fetch) {
  await verifyAdministrators(api, inputs.actors);
  const mainSha = await readRef(api, mainBranch);
  requireCondition(mainSha === inputs.workflowSha, 'Main advanced after dispatch. Run staging from the latest main branch.');
  const pr = await api.request('/pulls/' + inputs.number);
  verifyPullRequest(pr, inputs, mainSha);
  const comparison = await api.request('/compare/' + mainSha + '...' + inputs.headSha + '?per_page=100');
  const migration = inputs.migration;
  const files = verifyComparison(comparison, pr, mainSha, inputs.reviewedTinaLock, Boolean(migration));
  const candidateCommit = await readCommit(api, inputs.headSha);
  const previousManifest = await readManifest(api, mainSha);
  const proposedManifest = await readManifest(api, inputs.headSha);
  let officialRelease;
  if (migration) {
    await verifyMigrationFileTypes(api, candidateCommit, mainSha, files);
    verifyMigrationManifest(previousManifest, proposedManifest, migration);
    officialRelease = await verifyOfficialV4Release(migration, fetcher);
    verifyMigrationLock(proposedManifest, await readLockfile(api, inputs.headSha), migration, officialRelease);
  } else {
    await verifyManifestFiles(api, candidateCommit, files);
    verifyManifest(previousManifest, proposedManifest);
    verifyRoutineCoreUpdate(await readLockfile(api, mainSha), await readLockfile(api, inputs.headSha), previousManifest, proposedManifest);
  }
  const qa = await readLatestQa(api, pr, mainSha);

  const previousStaging = await readRef(api, stagingBranch, true);
  const message = (migration ? 'Stage TinaCMS v4 Migration PR #' : 'Stage System Update PR #') + inputs.number + '\n\nCandidate: ' + inputs.headSha +
    (migration ? '\nReviewed core release: ' + migration.packageName + '@' + migration.version : '') +
    '\nVerified QA run: ' + qa.id + ' (attempt ' + qa.run_attempt + ')\n' +
    stageApprovalReceipt(inputs, migration ? 'tinacms-v4' : 'routine', inputs.headSha);
  let stagedSha;
  let alreadyStaged = false;
  if (previousStaging) {
    const previousCommit = await readCommit(api, previousStaging);
    if (previousCommit.tree.sha === candidateCommit.tree.sha &&
      previousCommit.parents?.some(parent => parent.sha === inputs.headSha) && previousCommit.message === message) {
      // An earlier staging run may have written the branch successfully even
      // before dispatching QA. A different approval run records a new receipt.
      stagedSha = previousStaging;
      alreadyStaged = true;
    }
  }
  if (!alreadyStaged) {
    // Preserve the staging history while building the exact tested candidate
    // tree. A force update, reset or main merge is never required.
    const parents = [...new Set([...(previousStaging ? [previousStaging] : []), inputs.headSha])];
    const commit = await api.request('/git/commits', {
      method: 'POST',
      body: {
        message,
        tree: candidateCommit.tree.sha,
        parents,
      },
    });
    requireCondition(isSha(commit?.sha) && commit.tree?.sha === candidateCommit.tree.sha &&
      isDeepStrictEqual(commit.parents?.map(parent => parent.sha), parents),
      'The staging commit does not match the tested candidate tree and expected history.');
    stagedSha = commit.sha;
  }

  // Recheck mutable state immediately before the only branch write. A
  // non-forced ref update also rejects a concurrent non-ancestor change.
  if (migration) {
    requireCondition(isDeepStrictEqual(await verifyOfficialV4Release(migration, fetcher), officialRelease),
      'Official TinaCMS v4 release metadata changed during staging. Review the release and candidate again.');
  }
  await verifyCurrentCandidate(api, inputs, mainSha, qa);
  requireCondition(await readRef(api, stagingBranch, true) === previousStaging,
    'Another staging update advanced the branch. Review the current stage and try again.');

  if (!previousStaging) {
    await api.request('/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + stagingBranch, sha: stagedSha } });
  } else if (stagedSha !== previousStaging) {
    await api.request('/git/refs/heads/' + stagingBranch, { method: 'PATCH', body: { sha: stagedSha, force: false } });
  }
  requireCondition(await readRef(api, stagingBranch) === stagedSha,
    'The staging branch changed during the ref update. Verify its current state before retrying.');
  console.log('Staged candidate PR #' + inputs.number + ' at ' + stagedSha + '.');

  // GITHUB_TOKEN-generated ref changes normally suppress push-triggered
  // Actions. workflow_dispatch is an exception. QA receives no write
  // credentials and verifies the expected staging SHA before any tests.
  try {
    await api.request('/actions/workflows/' + qaWorkflow + '/dispatches', {
      method: 'POST',
      body: { ref: stagingBranch, inputs: { expected_head_sha: stagedSha } },
    });
  } catch {
    throw new Error('The staging branch was updated to ' + stagedSha +
      ', but QA dispatch failed. Manually run System Updates QA on cms-updates for that exact commit.');
  }
  requireCondition(await readRef(api, mainBranch) === mainSha,
    'The candidate was staged and QA dispatched, but main advanced during staging. Refresh the candidate before release.');
  return { stagedSha, candidateSha: inputs.headSha, qaRun: qa.id, alreadyStaged };
}

export async function runStage(env = process.env) {
  const inputs = readStageInputs(env);
  const result = await stageUpdate(createRepositoryApi(env.GH_TOKEN), inputs);
  const summary = [
    '## System update staged',
    '',
    '- ' + (inputs.migration ? 'Reviewed TinaCMS v4 migration' : 'Dependabot') + ' PR: #' + inputs.number,
    ...(inputs.migration ? ['- Verified core release: ' + inputs.migration.packageName + '@' + inputs.migration.version] : []),
    '- Tested candidate: ' + result.candidateSha,
    '- Candidate QA: https://github.com/' + repositoryName + '/actions/runs/' + result.qaRun,
    '- Staging ref: ' + stagingBranch + ' at ' + result.stagedSha,
    '',
    'Read-only QA was requested for the exact staging commit. Review its successful result and the matching private Netlify deploy before approving release.',
    '',
  ].join('\n');
  console.log(summary);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
  return result;
}
