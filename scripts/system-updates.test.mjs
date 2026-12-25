import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const bundle = async entry => {
  const result = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'esm' });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
};
const { loadSystemUpdateStatus } = await bundle('src/editor/system-updates.ts');
const { systemUpdateBuildFromLock, systemUpdatePackages } = await bundle('src/lib/system-updates.ts');

const candidateSha = 'a'.repeat(40);
const previousSha = 'b'.repeat(40);
const stagingSha = 'c'.repeat(40);
const snapshot = {
  versions: Object.fromEntries(systemUpdatePackages.map(pkg => [pkg.name, ['1.0.0']])),
  zodVersions: ['3.25.76', '4.6.7'],
};

function pull(number, { sha = candidateSha, branch = 'dependabot/npm_and_yarn/tinacms-abc', title = 'Bump the tinacms group', state = 'open', mergedAt = null, login = 'dependabot[bot]', baseSha = previousSha } = {}) {
  return { number, title, state, merged_at: mergedAt, updated_at: '2026-12-25T00:00:00Z', user: { login }, head: { sha, ref: branch, repo: { full_name: 'dalayonwebsite-continuum/company-portfolio' } }, base: { ref: 'main', sha: baseSha, repo: { full_name: 'dalayonwebsite-continuum/company-portfolio' } } };
}

function run(id, sha, branch, event, conclusion = 'success', baseSha = previousSha) {
  return { id, name: 'System Updates QA', head_repository: { full_name: 'dalayonwebsite-continuum/company-portfolio' }, head_sha: sha, head_branch: branch, event, status: 'completed', conclusion,
    pull_requests: event === 'pull_request' ? [{ number: 1, head: { sha }, base: { ref: 'main', sha: baseSha } }] : [],
    created_at: '2026-12-25T00:00:00Z', updated_at: '2026-12-25T00:10:00Z' };
}

const ok = data => new Response(JSON.stringify(data), { status: 200 });
const absent = () => new Response('Not found', { status: 404 });

function fakeFetch({ branch = true, pullRuns = [], stagingRun, netlifySha, pulls = [], failedRegistry = false, failedGithub = false, latest = '1.0.0', behindBy = 0, candidateBehind = 0, mainAvailable = true } = {}) {
  return async raw => {
    const url = new URL(raw);
    const path = url.pathname;
    if (url.host === 'registry.npmjs.org') {
      const name = decodeURIComponent(path.replace(/^\//, '').replace(/\/latest$/, ''));
      if (failedRegistry && name === 'tinacms') return new Response('', { status: 503 });
      return ok({ name, version: name === 'tinacms' ? latest : '1.0.0' });
    }
    assert.equal(url.host, 'api.github.com');
    if (failedGithub) return new Response('', { status: 403 });
    if (path.endsWith('/pulls')) return ok(pulls);
    if (path.endsWith('/branches/cms-updates')) return branch ? ok({ name: 'cms-updates', commit: { sha: stagingSha } }) : absent();
    if (path.endsWith('/branches/main')) return mainAvailable ? ok({ name: 'main', commit: { sha: previousSha } }) : absent();
    if (path.includes('/compare/main...')) return behindBy === null ? absent() : ok({ base_commit: { sha: previousSha }, behind_by: behindBy });
    if (path.includes(`/compare/${previousSha}...`)) return candidateBehind === null ? absent() : ok({ status: candidateBehind ? 'diverged' : 'ahead', base_commit: { sha: previousSha }, merge_base_commit: { sha: candidateBehind ? stagingSha : previousSha }, behind_by: candidateBehind, ahead_by: 1 });
    if (path.endsWith('/system-updates.yml/runs')) return ok({ workflow_runs: url.searchParams.has('branch') ? (stagingRun ? [stagingRun] : []) : pullRuns });
    if (path.endsWith('/check-runs')) return ok({ check_runs: netlifySha ? [{ head_sha: netlifySha, app: { slug: 'netlify' }, name: 'netlify/dalayon-website-continuum/branch-deploy', status: 'completed', conclusion: 'success' }] : [] });
    if (path.endsWith('/status')) return ok({ sha: stagingSha, statuses: [] });
    if (path.endsWith('/deployments')) return ok([]);
    assert.fail(`Unexpected request: ${url.pathname}`);
  };
}

test('build snapshot uses locked package copies and excludes unrelated lock entries', () => {
  const build = systemUpdateBuildFromLock({ packages: {
    'node_modules/tinacms': { version: '3.15.4' },
    'node_modules/@tinacms/cli/node_modules/tinacms': { version: '3.14.0' },
    'node_modules/zod': { version: '4.6.7' },
    'node_modules/tinacms/node_modules/zod': { version: '3.25.76' },
    'node_modules/@tinacms/cli/node_modules/zod': { version: '3.25.76' },
    'node_modules/other': { version: '9.99.0' },
  } }, { branch: 'cms-updates', commit: stagingSha, context: 'branch-deploy' });
  assert.deepEqual(build.versions.tinacms, ['3.14.0', '3.15.4']);
  assert.deepEqual(build.zodVersions, ['3.25.76', '4.6.7']);
  assert.equal(build.versions.other, undefined);
  assert.equal(build.commit, stagingSha);
});

test('matches real candidate checks by SHA, shows update history, and verifies matching staging deploy', async () => {
  const status = await loadSystemUpdateStatus(snapshot, fakeFetch({
    latest: '1.1.0',
    pulls: [pull(1), pull(2, { branch: 'feature', login: 'person', title: 'A content change' }), pull(3, { state: 'closed', mergedAt: '2026-12-20T00:00:00Z' })],
    pullRuns: [run(101, candidateSha, 'dependabot/npm_and_yarn/tinacms-abc', 'pull_request')],
    stagingRun: run(102, stagingSha, 'cms-updates', 'push'), netlifySha: stagingSha,
  }));
  assert.equal(status.packages.find(pkg => pkg.name === 'tinacms').state, 'available');
  assert.equal(status.openRequests.length, 1);
  assert.equal(status.openRequests[0].qa.state, 'passed');
  assert.equal(status.history[0].state, 'merged');
  assert.equal(status.staging.preview, 'verified');
  assert.equal(status.staging.mainFreshness, 'current');
  assert.deepEqual(status.affectedZodVersions, ['3.25.76']);
});

test('all same-repository npm Dependabot updates are included, while Actions and unrelated updates are excluded', async () => {
  const status = await loadSystemUpdateStatus(snapshot, fakeFetch({ pulls: [
    pull(6, { branch: 'dependabot/npm_and_yarn/astro-abc', title: 'Bump the astro group' }),
    pull(7, { branch: 'dependabot/npm_and_yarn/compatible-dependencies-abc', title: 'Bump compatible dependencies' }),
    pull(8, { branch: 'dependabot/npm_and_yarn/typescript-6.0.4', title: 'Bump TypeScript' }),
    pull(9, { branch: 'dependabot/github_actions/actions-abc', title: 'Bump GitHub Actions' }),
    pull(10, { branch: 'dependabot/npm_and_yarn/astro-old', title: 'Bump Astro', state: 'closed', mergedAt: '2026-12-20T00:00:00Z' }),
    pull(11, { branch: 'dependabot/github_actions/actions-old', title: 'Bump Actions', state: 'closed' }),
    pull(12, { branch: 'cms-updates', title: 'Review staged update', login: 'person' }),
    { ...pull(13), head: { ...pull(13).head, repo: { full_name: 'unrelated/fork' } } },
  ], branch: false }));
  assert.deepEqual(status.openRequests.map(pr => pr.number), [6, 7, 8, 12]);
  assert.ok(status.openRequests.slice(0, 3).every(pr => pr.stageEligible));
  assert.equal(status.openRequests[3].stageEligible, false);
  assert.deepEqual(status.history.map(pr => pr.number), [10]);
});

test('earlier candidate or deploy status never verifies the new head', async () => {
  const status = await loadSystemUpdateStatus(snapshot, fakeFetch({ pulls: [pull(1)],
    pullRuns: [run(101, previousSha, 'dependabot/npm_and_yarn/tinacms-abc', 'pull_request')],
    stagingRun: run(102, stagingSha, 'cms-updates', 'push'), netlifySha: previousSha }));
  assert.equal(status.openRequests[0].qa.state, 'not-run');
  assert.equal(status.staging.qa.state, 'passed');
  assert.equal(status.staging.preview, 'unverified');
  assert.match(status.staging.url, /cms-updates--/);
});

test('a successful QA run against an old main base, or stale candidate ancestry, needs refresh', async () => {
  const branch = 'dependabot/npm_and_yarn/tinacms-abc';
  const staleRun = await loadSystemUpdateStatus(snapshot, fakeFetch({ branch: false, pulls: [pull(1)],
    pullRuns: [run(101, candidateSha, branch, 'pull_request', 'success', stagingSha)] }));
  assert.equal(staleRun.openRequests[0].qa.state, 'stale');
  assert.match(staleRun.openRequests[0].qa.reason, /older main/);
  const stalePull = await loadSystemUpdateStatus(snapshot, fakeFetch({ branch: false, pulls: [pull(1, { baseSha: stagingSha })],
    pullRuns: [run(102, candidateSha, branch, 'pull_request')] }));
  assert.equal(stalePull.openRequests[0].qa.state, 'stale');
  const staleAncestry = await loadSystemUpdateStatus(snapshot, fakeFetch({ branch: false, pulls: [pull(1)],
    pullRuns: [run(103, candidateSha, branch, 'pull_request')], candidateBehind: 1 }));
  assert.equal(staleAncestry.openRequests[0].qa.state, 'stale');
  assert.match(staleAncestry.openRequests[0].qa.reason, /does not contain current main/);
});

test('unknown current main, run base association or candidate ancestry does not pass QA verification', async () => {
  const branch = 'dependabot/npm_and_yarn/tinacms-abc';
  const runs = [run(101, candidateSha, branch, 'pull_request')];
  const unknownMain = await loadSystemUpdateStatus(snapshot, fakeFetch({ branch: false, pulls: [pull(1)], pullRuns: runs, mainAvailable: false }));
  assert.equal(unknownMain.openRequests[0].qa.state, 'unknown');
  const unknownRun = await loadSystemUpdateStatus(snapshot, fakeFetch({ branch: false, pulls: [pull(1)], pullRuns: [{ ...runs[0], pull_requests: [] }] }));
  assert.equal(unknownRun.openRequests[0].qa.state, 'unknown');
  const unknownAncestry = await loadSystemUpdateStatus(snapshot, fakeFetch({ branch: false, pulls: [pull(1)], pullRuns: runs, candidateBehind: null }));
  assert.equal(unknownAncestry.openRequests[0].qa.state, 'unknown');
});

test('a failed QA run blocks verification even on the exact staging commit', async () => {
  const build = { ...snapshot, commit: stagingSha, branch: 'cms-updates', context: 'branch-deploy' };
  const status = await loadSystemUpdateStatus(build, fakeFetch({ stagingRun: run(102, stagingSha, 'cms-updates', 'push', 'failure'), netlifySha: stagingSha }));
  assert.equal(status.staging.qa.state, 'failed');
  assert.equal(status.staging.preview, 'unverified');
  const passing = await loadSystemUpdateStatus(build, fakeFetch({ stagingRun: run(103, stagingSha, 'cms-updates', 'push') }));
  assert.equal(passing.staging.preview, 'verified');
});

test('main freshness is independent of verified staging compatibility, and missing confirmation stays unknown', async () => {
  const build = { ...snapshot, commit: stagingSha, branch: 'cms-updates', context: 'branch-deploy' };
  const behind = await loadSystemUpdateStatus(build, fakeFetch({ stagingRun: run(102, stagingSha, 'cms-updates', 'push'), behindBy: 2 }));
  assert.equal(behind.staging.preview, 'verified');
  assert.equal(behind.staging.mainFreshness, 'behind');
  assert.equal(behind.staging.mainSha, previousSha);
  const unknown = await loadSystemUpdateStatus(build, fakeFetch({ stagingRun: run(102, stagingSha, 'cms-updates', 'push'), behindBy: null }));
  assert.equal(unknown.staging.preview, 'verified');
  assert.equal(unknown.staging.mainFreshness, 'unknown');
  assert.equal(unknown.staging.mainSha, undefined);
});

test('registry and GitHub outages remain unknown, while an unrelated prerelease is excluded', async () => {
  const unavailable = await loadSystemUpdateStatus(snapshot, fakeFetch({ failedGithub: true, failedRegistry: true }));
  assert.equal(unavailable.githubState, 'unavailable');
  assert.equal(unavailable.staging.state, 'unavailable');
  assert.equal(unavailable.packages.find(pkg => pkg.name === 'tinacms').state, 'unknown');
  const noBranch = await loadSystemUpdateStatus(snapshot, fakeFetch({ branch: false, latest: '2.0.0-beta.1' }));
  assert.equal(noBranch.staging.state, 'missing');
  assert.equal(noBranch.staging.url, undefined);
  assert.equal(noBranch.packages.find(pkg => pkg.name === 'tinacms').state, 'unknown');
});
