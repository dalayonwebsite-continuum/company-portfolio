import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const bundle = async entry => {
  const result = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'esm' });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
};
const { loadSystemUpdateStatus, loadSystemUpdateBatchStatus } = await bundle('src/editor/system-updates.ts');
const { systemUpdateBuildFromLock, systemUpdatePackages } = await bundle('src/lib/system-updates.ts');
const { evaluateTinaV4ReleaseStatus, checkTinaV4Release } = await bundle('src/lib/tinacms-v4.ts');

const candidateSha = 'a'.repeat(40);
const previousSha = 'b'.repeat(40);
const stagingSha = 'c'.repeat(40);
const snapshot = {
  versions: Object.fromEntries(systemUpdatePackages.map(pkg => [pkg.name, ['1.0.0']])),
  zodVersions: ['3.25.76', '4.6.7'],
};

function pull(number, { sha = candidateSha, branch = 'dependabot/npm_and_yarn/tinacms-abc', title = 'Bump the tinacms group', state = 'open', mergedAt = null, login = 'dependabot[bot]', baseSha = previousSha, draft = false } = {}) {
  return { number, title, state, draft, merged_at: mergedAt, updated_at: '2026-12-25T00:00:00Z', user: { login, type: login.endsWith('[bot]') ? 'Bot' : 'User' }, head: { sha, ref: branch, repo: { full_name: 'dalayonwebsite-continuum/company-portfolio' } }, base: { ref: 'main', sha: baseSha, repo: { full_name: 'dalayonwebsite-continuum/company-portfolio' } } };
}

function run(id, sha, branch, event, conclusion = 'success', baseSha = previousSha) {
  return { id, name: 'System Updates QA', head_repository: { full_name: 'dalayonwebsite-continuum/company-portfolio' }, head_sha: sha, head_branch: branch, event, status: 'completed', conclusion,
    pull_requests: event === 'pull_request' ? [{ number: 1, head: { sha }, base: { ref: 'main', sha: baseSha } }] : [],
    created_at: '2026-12-25T00:00:00Z', updated_at: '2026-12-25T00:10:00Z' };
}

const ok = data => new Response(JSON.stringify(data), { status: 200 });
const absent = () => new Response('Not found', { status: 404 });

function fakeFetch({ branch = true, pullRuns = [], stagingRun, netlifySha, pulls = [], failedRegistry = false, failedGithub = false, latest = '1.0.0', scopedLatest = null, scopedUnavailable = false, checkerLatest, behindBy = 0, candidateBehind = 0, mainAvailable = true, manifests = {} } = {}) {
  return async raw => {
    const url = new URL(raw);
    const path = url.pathname;
    if (url.host === 'registry.npmjs.org') {
      const name = decodeURIComponent(path.replace(/^\//, '').replace(/\/latest$/, ''));
      if (failedRegistry && name === 'tinacms') return new Response('', { status: 503 });
      if (name === '@tinacms/tinacms') {
        if (scopedUnavailable) return new Response('', { status: 503 });
        return scopedLatest ? ok({ name, version: scopedLatest }) : absent();
      }
      if (name === '@astrojs/check') return checkerLatest ? ok(checkerLatest) : new Response('', { status: 503 });
      return ok({ name, version: name === 'tinacms' ? latest : '1.0.0' });
    }
    assert.equal(url.host, 'api.github.com');
    if (failedGithub) return new Response('', { status: 403 });
    if (path.endsWith('/pulls')) return ok(pulls);
    if (path.endsWith('/actions/runs')) return ok({ workflow_runs: [] });
    if (path.endsWith('/branches/cms-updates')) return branch ? ok({ name: 'cms-updates', commit: { sha: stagingSha } }) : absent();
    if (path.endsWith('/branches/main')) return mainAvailable ? ok({ name: 'main', commit: { sha: previousSha } }) : absent();
    if (path.endsWith('/branches/cms-update-all')) return absent();
    if (path.endsWith('/update-all.yml/runs')) return ok({ total_count: 0, workflow_runs: [] });
    if (path.endsWith(`/commits/${stagingSha}`)) return absent();
    if (path.endsWith('/contents/package.json')) {
      const manifest = manifests[url.searchParams.get('ref')];
      if (!manifest) return absent();
      const data = Buffer.from(JSON.stringify(manifest));
      return ok({ type: 'file', path: 'package.json', encoding: 'base64', size: data.length, content: data.toString('base64') });
    }
    if (path.includes('/compare/main...')) return behindBy === null ? absent() : ok({ base_commit: { sha: previousSha }, behind_by: behindBy });
    if (path.includes(`/compare/${previousSha}...`)) return candidateBehind === null ? absent() : ok({ status: candidateBehind ? 'diverged' : 'ahead', base_commit: { sha: previousSha }, merge_base_commit: { sha: candidateBehind ? stagingSha : previousSha }, behind_by: candidateBehind, ahead_by: 1 });
    if (path.endsWith('/system-updates.yml/runs')) return ok({ workflow_runs: url.searchParams.has('branch') ? (stagingRun ? [stagingRun] : []) : pullRuns });
    if (path.endsWith('/check-runs')) return ok({ check_runs: netlifySha ? [{ head_sha: netlifySha, app: { slug: 'netlify' }, name: 'netlify/dalayon-website-continuum/branch-deploy', status: 'completed', conclusion: 'success' }] : [] });
    if (path.endsWith('/status')) return ok({ sha: stagingSha, statuses: [] });
    if (path.endsWith('/deployments')) return ok([]);
    assert.fail(`Unexpected request: ${url.pathname}`);
  };
}

const batchSha = 'd'.repeat(40);
const batchTree = 'e'.repeat(40);
const batchRunId = 701;
const proposed = pull(1);
const excludedProposal = pull(2, { sha: stagingSha, branch: 'dependabot/github_actions/actions-abc', title: 'Update GitHub Actions' });
const batchEntry = proposal => ({ number: proposal.number, sha: proposal.head.sha, title: proposal.title });
const preparedReport = { version: 1, runId: batchRunId, runAttempt: 1, mainSha: previousSha,
  included: [{ ...batchEntry(proposed), qaRunId: 101, qaAttempt: 1, ancestorSha: previousSha, reapplied: false }], blocked: [],
  excluded: [{ ...batchEntry(excludedProposal), reason: 'GitHub Actions requires separate review.' }] };
const preparationRun = { ...run(batchRunId, previousSha, 'main', 'workflow_dispatch'), name: 'Update All - Prepare', run_attempt: 1 };
const combinedRun = { ...run(702, batchSha, 'cms-update-all', 'workflow_dispatch'), run_attempt: 1 };
const requiredBatchSteps = ['Verify checked-out revision', 'Install locked dependencies', 'Test the security policy', 'Test the staging policy',
  'Evaluate production and development advisories', 'Install Chromium for browser checks', 'Run isolated update compatibility tests'];
const batchJobs = [{ name: 'Compatibility and security', conclusion: 'success', steps: requiredBatchSteps.map(name => ({ name, conclusion: 'success' })) }];
function batchFixture({ report = preparedReport, preparation = [preparationRun], qa = [combinedRun], current = previousSha,
  open = [proposed, excludedProposal], parents = [{ sha: previousSha }], candidate = true, stage = { state: 'missing' }, stageCommit, jobs = batchJobs } = {}) {
  const result = data => ({ state: 'ok', data });
  const read = async raw => {
    const url = new URL(raw);
    if (url.pathname.endsWith('/update-all.yml/runs')) return result({ total_count: preparation.length, workflow_runs: preparation });
    if (url.pathname.endsWith('/branches/cms-update-all')) return candidate ? result({ name: 'cms-update-all', commit: { sha: batchSha } }) : { state: 'missing' };
    if (url.pathname.endsWith(`/commits/${batchSha}`)) return result({ sha: batchSha, parents,
      commit: { message: `Prepare Update All candidate\n\nUpdate-All: ${JSON.stringify(report)}`, tree: { sha: batchTree } } });
    if (stageCommit && url.pathname.endsWith(`/commits/${stage.sha}`)) return result(stageCommit);
    if (url.pathname.endsWith('/system-updates.yml/runs')) {
      assert.equal(url.searchParams.get('event'), 'workflow_dispatch');
      assert.equal(url.searchParams.get('head_sha'), batchSha);
      return result({ total_count: qa.length, workflow_runs: qa });
    }
    if (url.pathname.endsWith('/actions/runs/702/attempts/1/jobs')) return result({ jobs });
    assert.fail(`Unexpected batch request: ${url.pathname}`);
  };
  return loadSystemUpdateBatchStatus(current, result(open), stage, read);
}

test('Update All waits for a matching exact combined run and exposes only the included approval scope', async () => {
  const ready = await batchFixture();
  assert.equal(ready.state, 'ready');
  assert.equal(ready.sha, batchSha);
  assert.equal(ready.qa.state, 'passed');
  assert.deepEqual(ready.report.included, preparedReport.included);
  assert.deepEqual(ready.report.excluded, preparedReport.excluded);
  assert.equal((await batchFixture({ preparation: [], candidate: false })).state, 'not-run');
  assert.equal((await batchFixture({ preparation: [{ ...preparationRun, status: 'in_progress' }] })).state, 'preparing');
  assert.equal((await batchFixture({ qa: [] })).state, 'awaiting-tests');
  assert.equal((await batchFixture({ qa: [{ ...combinedRun, status: 'in_progress' }] })).state, 'testing');
  assert.equal((await batchFixture({ qa: [{ ...combinedRun, conclusion: 'failure' }] })).state, 'failed');
  assert.equal((await batchFixture({ qa: [{ ...combinedRun, head_sha: stagingSha }] })).state, 'awaiting-tests');
  assert.equal((await batchFixture({ jobs: [{ ...batchJobs[0], steps: batchJobs[0].steps.slice(0, -1) }] })).state, 'unverified');
});

test('Update All blockers prevent approval even after combined QA passes and report-only checks distinguish no updates', async () => {
  const blocked = await batchFixture({ report: { ...preparedReport, blocked: [{ ...batchEntry(excludedProposal), reason: 'Resolve a conflict.' }], excluded: [] } });
  assert.equal(blocked.state, 'blocked');
  assert.equal(blocked.qa.state, 'passed');
  const noUpdates = await batchFixture({ report: { ...preparedReport, included: [] }, open: [excludedProposal] });
  assert.equal(noUpdates.state, 'no-updates');
});

test('Update All approval status fails closed for stale candidates, new open requests, and mismatched reports', async () => {
  assert.equal((await batchFixture({ current: stagingSha })).state, 'stale');
  assert.equal((await batchFixture({ open: [pull(1, { sha: stagingSha }), excludedProposal] })).state, 'stale');
  assert.equal((await batchFixture({ open: [proposed, excludedProposal, pull(3)] })).state, 'stale');
  assert.equal((await batchFixture({ report: { ...preparedReport, runId: batchRunId - 1 } })).state, 'unverified');
  assert.equal((await batchFixture({ report: { ...preparedReport, runAttempt: 2 } })).state, 'unverified');
  assert.equal((await batchFixture({ parents: [{ sha: stagingSha }] })).state, 'unverified');
  assert.equal((await batchFixture({ preparation: [{ ...preparationRun, id: batchRunId + 1, conclusion: 'failure' }, preparationRun] })).state, 'failed');
});

test('Update All recognizes approval on exact-tree staging history and rejects unrelated staging', async () => {
  const stage = { state: 'available', sha: stagingSha, mainFreshness: 'current' };
  const stageCommit = { sha: stagingSha, parents: [{ sha: batchSha }], commit: { message: `Stage Update All candidate\n\nUpdate-All approved: ${batchSha}`, tree: { sha: batchTree } } };
  assert.equal((await batchFixture({ stage, stageCommit })).state, 'staged');
  const wrongTree = { ...stageCommit, commit: { ...stageCommit.commit, tree: { sha: stagingSha } } };
  assert.equal((await batchFixture({ stage, stageCommit: wrongTree })).state, 'ready');
});

const releaseSha = 'f'.repeat(40);
const laterMainSha = '9'.repeat(40);
const laterTree = '8'.repeat(40);
const duplicateSha = '2'.repeat(40);
const releaseRunId = 703;
const stageReceipt = { kind: 'combined', mainSha: previousSha, candidateSha: batchSha, runId: 704, runAttempt: 1 };
const releaseReceipt = { kind: 'combined', mainSha: previousSha, stagingSha, candidateSha: batchSha, runId: releaseRunId, runAttempt: 1,
  stageApprovalRun: 704, stageApprovalAttempt: 1, stageQaRun: 705, stageQaAttempt: 1,
  deployment: { kind: 'owner-verified-private-deploy', deployId: 'a'.repeat(24) } };
const releaseBranch = `cms-release/${stagingSha}-${releaseRunId}-1`;

function releasedFetch({ current = releaseSha, receipt = releaseReceipt, releaseTree = batchTree, releasedAncestor = true,
  changedDependencies = false, requests = [proposed, excludedProposal], preparation = [preparationRun], releaseRunConclusion = 'success',
  duplicateReport, duplicateTree = batchTree, mainTree = laterTree } = {}) {
  const fallback = fakeFetch({ pulls: requests, stagingRun: run(705, stagingSha, 'cms-updates', 'push') });
  return async raw => {
    const url = new URL(raw);
    const path = url.pathname;
    if (path.endsWith('/branches/main')) return ok({ name: 'main', commit: { sha: current } });
    if (path.includes('/compare/main...')) return ok({ base_commit: { sha: current }, behind_by: 1 });
    if (path.endsWith(`/commits/${stagingSha}`)) return ok({ sha: stagingSha, parents: [{ sha: batchSha }],
      commit: { message: `DALAYON_STAGE_APPROVAL_V1: ${JSON.stringify(stageReceipt)}`, tree: { sha: batchTree } } });
    if (path.endsWith(`/commits/${batchSha}`)) return ok({ sha: batchSha, parents: [{ sha: previousSha }],
      commit: { message: `Prepare Update All candidate\n\nUpdate-All: ${JSON.stringify(preparedReport)}`, tree: { sha: batchTree } } });
    if (path.endsWith(`/commits/${duplicateSha}`)) return ok({ sha: duplicateSha, parents: [{ sha: batchSha }, { sha: previousSha }],
      commit: { message: `Prepare Update All candidate\n\nUpdate-All: ${JSON.stringify(duplicateReport)}`, tree: { sha: duplicateTree } } });
    if (path.endsWith('/prepare-system-release.yml/runs')) {
      assert.equal(url.searchParams.get('head_sha'), previousSha);
      return ok({ total_count: 1, workflow_runs: [{ ...run(releaseRunId, previousSha, 'main', 'workflow_dispatch', releaseRunConclusion),
        name: 'Prepare System Release', run_attempt: 1 }] });
    }
    if (path.endsWith(`/branches/${releaseBranch}`)) return ok({ name: releaseBranch, commit: { sha: releaseSha } });
    if (path.endsWith(`/commits/${releaseSha}`)) return ok({ sha: releaseSha, parents: [{ sha: previousSha }],
      commit: { message: `DALAYON_SYSTEM_RELEASE_V1: ${JSON.stringify(receipt)}`, tree: { sha: releaseTree } } });
    if (path.includes(`/compare/${releaseSha}...${current}`)) return ok({ status: releasedAncestor ? 'ahead' : 'diverged', behind_by: releasedAncestor ? 0 : 1,
      base_commit: { sha: releaseSha }, merge_base_commit: { sha: releasedAncestor ? releaseSha : previousSha } });
    if (path.endsWith(`/commits/${laterMainSha}`)) return ok({ sha: laterMainSha, commit: { tree: { sha: mainTree } } });
    if (path.endsWith(`/git/trees/${batchTree}`) || path.endsWith(`/git/trees/${laterTree}`)) {
      const tree = path.split('/').at(-1);
      const lock = changedDependencies && tree === laterTree ? '7'.repeat(40) : '6'.repeat(40);
      return ok({ sha: tree, truncated: false, tree: [{ path: 'package.json', type: 'blob', mode: '100644', sha: '5'.repeat(40) },
        { path: 'package-lock.json', type: 'blob', mode: '100644', sha: lock }] });
    }
    if (path.endsWith('/update-all.yml/runs')) return ok({ total_count: preparation.length, workflow_runs: preparation });
    if (path.endsWith('/branches/cms-update-all')) return ok({ name: 'cms-update-all', commit: { sha: duplicateReport ? duplicateSha : batchSha } });
    return fallback(raw);
  };
}

test('verified combined releases acknowledge the consumed stage and only the exact included request without changing GitHub PR state', async () => {
  for (const options of [{ current: releaseSha }, { current: laterMainSha, mainTree: batchTree }, { current: laterMainSha }]) {
    const status = await loadSystemUpdateStatus(snapshot, releasedFetch(options));
    assert.equal(status.batch.state, 'released');
    assert.equal(status.staging.appliedRelease.sha, releaseSha);
    assert.equal(status.staging.appliedRelease.deployment, 'owner-verified-private-deploy');
    assert.equal(status.staging.mainFreshness, 'behind');
    assert.equal(status.staging.preview, 'unverified');
    assert.deepEqual(status.openRequests.map(request => request.number), [2]);
    assert.equal(status.history[0].number, 1);
    assert.equal(status.history[0].state, 'applied');
  }
});

test('unmerged, unauthorized, mismatched and superseded receipts never conceal pending updates', async () => {
  for (const overrides of [{ receipt: { ...releaseReceipt, candidateSha: stagingSha } }, { releaseTree: stagingSha },
    { current: laterMainSha, releasedAncestor: false }, { releaseRunConclusion: 'failure' }, { receipt: { ...releaseReceipt, deployment: undefined } }]) {
    const status = await loadSystemUpdateStatus(snapshot, releasedFetch(overrides));
    assert.equal(status.staging.appliedRelease, undefined);
    assert.equal(status.batch.state, 'stale');
    assert.deepEqual(status.openRequests.map(request => request.number), [1, 2]);
  }
  const changed = await loadSystemUpdateStatus(snapshot, releasedFetch({ current: laterMainSha, changedDependencies: true }));
  assert.equal(changed.staging.appliedRelease.dependenciesMatch, false);
  assert.deepEqual(changed.openRequests.map(request => request.number), [1, 2]);
  const refreshed = await loadSystemUpdateStatus(snapshot, releasedFetch({ requests: [pull(1, { sha: stagingSha }), excludedProposal, pull(3)] }));
  assert.deepEqual(refreshed.openRequests.map(request => request.number), [1, 2, 3]);
  const freshBatch = await loadSystemUpdateStatus(snapshot, releasedFetch({ preparation: [{ ...preparationRun, id: batchRunId + 1,
    head_sha: releaseSha, status: 'in_progress' }, preparationRun] }));
  assert.equal(freshBatch.batch.state, 'preparing');
});

test('a repeated preparation against the former main is historical only when its exact tree and request scope were applied', async () => {
  const duplicateReport = { ...preparedReport, runId: batchRunId + 1 };
  const preparation = [{ ...preparationRun, id: duplicateReport.runId }, preparationRun];
  const duplicate = { duplicateReport, preparation, current: laterMainSha };
  const released = await loadSystemUpdateStatus(snapshot, releasedFetch(duplicate));
  assert.equal(released.batch.state, 'released');
  assert.equal(released.batch.sha, batchSha);
  for (const options of [{ duplicateTree: laterTree }, { changedDependencies: true },
    { duplicateReport: { ...duplicateReport, included: [{ ...duplicateReport.included[0], sha: stagingSha }] } }]) {
    const status = await loadSystemUpdateStatus(snapshot, releasedFetch({ ...duplicate, ...options }));
    assert.equal(status.batch.state, 'stale');
  }
});

test('build snapshot uses locked package copies and excludes unrelated lock entries', () => {
  const build = systemUpdateBuildFromLock({ packages: {
    '': { devDependencies: { tinacms: '^3.15.4' } },
    'node_modules/tinacms': { version: '3.15.4' },
    'node_modules/@tinacms/cli/node_modules/tinacms': { version: '3.14.0' },
    'node_modules/@tinacms/cli/node_modules/@tinacms/tinacms': { version: '4.0.0' },
    'node_modules/zod': { version: '4.6.7' },
    'node_modules/tinacms/node_modules/zod': { version: '3.25.76' },
    'node_modules/@tinacms/cli/node_modules/zod': { version: '3.25.76' },
    'node_modules/other': { version: '9.99.0' },
  } }, { branch: 'cms-updates', commit: stagingSha, context: 'branch-deploy' });
  assert.deepEqual(build.versions.tinacms, ['3.14.0', '3.15.4']);
  assert.deepEqual(build.coreVersions.tinacms, ['3.15.4']);
  assert.deepEqual(build.versions['@tinacms/tinacms'], ['4.0.0']);
  assert.deepEqual(build.coreVersions['@tinacms/tinacms'], []);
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

test('all same-repository Dependabot requests are visible with Actions separately reviewed', async () => {
  const status = await loadSystemUpdateStatus(snapshot, fakeFetch({ pulls: [
    pull(6, { branch: 'dependabot/npm_and_yarn/astro-abc', title: 'Bump the astro group' }),
    pull(7, { branch: 'dependabot/npm_and_yarn/compatible-dependencies-abc', title: 'Bump compatible dependencies' }),
    pull(8, { branch: 'dependabot/npm_and_yarn/typescript-7.1.2', title: 'Bump typescript from 6.0.3 to 7.1.2' }),
    pull(9, { branch: 'dependabot/github_actions/actions-abc', title: 'Bump GitHub Actions' }),
    pull(10, { branch: 'dependabot/npm_and_yarn/astro-old', title: 'Bump Astro', state: 'closed', mergedAt: '2026-12-20T00:00:00Z' }),
    pull(11, { branch: 'dependabot/github_actions/actions-old', title: 'Bump Actions', state: 'closed' }),
    pull(12, { branch: 'cms-updates', title: 'Review staged update', login: 'person' }),
    { ...pull(13), head: { ...pull(13).head, repo: { full_name: 'unrelated/fork' } } },
  ], branch: false }));
  assert.deepEqual(status.openRequests.map(pr => pr.number), [6, 7, 8, 9, 12]);
  assert.ok(status.openRequests.slice(0, 2).every(pr => pr.stageEligible));
  assert.equal(status.openRequests[2].stageEligible, false);
  assert.match(status.openRequests[2].reviewReason, /Major/);
  assert.equal(status.openRequests[3].stageEligible, false);
  assert.match(status.openRequests[3].reviewReason, /GitHub Actions/);
  assert.deepEqual(status.history.map(pr => pr.number), [10, 11]);
});

test('TypeScript major waits for the installed and latest Astro checker compatibility while keeping the failed historical QA', async () => {
  const build = { ...snapshot, ...systemUpdateBuildFromLock({ packages: {
    '': { devDependencies: { typescript: '^6.0.3', '@astrojs/check': '^0.9.12' } },
    'node_modules/typescript': { version: '6.0.3' },
    'node_modules/@astrojs/check': { version: '0.9.12', peerDependencies: { typescript: '^5.0.0 || ^6.0.0' } },
    'node_modules/@tinacms/cli/node_modules/typescript': { version: '5.9.3' },
  } }) };
  assert.deepEqual(build.compiler, { typescript: '6.0.3', checkerVersion: '0.9.12', checkerSpec: '^0.9.12', checkerPeer: '^5.0.0 || ^6.0.0' });
  const branch = 'dependabot/npm_and_yarn/typescript-7.1.2';
  const candidate = pull(8, { branch, title: 'Bump typescript from 6.0.3 to 7.1.2' });
  const manifest = { devDependencies: { typescript: '^7.1.2', '@astrojs/check': '^0.9.12' } };
  const checker = { name: '@astrojs/check', version: '0.9.12', peerDependencies: { typescript: '^5.0.0 || ^6.0.0' } };
  const fixtures = { pulls: [candidate, pull(9, { title: 'Bump other from 1.0.0 to 2.0.0', sha: stagingSha })],
    pullRuns: [run(108, candidateSha, branch, 'pull_request', 'failure')], manifests: { [candidateSha]: manifest } };

  const waiting = (await loadSystemUpdateStatus(build, fakeFetch({ ...fixtures, checkerLatest: checker }))).openRequests;
  assert.equal(waiting.length, 2);
  assert.equal(waiting[0].compatibility.state, 'waiting');
  assert.match(waiting[0].compatibility.reason, /Installed TypeScript 6\.0\.3\. @astrojs\/check 0\.9\.12.*latest stable checker.*TypeScript 7\.1\.2 awaits/);
  assert.equal(waiting[0].qa.state, 'failed');
  assert.match(waiting[0].qa.url, /\/actions\/runs\/108$/);
  assert.equal(waiting[0].stageEligible, false);
  assert.equal(waiting[1].compatibility, undefined);

  const supported = (await loadSystemUpdateStatus(build, fakeFetch({ ...fixtures,
    checkerLatest: { ...checker, version: '0.10.0', peerDependencies: { typescript: '^6.0.0 || ^7.0.0' } },
  }))).openRequests[0];
  assert.equal(supported.compatibility.state, 'review');
  assert.match(supported.compatibility.reason, /0\.10\.0.*declares support for TypeScript 7\.1\.2.*rerun.*Netlify/);
  assert.equal(supported.qa.state, 'failed');
  assert.equal(supported.stageEligible, false);

  for (const uncertain of [
    { checkerLatest: undefined },
    { checkerLatest: { ...checker, peerDependencies: { typescript: '>=5.0.0 <8.0.0' } } },
    { checkerLatest: checker, manifests: { [candidateSha]: { devDependencies: { typescript: '^7.1.2', '@astrojs/check': '^0.10.0' } } } },
    { checkerLatest: checker, manifests: { [candidateSha]: { devDependencies: { typescript: '^7.2.0', '@astrojs/check': '^0.9.12' } } } },
  ]) {
    const request = (await loadSystemUpdateStatus(build, fakeFetch({ ...fixtures, ...uncertain }))).openRequests[0];
    assert.equal(request.compatibility.state, 'unknown');
    assert.match(request.compatibility.reason, /rerun System Updates QA/);
    assert.equal(request.stageEligible, false);
    assert.equal(request.qa.state, 'failed');
  }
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

test('outdated or unverifiable main invalidates current staging preview readiness', async () => {
  const build = { ...snapshot, commit: stagingSha, branch: 'cms-updates', context: 'branch-deploy' };
  const behind = await loadSystemUpdateStatus(build, fakeFetch({ stagingRun: run(102, stagingSha, 'cms-updates', 'push'), behindBy: 2 }));
  assert.equal(behind.staging.preview, 'unverified');
  assert.equal(behind.staging.mainFreshness, 'behind');
  assert.equal(behind.staging.mainSha, previousSha);
  const unknown = await loadSystemUpdateStatus(build, fakeFetch({ stagingRun: run(102, stagingSha, 'cms-updates', 'push'), behindBy: null }));
  assert.equal(unknown.staging.preview, 'unverified');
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

test('v4 monitor distinguishes missing releases, prereleases, outages and mismatched registry identities', async () => {
  const build = { ...snapshot, coreVersions: { tinacms: ['3.15.4'], '@tinacms/tinacms': [] } };
  const absentV4 = await loadSystemUpdateStatus(build, fakeFetch({ branch: false, latest: '3.15.4' }));
  assert.equal(absentV4.v4.state, 'not-released');
  assert.deepEqual(absentV4.v4.packages.map(pkg => pkg.state), ['older', 'missing']);
  assert.equal(absentV4.packages.length, systemUpdatePackages.length);
  const prerelease = await loadSystemUpdateStatus(build, fakeFetch({ branch: false, latest: '3.15.4', scopedLatest: '4.0.0-beta.1' }));
  assert.equal(prerelease.v4.state, 'prerelease');
  assert.deepEqual(prerelease.v4.releases, []);
  const outage = await loadSystemUpdateStatus(build, fakeFetch({ branch: false, latest: '3.15.4', scopedUnavailable: true }));
  assert.equal(outage.v4.state, 'unknown');
  const invalid = evaluateTinaV4ReleaseStatus({
    tinacms: { state: 'ok', data: { name: '@tinacms/cli', version: '4.0.7' } },
    '@tinacms/tinacms': { state: 'ok', data: { name: '@tinacms/tinacms', version: '4.01.0' } },
  });
  assert.equal(invalid.state, 'unknown');
  assert.deepEqual(invalid.releases, []);
});

test('scheduled monitor checks only official latest endpoints and recognizes a stable v4 core in either namespace', async () => {
  const called = [];
  const result = await checkTinaV4Release({}, async (raw, options) => {
    const url = new URL(raw);
    called.push(url.href);
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, undefined);
    return ok({ name: decodeURIComponent(url.pathname.split('/')[1]), version: '4.1.2' });
  });
  assert.deepEqual(called.sort(), [
    'https://registry.npmjs.org/%40tinacms%2Ftinacms/latest', 'https://registry.npmjs.org/tinacms/latest',
  ]);
  assert.equal(result.state, 'available');
  assert.deepEqual(result.releases.map(({ name, version }) => ({ name, version })), [
    { name: 'tinacms', version: '4.1.2' }, { name: '@tinacms/tinacms', version: '4.1.2' },
  ]);
  const installed = await loadSystemUpdateStatus({ ...snapshot, coreVersions: { '@tinacms/tinacms': ['4.1.3'] } },
    fakeFetch({ branch: false, latest: '3.15.4', scopedLatest: '4.1.2' }));
  assert.equal(installed.v4.state, 'installed');
  const nestedOnly = await loadSystemUpdateStatus({ ...snapshot, versions: { ...snapshot.versions, '@tinacms/tinacms': ['4.1.2'] },
    coreVersions: { tinacms: ['3.15.4'], '@tinacms/tinacms': [] } }, fakeFetch({ branch: false, latest: '3.15.4', scopedLatest: '4.1.2' }));
  assert.equal(nestedOnly.v4.state, 'available');
  assert.deepEqual(nestedOnly.v4.packages[1].installed, []);
});

test('reviewed migration candidates require their own repository branch, exact core pin, confirmed release and current QA', async () => {
  const branch = 'cms-migration/v4-4.0.0';
  const proposal = pull(1, { branch, login: 'dalayon-owner', title: 'Migrate to TinaCMS v4' });
  const candidateRun = run(101, candidateSha, branch, 'pull_request');
  const manifest = { devDependencies: { '@tinacms/tinacms': '4.0.0' } };
  const fixture = options => fakeFetch({ branch: false, latest: '3.15.4', scopedLatest: '4.0.0',
    pulls: [proposal], pullRuns: [candidateRun], manifests: { [candidateSha]: manifest }, ...options });
  const ready = await loadSystemUpdateStatus(snapshot, fixture());
  const candidate = ready.openRequests[0];
  assert.equal(candidate.candidateType, 'tinacms-v4');
  assert.equal(candidate.stageEligible, false);
  assert.equal(candidate.migrationEligible, true);
  assert.equal(candidate.migrationRelease.version, '4.0.0');
  assert.equal(candidate.migrationRelease.name, '@tinacms/tinacms');
  assert.equal(candidate.qa.state, 'passed');

  const stale = await loadSystemUpdateStatus(snapshot, fixture({ candidateBehind: 1 }));
  assert.equal(stale.openRequests[0].migrationEligible, false);
  assert.equal(stale.openRequests[0].qa.state, 'stale');
  const draft = await loadSystemUpdateStatus(snapshot, fixture({ pulls: [{ ...proposal, draft: true }] }));
  assert.equal(draft.openRequests[0].migrationEligible, false);
  const fork = await loadSystemUpdateStatus(snapshot, fixture({ pulls: [{ ...proposal, head: { ...proposal.head, repo: { full_name: 'fork/company-portfolio' } } }] }));
  assert.deepEqual(fork.openRequests, []);
  const dualCore = await loadSystemUpdateStatus(snapshot, fixture({ manifests: { [candidateSha]: {
    devDependencies: { '@tinacms/tinacms': '4.0.0', tinacms: '3.15.4' },
  } } }));
  assert.equal(dualCore.openRequests[0].migrationEligible, false);
  const range = await loadSystemUpdateStatus(snapshot, fixture({ manifests: { [candidateSha]: {
    devDependencies: { '@tinacms/tinacms': '^4.0.0' },
  } } }));
  assert.equal(range.openRequests[0].migrationEligible, false);
  const superseded = await loadSystemUpdateStatus(snapshot, fixture({ scopedLatest: '4.0.1' }));
  assert.equal(superseded.openRequests[0].migrationEligible, false);
  const missingManifest = await loadSystemUpdateStatus(snapshot, fixture({ manifests: {} }));
  assert.equal(missingManifest.openRequests[0].migrationEligible, false);
  const prerelease = await loadSystemUpdateStatus(snapshot, fixture({ scopedLatest: '4.0.0-beta.1' }));
  assert.equal(prerelease.openRequests[0].migrationEligible, false);
  assert.equal(prerelease.v4.state, 'prerelease');
});

test('ordinary Dependency update controls block explicit v4 transitions and unverified manifests', async () => {
  const branch = 'dependabot/npm_and_yarn/tinacms-4.0.0';
  const build = { ...snapshot, coreVersions: { tinacms: ['3.15.4'] } };
  const fixture = options => fakeFetch({ branch: false, latest: '4.0.0', pulls: [pull(1, { branch })],
    pullRuns: [run(101, candidateSha, branch, 'pull_request')],
    manifests: { [candidateSha]: { devDependencies: { tinacms: '^4.0.0' } } }, ...options });
  const transition = await loadSystemUpdateStatus(build, fixture());
  assert.equal(transition.openRequests[0].stageEligible, false);
  assert.equal(transition.openRequests[0].requiresMigrationReview, true);
  const outage = await loadSystemUpdateStatus(build, fixture({ failedRegistry: true, manifests: {} }));
  assert.equal(outage.v4.state, 'unknown');
  assert.equal(outage.openRequests[0].stageEligible, false);
  assert.match(outage.openRequests[0].migrationReason, /manifest could not be verified/);
  const missing = await loadSystemUpdateStatus(build, fixture({ manifests: {} }));
  assert.equal(missing.openRequests[0].stageEligible, false);
  const ordinary = await loadSystemUpdateStatus(build, fixture({ manifests: { [candidateSha]: { devDependencies: { tinacms: '^3.15.4' } } } }));
  assert.equal(ordinary.openRequests[0].stageEligible, true);
  const ambiguous = await loadSystemUpdateStatus(build, fixture({ manifests: { [candidateSha]: { devDependencies: { tinacms: '>=3.15.4' } } } }));
  assert.equal(ambiguous.openRequests[0].stageEligible, false);
  assert.match(ambiguous.openRequests[0].migrationReason, /major version could not be confirmed/);
  const afterMigration = await loadSystemUpdateStatus({ ...build, coreVersions: { tinacms: ['4.0.0'] } }, fixture());
  assert.equal(afterMigration.openRequests[0].stageEligible, true);
});
