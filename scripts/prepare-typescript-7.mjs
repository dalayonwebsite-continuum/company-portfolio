import { appendFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { readTypeScriptMigrationObservation } from './typescript-migration-observation.mjs';

const repository = 'dalayonwebsite-continuum/company-portfolio';
const stableVersion = /^7\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/;
const shaPattern = /^[a-f0-9]{40}$/;
const receiptMarker = 'DALAYON_TYPESCRIPT7_PREPARATION_V1: ';
const validId = value => Number.isSafeInteger(value) && value > 0;
const isSha = value => typeof value === 'string' && shaPattern.test(value);

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

export function readPrepareInputs(env) {
  requireCondition(env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REF === 'refs/heads/main' &&
    env.GITHUB_REPOSITORY === repository && isSha(env.GITHUB_SHA), 'Dispatch from DALAYON main only.');
  requireCondition(stableVersion.test(env.EXPECTED_TYPESCRIPT_VERSION ?? '') && env.CONFIRM_PREPARATION === 'true',
    'Select the exact official stable TypeScript 7 release and explicitly confirm migration preparation.');
  const actors = [...new Set([env.GITHUB_ACTOR, env.GITHUB_TRIGGERING_ACTOR])];
  requireCondition(actors.every(actor => typeof actor === 'string' && /^[\w.-]+$/.test(actor)),
    'An authenticated repository administrator must prepare migration.');
  const runId = Number(env.GITHUB_RUN_ID);
  const runAttempt = Number(env.GITHUB_RUN_ATTEMPT);
  requireCondition(validId(runId) && validId(runAttempt), 'Invalid preparation workflow identity.');
  return { version: env.EXPECTED_TYPESCRIPT_VERSION, workflowSha: env.GITHUB_SHA, actors, runId, runAttempt };
}

export async function readOfficialTypeScriptLatest(version, fetcher = fetch) {
  requireCondition(typeof version === 'string' && stableVersion.test(version), 'Select an exact stable TypeScript 7 release.');
  const response = await fetcher('https://registry.npmjs.org/typescript/latest', {
    headers: { Accept: 'application/json', 'User-Agent': 'DALAYON-System-Updates' },
    redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  requireCondition(response.ok, 'Could not verify the official stable TypeScript release. Refresh System Updates.');
  const raw = await response.text();
  requireCondition(raw.length <= 2 * 1024 * 1024, 'Invalid TypeScript registry response.');
  const release = JSON.parse(raw);
  requireCondition(release.name === 'typescript' && release.version === version &&
    release.dist?.tarball === `https://registry.npmjs.org/typescript/-/typescript-${version}.tgz` &&
    typeof release.dist?.integrity === 'string' && /^sha512-[A-Za-z0-9+/]{86}==$/.test(release.dist.integrity),
    'The selected version is not the verified latest stable official TypeScript 7 release.');
  return { version, tarball: release.dist.tarball, integrity: release.dist.integrity };
}

async function readRef(api, branch, allowMissing = false) {
  const ref = await api.request('/git/ref/heads/' + branch, { allowMissing });
  if (ref === null && allowMissing) return null;
  requireCondition(ref?.ref === 'refs/heads/' + branch && ref.object?.type === 'commit' && isSha(ref.object.sha),
    'Could not verify the requested branch reference.');
  return ref.object.sha;
}

async function readCommit(api, sha) {
  const commit = await api.request('/git/commits/' + sha);
  requireCondition(commit?.sha === sha && isSha(commit.tree?.sha) && Array.isArray(commit.parents) &&
    commit.parents.every(parent => isSha(parent.sha)) && typeof commit.message === 'string', 'Could not verify the preparation commit.');
  return commit;
}

async function readExistingPreparation(api, main, tip, base, inputs, official) {
  const compare = await api.request('/compare/' + main + '...' + tip + '?per_page=100');
  requireCondition(compare?.status === 'ahead' && compare.behind_by === 0 && compare.base_commit?.sha === main &&
    compare.merge_base_commit?.sha === main && Number.isInteger(compare.total_commits) && compare.total_commits > 0 &&
    compare.total_commits <= 100 && compare.commits?.length === compare.total_commits && isSha(compare.commits[0]?.sha),
    'The existing migration branch does not have the verified current-main baseline. Preserve it for manual review.');
  const initial = await readCommit(api, compare.commits[0].sha);
  const lines = initial.message.split('\n').filter(line => line.startsWith(receiptMarker));
  requireCondition(initial.tree.sha === base.tree.sha && isDeepStrictEqual(initial.parents.map(parent => parent.sha), [main]) &&
    lines.length === 1 && lines[0].length < 8192, 'Could not verify the existing migration preparation receipt.');
  const receipt = JSON.parse(lines[0].slice(receiptMarker.length));
  requireCondition(receipt?.mainSha === main && receipt.version === inputs.version && receipt.tarball === official.tarball &&
    receipt.integrity === official.integrity && validId(receipt.runId) && validId(receipt.runAttempt),
    'The existing migration branch was prepared for different release evidence. Preserve it for manual review.');
  return initial.sha;
}

async function readLock(api, sha) {
  const raw = await api.request('/contents/package-lock.json?ref=' + sha, { raw: true });
  requireCondition(typeof raw === 'string' && Buffer.byteLength(raw, 'utf8') <= 16 * 1024 * 1024, 'Could not verify the trusted lockfile.');
  const lock = JSON.parse(raw);
  requireCondition(lock?.lockfileVersion === 3 && lock.packages?.['node_modules/typescript'] &&
    typeof lock.packages['node_modules/typescript'].version === 'string' &&
    Number(lock.packages['node_modules/typescript'].version.split('.')[0]) < 7,
    'This preparation path requires a pre-v7 TypeScript baseline.');
  return lock;
}

export async function prepareMigrationBranch(api, inputs, readObservation, readRelease = readOfficialTypeScriptLatest) {
  requireCondition(stableVersion.test(inputs.version) && isSha(inputs.workflowSha) && validId(inputs.runId) &&
    validId(inputs.runAttempt), 'Invalid TypeScript migration dispatch.');
  for (const actor of inputs.actors) {
    const access = await api.request('/collaborators/' + encodeURIComponent(actor) + '/permission');
    requireCondition(access?.permission === 'admin', 'Only a DALAYON repository administrator may prepare migration.');
  }
  const main = await readRef(api, 'main');
  requireCondition(main === inputs.workflowSha, 'Main advanced after dispatch. Prepare from the latest main commit.');
  const lock = await readLock(api, main);
  const official = await readRelease(inputs.version);
  const observation = await readObservation(lock, inputs.version);
  requireCondition(observation?.target === inputs.version, 'The compatibility observation did not verify the selected exact version.');
  if (observation.prepareAllowed !== true || observation.state !== 'review') return { state: 'waiting', observation, version: inputs.version };
  requireCondition(typeof observation.revision === 'string' && /^[a-f0-9]{64}$/.test(observation.revision),
    'Missing verified toolchain evidence.');
  const branch = 'cms-migration/typescript-7-' + inputs.version + '-' + main;
  const base = await readCommit(api, main);
  const prior = await readRef(api, branch, true);
  if (prior) {
    const preparedSha = await readExistingPreparation(api, main, prior, base, inputs, official);
    return { state: 'existing', branch, sha: preparedSha, branchHead: prior, version: inputs.version, observation };
  }
  // Preparation records metadata in an empty commit. It never installs or
  // executes package code under write credentials.
  const receipt = { mainSha: main, version: official.version, tarball: official.tarball, integrity: official.integrity,
    observationRevision: observation.revision, runId: inputs.runId, runAttempt: inputs.runAttempt };
  const message = 'Prepare TypeScript 7 migration review\n\n' + receiptMarker + JSON.stringify(receipt);
  const commit = await api.request('/git/commits', { method: 'POST', body: { message, tree: base.tree.sha, parents: [main] } });
  requireCondition(isSha(commit?.sha) && commit.tree?.sha === base.tree.sha &&
    isDeepStrictEqual(commit.parents?.map(parent => parent.sha), [main]), 'Could not verify the empty preparation commit.');
  requireCondition(await readRef(api, 'main') === main && await readRef(api, branch, true) === null,
    'Main or the migration branch changed before preparation. Start again from current main.');
  const created = await api.request('/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + branch, sha: commit.sha } });
  requireCondition(created?.ref === 'refs/heads/' + branch && created.object?.sha === commit.sha &&
    created.object.type === 'commit' && await readRef(api, branch) === commit.sha,
    'Could not verify the new migration branch.');
  return { state: 'created', branch, sha: commit.sha, branchHead: commit.sha, version: inputs.version, observation };
}

function repositoryApi(token) {
  requireCondition(typeof token === 'string' && token.length > 0, 'Missing GitHub workflow token.');
  return { async request(path, { method = 'GET', body, raw = false, allowMissing = false } = {}) {
    const response = await fetch('https://api.github.com/repos/' + repository + path, {
      method, headers: { Authorization: 'Bearer ' + token, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined, redirect: 'error', signal: AbortSignal.timeout(30000),
    });
    if (allowMissing && response.status === 404) return null;
    requireCondition(response.ok, 'GitHub preparation request failed: HTTP ' + response.status + '.');
    return raw ? response.text() : response.json();
  } };
}

export async function runPrepare(env = process.env) {
  const result = await prepareMigrationBranch(repositoryApi(env.GH_TOKEN), readPrepareInputs(env),
    (lock, target) => readTypeScriptMigrationObservation(lock, target, env.GH_TOKEN));
  const summary = ['## TypeScript 7 migration preparation', '',
    `Official stable release: ${result.version}`, `Toolchain review status: ${result.observation.state}.`,
    result.observation.guidance, '', ...result.observation.blockers.map(blocker => `- ${blocker}`), '',
    ...(result.state === 'waiting' ? ['Waiting for upstream compatibility. No migration branch was written.'] : [
      `Migration branch: [${result.branch}](https://github.com/${repository}/tree/${result.branch})`,
      `Preparation commit: ${result.sha}`,
      result.state === 'created' ? 'Created a review-only branch with an empty preparation receipt.' : 'Preserved the existing review branch.',
      'Review and pin the coordinated official toolchain packages, then open a human-authored PR targeting current main.',
      'Full secret-free QA and the explicit TypeScript 7 private staging approval workflow are required.',
    ]), '', 'Preparation never installs dependencies, changes main or publishes the website.', ''].join('\n');
  console.log(summary);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
  return result;
}
