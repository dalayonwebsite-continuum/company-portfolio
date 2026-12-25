import { appendFileSync } from 'node:fs';

const repository = 'dalayonwebsite-continuum/company-portfolio';
const corePackages = new Set(['tinacms', '@tinacms/tinacms']);
const stableV4 = /^4\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/;
const commitSha = /^[a-f0-9]{40}$/;

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

export function readPrepareInputs(env) {
  requireCondition(env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REF === 'refs/heads/main' &&
    env.GITHUB_REPOSITORY === repository && commitSha.test(env.GITHUB_SHA ?? ''), 'Dispatch from DALAYON main only.');
  requireCondition(corePackages.has(env.V4_CORE_PACKAGE) && stableV4.test(env.EXPECTED_V4_VERSION ?? ''),
    'Select an official TinaCMS core package and its exact stable version 4 release.');
  const actors = [...new Set([env.GITHUB_ACTOR, env.GITHUB_TRIGGERING_ACTOR])];
  requireCondition(actors.every(actor => typeof actor === 'string' && /^[\w.-]+$/.test(actor)),
    'An authenticated repository administrator must prepare the migration.');
  return { packageName: env.V4_CORE_PACKAGE, version: env.EXPECTED_V4_VERSION, workflowSha: env.GITHUB_SHA, actors };
}

export async function readOfficialLatest(name, fetcher = fetch) {
  requireCondition(corePackages.has(name), 'Unsupported TinaCMS core package.');
  const response = await fetcher('https://registry.npmjs.org/' + encodeURIComponent(name) + '/latest', {
    headers: { Accept: 'application/json', 'User-Agent': 'DALAYON-v4-migration' },
    redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
  requireCondition(response.ok, 'No official stable release could be verified. Refresh System Updates.');
  const release = await response.json();
  requireCondition(release?.name === name && stableV4.test(release?.version ?? ''),
    'The registry latest release is not a stable TinaCMS v4 core package.');
  return { name: release.name, version: release.version };
}

function requireRef(ref, branch) {
  requireCondition(ref?.ref === 'refs/heads/' + branch && ref.object?.type === 'commit' && commitSha.test(ref.object.sha ?? ''),
    'Unable to verify the branch reference.');
  return ref.object.sha;
}

export async function prepareMigrationBranch(api, inputs, readRelease = readOfficialLatest) {
  requireCondition(corePackages.has(inputs.packageName) && stableV4.test(inputs.version), 'Invalid v4 release.');
  for (const actor of inputs.actors) {
    const access = await api.request('/collaborators/' + encodeURIComponent(actor) + '/permission');
    requireCondition(access?.permission === 'admin', 'Only a DALAYON repository administrator may prepare migration.');
  }
  const main = requireRef(await api.request('/git/ref/heads/main'), 'main');
  requireCondition(main === inputs.workflowSha, 'Main advanced after dispatch. Prepare from the latest main commit.');
  const release = await readRelease(inputs.packageName);
  requireCondition(release?.name === inputs.packageName && release.version === inputs.version,
    'The official latest release changed. Refresh System Updates and review the new version.');
  const branch = 'cms-migration/v4-' + inputs.version;
  const prior = await api.request('/git/ref/heads/' + branch, { allowMissing: true });
  if (prior) return { state: 'existing', branch, sha: requireRef(prior, branch), release };

  // Recheck main immediately before writing. Never move an existing branch or touch the staging/live refs.
  requireCondition(requireRef(await api.request('/git/ref/heads/main'), 'main') === main,
    'Main advanced during preparation. Run the workflow again.');
  const created = await api.request('/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + branch, sha: main } });
  requireCondition(requireRef(created, branch) === main, 'The new migration branch is not based on the reviewed main commit.');
  return { state: 'created', branch, sha: main, release };
}

function repositoryApi(token) {
  requireCondition(typeof token === 'string' && token.length > 0, 'Missing GitHub workflow token.');
  return {
    async request(path, { method = 'GET', body, allowMissing = false } = {}) {
      const response = await fetch('https://api.github.com/repos/' + repository + path, {
        method, headers: {
          Authorization: 'Bearer ' + token,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'error', signal: AbortSignal.timeout(30_000),
      });
      if (allowMissing && response.status === 404) return null;
      requireCondition(response.ok, 'GitHub preparation request failed: HTTP ' + response.status + '.');
      return response.json();
    },
  };
}

export async function runPrepare(env = process.env) {
  const result = await prepareMigrationBranch(repositoryApi(env.GH_TOKEN), readPrepareInputs(env));
  const summary = [
    '## TinaCMS v4 migration preparation', '',
    `Official release: ${result.release.name} ${result.release.version}`,
    `Migration branch: [${result.branch}](https://github.com/${repository}/tree/${result.branch})`,
    `Baseline commit: ${result.sha}`,
    result.state === 'created' ? 'A migration branch was created from main.' : 'The existing migration branch was preserved.',
    '', 'Use the official release migration guide and adapt the DALAYON editor before opening a reviewed PR.',
    'Run the full compatibility checks and use the reviewed v4 staging workflow only after they pass.',
    'Preparation does not install dependencies, merge main or publish a deploy.', '',
  ].join('\n');
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
  console.log(summary);
  return result;
}
