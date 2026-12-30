import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const bundle = async entry => {
  const result = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'esm' });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
};
const { loadSystemUpdateStatus, loadSystemUpdateBatchStatus, resolvedDirectChanges, loadPlatformReviewStatus, verifyPreparedReleaseCandidates } = await bundle('src/editor/system-updates.ts');
const { systemUpdateBuildFromLock, systemUpdatePackages, typescriptMigrationPackages } = await bundle('src/lib/system-updates.ts');
const { evaluateTinaV4ReleaseStatus, checkTinaV4Release, readSystemUpdateJson } = await bundle('src/lib/tinacms-v4.ts');
const { loadTypeScriptMigrationStatus, typescriptMigrationIssues, typeScriptPeerSupport } = await bundle('src/lib/typescript-migration.ts');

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
    created_at: new Date(Date.now() - 60_000).toISOString(), updated_at: new Date().toISOString() };
}

const ok = data => new Response(JSON.stringify(data), { status: 200 });
const absent = () => new Response('Not found', { status: 404 });

test('resolved dependency scope uses exact direct lock entries, including unchanged grouped members', () => {
  const lock = (inter, lora) => ({ packages: { '': { dependencies: { '@fontsource-variable/inter': '^5.3.1', '@fontsource-variable/lora': '^5.3.1' } },
    'node_modules/@fontsource-variable/inter': { version: inter }, 'node_modules/@fontsource-variable/lora': { version: lora },
    'node_modules/transitive-example': { version: '10.0.0' } } });
  assert.deepEqual(resolvedDirectChanges(lock('5.3.2', '5.3.1'), lock('6.0.0', '5.3.1')), [{ name: '@fontsource-variable/inter', from: '5.3.2', to: '6.0.0' }]);
  assert.equal(resolvedDirectChanges(lock('5.3.2', '5.3.1'), lock('6.0.0', 'invalid')), undefined);
});

test('dedicated platform review matches exact main, candidate title and required successful jobs', async () => {
  const run = { id: 123, run_attempt: 2, event: 'workflow_dispatch', name: 'Review GitHub Actions Updates', head_branch: 'main',
    head_sha: previousSha, head_repository: { full_name: 'dalayonwebsite-continuum/company-portfolio' },
    display_title: `GitHub Actions review 17 ${candidateSha}`, status: 'completed', conclusion: 'success',
    created_at: new Date(Date.now() - 60_000).toISOString(), updated_at: new Date().toISOString() };
  const jobs = ['Verify exact official action releases and protected changes', 'Isolated least-privilege action and application compatibility', 'Confirm the exact successful action review'].map(name => ({ name, conclusion: 'success' }));
  const reader = (targetRuns, targetJobs = jobs) => async url => ({ state: 'ok', data: String(url).includes('/jobs?') ? { jobs: targetJobs } : { total_count: targetRuns.length, workflow_runs: targetRuns } });
  const request = { number: 17, sha: candidateSha };
  assert.equal((await loadPlatformReviewStatus('github-actions', previousSha, reader([run]), undefined, request)).state, 'passed');
  const dynamic = { ...run, name: run.display_title };
  assert.equal((await loadPlatformReviewStatus('github-actions', previousSha, reader([dynamic]), undefined, request)).state, 'passed');
  assert.equal((await loadPlatformReviewStatus('github-actions', previousSha, reader([{ ...dynamic, display_title: undefined }]), undefined, request)).state, 'passed');
  assert.equal((await loadPlatformReviewStatus('github-actions', previousSha, reader([{ ...dynamic, name: `GitHub Actions review 18 ${candidateSha}` }]), undefined, request)).state, 'not-run');
  assert.equal((await loadPlatformReviewStatus('github-actions', previousSha, reader([{ ...dynamic, status: 'in_progress' }]), undefined, request)).state, 'running');
  assert.equal((await loadPlatformReviewStatus('github-actions', previousSha, reader([{ ...run, head_sha: stagingSha }]), undefined, request)).state, 'not-run');
  assert.equal((await loadPlatformReviewStatus('github-actions', previousSha, reader([{ ...run, display_title: `GitHub Actions review 18 ${candidateSha}` }]), undefined, request)).state, 'not-run');
  assert.equal((await loadPlatformReviewStatus('github-actions', previousSha, reader([run], jobs.slice(0, 2)), undefined, request)).state, 'unknown');
  assert.equal((await loadPlatformReviewStatus('github-actions', previousSha, reader([{ ...run, created_at: new Date(Date.now() - 73 * 60 * 60_000).toISOString() }]), undefined, request)).state, 'stale');
});

test('dedicated Node review recognizes dynamic baseline and candidate names and keeps incompatible results visible', async () => {
  const baselineTitle = 'Node runtime 26.15.1 baseline';
  const run = { id: 124, run_attempt: 1, event: 'workflow_dispatch', name: baselineTitle, head_branch: 'main',
    head_sha: previousSha, head_repository: { full_name: 'dalayonwebsite-continuum/company-portfolio' },
    display_title: baselineTitle, status: 'completed', conclusion: 'failure',
    created_at: new Date(Date.now() - 60_000).toISOString(), updated_at: new Date().toISOString() };
  const jobs = [{ name: 'Verify trusted runtime and candidate scope', conclusion: 'success' },
    { name: 'Exact Node runtime website and integration compatibility', conclusion: 'failure', steps: [{ name: 'Install locked dependencies', conclusion: 'failure' }] },
    { name: 'Confirm exact successful runtime review', conclusion: 'skipped' }];
  const reader = (targetRuns, targetJobs = jobs) => async url => ({ state: 'ok', data: String(url).includes('/jobs?') ? { jobs: targetJobs } : { total_count: targetRuns.length, workflow_runs: targetRuns } });
  const baseline = await loadPlatformReviewStatus('node-runtime', previousSha, reader([run]), '26.15.1');
  assert.equal(baseline.state, 'failed');
  assert.equal(baseline.runId, run.id);
  assert.match(baseline.reason, /Install locked dependencies/);
  assert.equal((await loadPlatformReviewStatus('node-runtime', previousSha, reader([run]), '26.15.2')).state, 'not-run');
  const candidateTitle = `Node runtime 26.15.1 ${candidateSha}`;
  const candidate = { ...run, name: candidateTitle, display_title: candidateTitle, conclusion: 'success' };
  const passingJobs = jobs.map(job => ({ ...job, conclusion: 'success' }));
  const request = { number: 18, sha: candidateSha };
  assert.equal((await loadPlatformReviewStatus('node-runtime', previousSha, reader([candidate], passingJobs), undefined, request)).state, 'passed');
  assert.equal((await loadPlatformReviewStatus('node-runtime', previousSha, reader([candidate], passingJobs), undefined, { ...request, sha: stagingSha })).state, 'not-run');
  assert.equal((await loadPlatformReviewStatus('node-runtime', previousSha, reader([{ ...candidate, name: baselineTitle }], passingJobs), undefined, request)).state, 'not-run');
});

function fakeFetch({ branch = true, pullRuns = [], stagingRun, netlifySha, pulls = [], failedRegistry = false, failedGithub = false, latest = '1.0.0', scopedLatest = null, scopedUnavailable = false, checkerLatest, toolchainLatest = {}, issueStates = {}, behindBy = 0, candidateBehind = 0, mainAvailable = true, manifests = {}, candidateFiles = [], qaSteps = [] } = {}) {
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
      if (Object.hasOwn(toolchainLatest, name)) return toolchainLatest[name] ? ok(toolchainLatest[name]) : absent();
      if (name === 'typescript') return ok({ name, version: '7.1.2' });
      return ok({ name, version: name === 'tinacms' ? latest : '1.0.0' });
    }
    assert.equal(url.host, 'api.github.com');
    if (failedGithub) return new Response('', { status: 403 });
    const issue = typescriptMigrationIssues.find(issue => issue.apiUrl === url.href);
    if (issue) {
      const state = issueStates[issue.number] ?? 'closed';
      return state === 'unknown' ? absent() : ok({ number: issue.number, html_url: issue.url,
        repository_url: `https://api.github.com/repos/${issue.repository}`, state, ...(state === 'closed' ? { state_reason: 'completed' } : {}) });
    }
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
    if (path.includes(`/compare/${previousSha}...`)) return candidateBehind === null ? absent() : ok({ status: candidateBehind ? 'diverged' : 'ahead', base_commit: { sha: previousSha }, merge_base_commit: { sha: candidateBehind ? stagingSha : previousSha }, behind_by: candidateBehind, ahead_by: 1, files: candidateFiles });
    if (/\/actions\/runs\/\d+\/attempts\/\d+\/jobs$/.test(path)) return ok({ jobs: [{ name: 'Compatibility and security', conclusion: 'success', steps: qaSteps }] });
    if (path.endsWith('/system-updates.yml/runs')) return ok({ workflow_runs: url.searchParams.has('branch') ? (stagingRun ? [stagingRun] : []) : pullRuns });
    if (path.endsWith('/check-runs')) return ok({ check_runs: netlifySha ? [{ head_sha: netlifySha, app: { slug: 'netlify' }, name: 'netlify/dalayon-website-continuum/branch-deploy', status: 'completed', conclusion: 'success' }] : [] });
    if (path.endsWith('/status')) return ok({ sha: stagingSha, statuses: [] });
    if (path.endsWith('/deployments')) return ok([]);
    assert.fail(`Unexpected request: ${url.pathname}`);
  };
}

test('generic dependency major review requires current-main ancestry, protected scope and complete exact tests', async () => {
  const proposal = pull(1, { title: 'Bump astro from 7.1.0 to 8.0.0', branch: 'dependabot/npm_and_yarn/astro-8.0.0' });
  const pullRun = { ...run(39, candidateSha, proposal.head.ref, 'pull_request'), run_attempt: 1 };
  const qaSteps = ['Verify checked-out revision', 'Install locked dependencies', 'Test the security policy', 'Test the staging policy',
    'Evaluate production and development advisories', 'Install Chromium for browser checks', 'Run isolated update compatibility tests']
    .map(name => ({ name, conclusion: 'success' }));
  const candidateFiles = ['package.json', 'package-lock.json'].map(filename => ({ filename, status: 'modified' }));
  const baseManifest = { dependencies: { astro: '^7.1.0' }, devDependencies: { typescript: '^6.0.3' } };
  const candidateManifest = { dependencies: { astro: '^8.0.0' }, devDependencies: { typescript: '^6.0.3' } };
  const options = { pulls: [proposal], pullRuns: [pullRun], qaSteps, candidateFiles, manifests: { [previousSha]: baseManifest, [candidateSha]: candidateManifest } };
  const requested = (await loadSystemUpdateStatus(snapshot, fakeFetch(options))).openRequests[0];
  assert.equal(requested.candidateType, 'technology-major');
  assert.equal(requested.migrationEligible, true);
  assert.equal(requested.stageEligible, false, 'Major upgrades may never use the routine approval path.');
  const grouped = pull(1, { title: 'Bump the astro-major group across 1 directory with 2 updates', branch: 'dependabot/npm_and_yarn/astro-major-1234' });
  const groupedRequest = (await loadSystemUpdateStatus(snapshot, fakeFetch({ ...options, pulls: [grouped],
    pullRuns: [{ ...run(40, candidateSha, grouped.head.ref, 'pull_request'), run_attempt: 1 }] }))).openRequests[0];
  assert.equal(groupedRequest.candidateType, 'technology-major');
  assert.equal(groupedRequest.migrationEligible, true);
  assert.equal(groupedRequest.stageEligible, false);
  for (const invalid of [
    { candidateFiles: [...candidateFiles, { filename: 'src/editor/SystemUpdatesApp.astro', status: 'modified' }] },
    { qaSteps: qaSteps.slice(0, -1) }, { candidateBehind: 1 },
    { manifests: { [previousSha]: baseManifest, [candidateSha]: { ...candidateManifest, devDependencies: { typescript: '^7.1.2' } } } },
  ]) {
    const blocked = (await loadSystemUpdateStatus(snapshot, fakeFetch({ ...options, ...invalid }))).openRequests[0];
    assert.equal(blocked.migrationEligible, false);
  }
});

test('dashboard reads immutable lock blobs for precise candidate coverage, and fails closed for stale or mismatched blobs', async () => {
  const proposal = pull(1, { branch: 'dependabot/npm_and_yarn/fontsource-major-1234', title: 'Bump fontsource-major group' });
  const beforeTree = 'e'.repeat(40), afterTree = 'f'.repeat(40), beforeBlob = '1'.repeat(40), afterBlob = '2'.repeat(40);
  const lock = version => Buffer.from(JSON.stringify({ packages: { '': { dependencies: { '@fontsource-variable/inter': '^5.3.1' } },
    'node_modules/@fontsource-variable/inter': { version } } }));
  const fixture = (mismatch = false, stale = false) => async raw => {
    const path = new URL(raw).pathname;
    if (path.endsWith(`/commits/${previousSha}`)) return ok({ sha: previousSha, commit: { tree: { sha: beforeTree } } });
    if (path.endsWith(`/commits/${candidateSha}`)) return ok({ sha: candidateSha, commit: { tree: { sha: afterTree } } });
    if (path.endsWith(`/git/trees/${beforeTree}`) || path.endsWith(`/git/trees/${afterTree}`)) {
      const tree = path.endsWith(beforeTree) ? beforeTree : afterTree;
      return ok({ sha: tree, truncated: false, tree: [{ path: 'package.json', type: 'blob', mode: '100644', sha: '3'.repeat(40) },
        { path: 'package-lock.json', type: 'blob', mode: '100644', sha: tree === beforeTree ? beforeBlob : afterBlob }] });
    }
    if (path.endsWith(`/git/blobs/${beforeBlob}`) || path.endsWith(`/git/blobs/${afterBlob}`)) {
      const blob = path.endsWith(beforeBlob) ? beforeBlob : afterBlob;
      const data = lock(blob === beforeBlob ? '5.3.2' : '6.0.0');
      return ok({ sha: mismatch && blob === afterBlob ? beforeBlob : blob, encoding: 'base64', size: data.length, content: data.toString('base64') });
    }
    return fakeFetch({ pulls: [proposal], candidateBehind: stale ? 1 : 0 })(raw);
  };
  const exact = (await loadSystemUpdateStatus(snapshot, fixture())).openRequests[0];
  assert.equal(exact.dependencyScopeState, 'verified');
  assert.deepEqual(exact.dependencyScope, { baseSha: previousSha, changes: [{ name: '@fontsource-variable/inter', from: '5.3.2', to: '6.0.0' }] });
  assert.equal((await loadSystemUpdateStatus(snapshot, fixture(true))).openRequests[0].dependencyScopeState, 'unverified');
  assert.equal((await loadSystemUpdateStatus(snapshot, fixture(false, true))).openRequests[0].dependencyScopeState, 'unverified');
});

test('final release action eligibility requires the exact trusted preparation receipt, staging tree and fresh passing PR jobs', async () => {
  const release = 'd'.repeat(40), stageTree = 'e'.repeat(40);
  const stage = { state: 'available', sha: stagingSha, mainSha: previousSha, mainFreshness: 'current', qa: { state: 'passed' }, preview: 'verified' };
  const candidate = { number: 17, sha: release, state: 'open', branch: `cms-release/${stagingSha}-900-1`, qa: { state: 'passed', runId: 902, attempt: 1 } };
  const approval = { kind: 'combined', mainSha: previousSha, candidateSha, runId: 901, runAttempt: 1 };
  const recorded = { kind: 'combined', mainSha: previousSha, candidateSha, stagingSha, runId: 900, runAttempt: 1, stageApprovalRun: 901, stageApprovalAttempt: 1,
    stageQaRun: 903, stageQaAttempt: 1, deployment: { kind: 'github-netlify-deployment', deployId: '1'.repeat(24), anonymousAccess: { staging: 401, deployment: 401, editor: 403 } } };
  const req = data => ({ state: 'ok', data });
  const makeReader = ({ invalidReceipt = false, invalidTree = false, missingJob = false, wrongWorkflow = false, publicPreview = false } = {}) => async raw => {
    const path = new URL(raw).pathname;
    if (path.endsWith(`/commits/${stagingSha}`)) return req({ sha: stagingSha, parents: [{ sha: candidateSha }], commit: { tree: { sha: stageTree }, message: 'DALAYON_STAGE_APPROVAL_V1: ' + JSON.stringify(approval) } });
    if (path.endsWith(`/commits/${candidateSha}`)) return req({ sha: candidateSha, commit: { tree: { sha: stageTree } } });
    if (path.endsWith(`/commits/${release}`)) return req({ sha: release, parents: [{ sha: previousSha }], commit: { tree: { sha: invalidTree ? 'f'.repeat(40) : stageTree }, message: 'DALAYON_SYSTEM_RELEASE_V1: ' + JSON.stringify({ ...recorded,
      ...(invalidReceipt ? { stageApprovalRun: 999 } : {}), ...(publicPreview ? { deployment: { ...recorded.deployment, anonymousAccess: { staging: 401, deployment: 200, editor: 401 } } } : {}) }) } });
    if (path.endsWith('/actions/workflows/prepare-system-release.yml')) return req({ id: 100, name: 'Prepare System Release', path: '.github/workflows/prepare-system-release.yml' });
    if (path.endsWith('/actions/workflows/approve-update-all.yml')) return req({ id: 101, name: 'Update All - Approve', path: '.github/workflows/approve-update-all.yml' });
    if (/\/actions\/runs\/(900|901)\/attempts\/1$/.test(path)) {
      const prep = path.includes('/900/');
      return req({ id: prep ? 900 : 901, run_attempt: 1, name: prep ? 'Prepare System Release' : 'Update All - Approve', workflow_id: prep ? wrongWorkflow ? 102 : 100 : 101,
        event: 'workflow_dispatch', head_branch: 'main', head_sha: previousSha, head_repository: { full_name: 'dalayonwebsite-continuum/company-portfolio' }, status: 'completed', conclusion: 'success' });
    }
    if (path.includes('/actions/runs/902/attempts/1/jobs')) return req({ jobs: [{ name: 'Compatibility and security', conclusion: 'success', steps: [
      'Verify checked-out revision', 'Install locked dependencies', 'Test the security policy', 'Test the staging policy', 'Evaluate production and development advisories', 'Install Chromium for browser checks', 'Run isolated update compatibility tests',
    ].slice(0, missingJob ? 6 : 7).map(name => ({ name, conclusion: 'success' })) }] });
    throw new Error(`Unexpected ${path}`);
  };
  const verified = (await verifyPreparedReleaseCandidates([candidate], previousSha, stage, makeReader()))[0];
  assert.equal(verified.releaseCandidate.baseSha, previousSha);
  assert.equal(verified.releaseCandidate.stagingSha, stagingSha);
  for (const violation of [{ invalidReceipt: true }, { invalidTree: true }, { missingJob: true }, { wrongWorkflow: true }, { publicPreview: true }]) {
    const result = (await verifyPreparedReleaseCandidates([candidate], previousSha, stage, makeReader(violation)))[0];
    assert.equal(result.releaseCandidate, undefined);
    assert.ok(result.releaseReason);
  }
  const stale = (await verifyPreparedReleaseCandidates([{ ...candidate, qa: { state: 'stale' } }], previousSha, stage, makeReader()))[0];
  assert.equal(stale.releaseCandidate, undefined);
});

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

test('prepared dependency-only batches require exact QA and reject invalid maintenance reports', async () => {
  const change = { name: '@tinacms/graphql', from: '4.1.2', to: '4.2.0', kind: 'transitive' };
  const report = { ...preparedReport, included: [], maintenanceMode: 'package', maintenancePackage: change.name,
    prepared: [change] };
  const options = { report, open: [excludedProposal] };
  const ready = await batchFixture(options);
  assert.equal(ready.state, 'ready');
  assert.deepEqual(ready.report.prepared, [change]);
  assert.equal((await batchFixture({ ...options, qa: [] })).state, 'awaiting-tests');
  for (const prepared of [[{ ...change, to: '5.0.0' }], [change, change], [{ ...change, kind: 'unknown' }]]) {
    assert.equal((await batchFixture({ ...options, report: { ...report, prepared } })).state, 'unverified');
  }
});

test('Update All recognizes manual and automatic dynamic run names from GitHub', async () => {
  const old = { ...preparationRun, id: batchRunId - 1, head_sha: stagingSha };
  const report = { ...preparedReport, included: [] };
  for (const name of ['Prepare DALAYON Update All manual', `Prepare DALAYON Update All ${'a'.repeat(64)}`]) {
    const latest = { ...preparationRun, name, display_title: name };
    const status = await batchFixture({ report, open: [excludedProposal], preparation: [latest, old] });
    assert.equal(status.state, 'no-updates');
    assert.equal(status.report.runId, batchRunId);
    assert.match(status.preparationUrl, new RegExp(`/runs/${batchRunId}$`));
    assert.equal((await batchFixture({ preparation: [{ ...latest, status: 'in_progress' }, old] })).state, 'preparing');
    assert.equal((await batchFixture({ preparation: [{ ...latest, conclusion: 'failure' }, old] })).state, 'failed');
  }
  assert.equal((await batchFixture({ preparation: [{ ...preparationRun, name: 'Prepare DALAYON Update All unexpected' }, old] })).state, 'stale');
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

function releasedFetch({ current = releaseSha, receipt = releaseReceipt, approval = stageReceipt, stageRunConclusion = 'success', releaseTree = batchTree, releasedAncestor = true,
  changedDependencies = false, requests = [proposed, excludedProposal], preparation = [preparationRun], releaseRunConclusion = 'success',
  duplicateReport, duplicateTree = batchTree, mainTree = laterTree } = {}) {
  const fallback = fakeFetch({ pulls: requests, stagingRun: run(705, stagingSha, 'cms-updates', 'push') });
  return async raw => {
    const url = new URL(raw);
    const path = url.pathname;
    if (path.endsWith('/branches/main')) return ok({ name: 'main', commit: { sha: current } });
    if (path.includes('/compare/main...')) return ok({ base_commit: { sha: current }, behind_by: 1 });
    if (path.endsWith(`/commits/${stagingSha}`)) return ok({ sha: stagingSha, parents: [{ sha: batchSha }],
      commit: { message: `DALAYON_STAGE_APPROVAL_V1: ${JSON.stringify(approval)}`, tree: { sha: batchTree } } });
    if (path.endsWith('/actions/runs/704/attempts/1')) return ok({ ...run(704, previousSha, 'main', 'workflow_dispatch', stageRunConclusion),
      name: 'Stage System Update', run_attempt: 1 });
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

test('future TypeScript release recognizes only the verified historical migration receipt and exact migrated request', async () => {
  const request = pull(15, { sha: batchSha, branch: `cms-migration/typescript-7-7.1.2-${previousSha}`, login: 'owner' });
  const approval = { ...stageReceipt, kind: 'typescript-7', typescriptVersion: '7.1.2', pullRequest: 15 };
  const receipt = { ...releaseReceipt, kind: 'typescript-7', typescriptVersion: '7.1.2' };
  const fixture = { approval, receipt, requests: [request] };
  const status = await loadSystemUpdateStatus(snapshot, releasedFetch(fixture));
  assert.equal(status.staging.appliedRelease, undefined);
  assert.equal(status.staging.appliedMigration.sha, releaseSha);
  assert.equal(status.staging.appliedMigration.typescriptVersion, '7.1.2');
  assert.equal(status.staging.appliedMigration.dependenciesMatch, true);
  assert.equal(status.openRequests.length, 0);
  assert.equal(status.history[0].state, 'applied');
  assert.equal(status.batch.state, 'no-updates');
  const newCompatible = await loadSystemUpdateStatus(snapshot, releasedFetch({ ...fixture, requests: [request, pull(16)] }));
  assert.equal(newCompatible.batch.state, 'stale');
  for (const invalid of [{ receipt: { ...receipt, typescriptVersion: '7.2.0' } }, { stageRunConclusion: 'failure' },
    { current: laterMainSha, releasedAncestor: false }]) {
    const blocked = await loadSystemUpdateStatus(snapshot, releasedFetch({ ...fixture, ...invalid }));
    assert.equal(blocked.staging.appliedMigration, undefined);
    assert.equal(blocked.openRequests.length, 1);
  }
});

test('an applied automatic TypeScript migration is recognized without a pull request number', async () => {
  const approval = { ...stageReceipt, kind: 'typescript-7', typescriptVersion: '7.1.2', automatic: true };
  const receipt = { ...releaseReceipt, kind: 'typescript-7', typescriptVersion: '7.1.2' };
  const verified = await loadSystemUpdateStatus(snapshot, releasedFetch({ approval, receipt, requests: [] }));
  assert.equal(verified.staging.appliedMigration.sha, releaseSha);
  assert.equal(verified.staging.appliedMigration.typescriptVersion, '7.1.2');
  assert.equal(verified.staging.appliedMigration.pullRequest, undefined);
  assert.equal(verified.staging.appliedMigration.dependenciesMatch, true);
  assert.equal(verified.batch.state, 'no-updates');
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

  const waiting = (await loadSystemUpdateStatus(build, fakeFetch({ ...fixtures, checkerLatest: checker, issueStates: { 13505: 'open' } }))).openRequests;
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
  assert.match(supported.compatibility.reason, /0\.10\.0.*isolated TypeScript 7 candidate.*Netlify/);
  assert.equal(supported.qa.state, 'failed');
  assert.equal(supported.stageEligible, false);

  for (const uncertain of [
    { checkerLatest: checker, manifests: { [candidateSha]: { devDependencies: { typescript: '^7.1.2', '@astrojs/check': '^0.10.0' } } } },
    { checkerLatest: checker, manifests: { [candidateSha]: { devDependencies: { typescript: '^7.2.0', '@astrojs/check': '^0.9.12' } } } },
  ]) {
    const request = (await loadSystemUpdateStatus(build, fakeFetch({ ...fixtures, ...uncertain }))).openRequests[0];
    assert.equal(request.compatibility.state, 'unknown');
    assert.match(request.compatibility.reason, /rerun System Updates QA/);
    assert.equal(request.stageEligible, false);
    assert.equal(request.qa.state, 'failed');
  }
  const unavailable = await loadSystemUpdateStatus(build, fakeFetch({ ...fixtures, checkerLatest: undefined }));
  assert.equal(unavailable.typescriptMigration.state, 'waiting');
  assert.equal(unavailable.typescriptMigration.incomplete, true);
  assert.equal(unavailable.typescriptMigration.prepareAllowed, false);
});

test('TypeScript ecosystem monitoring records every lock scope, verified issue and stable release without confusing peer declarations with QA', async () => {
  const locked = systemUpdateBuildFromLock({ packages: {
    '': { devDependencies: { typescript: '^6.0.3', '@astrojs/check': '^0.9.12' } },
    'node_modules/typescript': { version: '6.0.3' },
    'node_modules/@tinacms/cli/node_modules/typescript': { version: '5.9.3' },
    'node_modules/@astrojs/check': { version: '0.9.12', peerDependencies: { typescript: '^5.0.0 || ^6.0.0' } },
    'node_modules/@volar/typescript': { version: '2.4.31', peerDependencies: { typescript: '<7' } },
    'node_modules/precinct/node_modules/ts-api-utils': { version: '2.5.0', peerDependencies: { typescript: '>=4.8.4' } },
  } });
  const baselineRead = (overrides = {}) => async raw => {
    const url = new URL(raw);
    if (url.hostname === 'registry.npmjs.org') {
      const name = decodeURIComponent(url.pathname.slice(1).replace(/\/latest$/, ''));
      if (Object.hasOwn(overrides, name)) return overrides[name] ? { state: 'ok', data: overrides[name] } : { state: 'unavailable' };
      const metadata = name === 'typescript' ? { name, version: '7.1.2' } : name === '@astrojs/check'
        ? { name, version: '0.10.0', peerDependencies: { typescript: '^6.0.0 || ^7.0.0' } }
        : { name, version: '2.5.0', ...(name === 'ts-api-utils' ? { peerDependencies: { typescript: '>=4.8.4' } } : {}) };
      return { state: 'ok', data: metadata };
    }
    const issue = typescriptMigrationIssues.find(issue => issue.apiUrl === url.href);
    assert.ok(issue);
    const issueData = { number: issue.number, html_url: issue.url, repository_url: `https://api.github.com/repos/${issue.repository}`,
      state: 'closed', state_reason: 'completed' };
    return Object.hasOwn(overrides, issue.number) ? overrides[issue.number] ? { state: 'ok', data: { ...issueData, ...overrides[issue.number] } } : { state: 'unavailable' }
      : { state: 'ok', data: issueData };
  };
  const blocked = await loadTypeScriptMigrationStatus(locked, baselineRead({ 13505: { state: 'open', state_reason: null },
    '@volar/typescript': { name: '@volar/typescript', version: '2.4.36', peerDependencies: { typescript: '<7' } } }));
  assert.equal(blocked.installed, '6.0.3');
  assert.equal(blocked.target, '7.1.2');
  assert.equal(blocked.state, 'waiting');
  assert.equal(blocked.prepareAllowed, false);
  assert.equal(blocked.reviewAvailable, true);
  assert.deepEqual(blocked.packages[0].installed, ['5.9.3', '6.0.3']);
  assert.equal(blocked.packages.length, typescriptMigrationPackages.length);
  assert.equal(blocked.packages.find(pkg => pkg.name === 'ts-api-utils').peerSupport, 'accepts');
  assert.match(blocked.checkerRouteBlockers.join('\n'), /@volar\/typescript/);
  assert.match(blocked.blockers.join('\n'), /Netlify compiler API compatibility/);
  const same = await loadTypeScriptMigrationStatus(locked, baselineRead({ 13505: { state: 'open', state_reason: null },
    '@volar/typescript': { name: '@volar/typescript', version: '2.4.36', peerDependencies: { typescript: '<7' } } }), undefined, 'later');
  assert.equal(blocked.revision, same.revision);
  const review = await loadTypeScriptMigrationStatus(locked, baselineRead());
  assert.equal(review.state, 'review');
  assert.equal(review.prepareAllowed, true);
  assert.equal(review.candidateRoute, 'checker');
  assert.notEqual(review.revision, blocked.revision);
  const mapperPath = { '@astrojs/check': { name: '@astrojs/check', version: '0.9.12', peerDependencies: { typescript: '^5.0.0 || ^6.0.0' } },
    '@volar/typescript': { name: '@volar/typescript', version: '2.4.36', peerDependencies: { typescript: '<7' } } };
  const mapper = await loadTypeScriptMigrationStatus(locked, baselineRead(mapperPath));
  assert.equal(mapper.state, 'review');
  assert.equal(mapper.candidateRoute, 'mapper');
  assert.equal(mapper.prepareAllowed, true);
  assert.ok(mapper.checkerRouteBlockers.length);
  assert.match(mapper.guidance, /official Astro content mapper.*full website, TinaCMS and Netlify suite/);
  for (const missingMapper of [{ 18219: null }, { 18219: { state: 'open', state_reason: null } }, { 18219: { state_reason: 'duplicate' } },
    { '@astrojs/ts-content-mapper': null }, { '@typescript-eslint/typescript-estree': { name: '@typescript-eslint/typescript-estree', version: '8.77.0', peerDependencies: { typescript: '>=4.8.4 <6.1.0' } } }, { 13505: { state: 'open', state_reason: null } }, { 1051: { state_reason: 'duplicate' } }]) {
    assert.equal((await loadTypeScriptMigrationStatus(locked, baselineRead({ ...mapperPath, ...missingMapper }))).prepareAllowed, false);
  }
  for (const incomplete of [{ 13505: null }, { 13505: { html_url: 'https://unrelated.test' } }, { 13505: { state: 'closed', state_reason: 'duplicate' } },
    { '@netlify/zip-it-and-ship-it': null }, { '@astrojs/check': { name: 'not-check', version: '0.10.0' } }]) {
    const status = await loadTypeScriptMigrationStatus(locked, baselineRead(incomplete));
    assert.equal(status.prepareAllowed, false);
  }
  assert.equal((await loadTypeScriptMigrationStatus(locked, baselineRead(), '7.0.0')).prepareAllowed, false);
  const advanced = await loadTypeScriptMigrationStatus(locked, baselineRead({ typescript: { name: 'typescript', version: '7.2.0' } }), undefined, undefined, '7.1.2');
  assert.equal(advanced.target, '7.2.0');
  assert.equal(advanced.prepareAllowed, true);
  const installed = await loadTypeScriptMigrationStatus({ ...locked, typescriptToolchain: { ...locked.typescriptToolchain, rootTypeScript: '7.1.2' } }, baselineRead());
  assert.equal(installed.state, 'installed');
  assert.equal(installed.prepareAllowed, false);
  assert.equal(typeScriptPeerSupport('>=4.8.4 <6.1.0', '7.1.2'), 'excludes');
  assert.equal(typeScriptPeerSupport('>=4.8.4', '7.1.2'), 'accepts');
  assert.equal(typeScriptPeerSupport('~7.1.2', '7.1.2'), 'unknown');
});

test('TypeScript migration candidates require exact repository preparation, current main, target and successful full QA', async () => {
  const branch = `cms-migration/typescript-7-7.1.2-${previousSha}`;
  const compiler = { ...snapshot, compiler: { typescript: '6.0.3', checkerVersion: '0.9.12', checkerSpec: '^0.9.12', checkerPeer: '^5.0.0 || ^6.0.0' } };
  const candidate = pull(8, { branch, login: 'owner', title: 'Review compiler migration' });
  const qa = { ...run(501, candidateSha, branch, 'pull_request'), run_attempt: 1,
    pull_requests: [{ number: 8, head: { sha: candidateSha }, base: { sha: previousSha, ref: 'main' } }] };
  const receipt = { mainSha: previousSha, version: '7.1.2', observationRevision: 'b'.repeat(64), runId: 502, runAttempt: 1 };
  const prep = { sha: '4'.repeat(40), parents: [{ sha: previousSha }], commit: { tree: { sha: batchTree },
    message: `Prepare TypeScript 7 migration\n\nDALAYON_TYPESCRIPT7_PREPARATION_V1: ${JSON.stringify(receipt)}` } };
  const readyRun = { ...run(502, previousSha, 'main', 'workflow_dispatch'), name: 'Prepare TypeScript 7 migration', run_attempt: 1 };
  const fixtures = ({ preparation = prep, priorRun = readyRun, jobs = batchJobs, manifest = { devDependencies: { typescript: '7.1.2' } }, issueStates = {} } = {}) => {
    const base = fakeFetch({ pulls: [candidate], pullRuns: [qa], manifests: { [candidateSha]: manifest },
      checkerLatest: { name: '@astrojs/check', version: '0.10.0', peerDependencies: { typescript: '^6.0.0 || ^7.0.0' } }, issueStates });
    return async raw => {
      const url = new URL(raw);
      if (url.pathname.endsWith(`/commits/${previousSha}`)) return ok({ sha: previousSha, commit: { tree: { sha: batchTree } } });
      if (url.pathname.endsWith(`/compare/${previousSha}...${candidateSha}`)) return ok({ status: 'ahead', behind_by: 0, ahead_by: 2, total_commits: 2,
        base_commit: { sha: previousSha }, merge_base_commit: { sha: previousSha }, commits: [preparation, { sha: candidateSha }] });
      if (url.pathname.endsWith('/actions/runs/502/attempts/1')) return ok(priorRun);
      if (url.pathname.endsWith('/actions/runs/501/attempts/1/jobs')) return ok({ jobs });
      return base(raw);
    };
  };
  const eligible = (await loadSystemUpdateStatus(compiler, fixtures())).openRequests[0];
  assert.equal(eligible.candidateType, 'typescript-7');
  assert.equal(eligible.typescriptTarget, '7.1.2');
  assert.equal(eligible.stageEligible, false);
  assert.equal(eligible.migrationEligible, true);
  for (const invalid of [
    { preparation: { ...prep, commit: { ...prep.commit, tree: { sha: candidateSha } } } },
    { preparation: { ...prep, commit: { ...prep.commit, message: 'Forged branch' } } },
    { priorRun: { ...readyRun, conclusion: 'failure' } },
    { jobs: [{ ...batchJobs[0], steps: batchJobs[0].steps.slice(1) }] },
    { manifest: { devDependencies: { typescript: '^7.1.2' } } },
    { issueStates: { 13505: 'open' } },
  ]) assert.equal((await loadSystemUpdateStatus(compiler, fixtures(invalid))).openRequests[0].migrationEligible, false);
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

test('large canonical npm packuments preserve exact release evidence and limit retained metadata', async () => {
  const name = '@tinacms/graphql', version = '4.2.0', publication = '2026-12-29T06:10:18.000Z';
  const endpoint = `https://registry.npmjs.org/${encodeURIComponent(name)}`;
  const response = { name, 'dist-tags': { latest: version }, time: { '4.1.2': '2026-12-01T00:00:00Z', [version]: publication },
    versions: { [version]: { readme: 'x'.repeat(10_430_000) } } };
  const result = await readSystemUpdateJson(endpoint, async (url, options) => {
    assert.equal(url, endpoint);
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, undefined);
    return ok(response);
  });
  assert.deepEqual(result, { state: 'ok', data: { name, time: { [version]: publication }, 'dist-tags': { latest: version } } });

  for (const url of [endpoint + '/latest', endpoint + '/4.2.0', endpoint + '?extra=true',
    'https://registry.npmjs.org.evil/%40tinacms%2Fgraphql', 'https://registry.npmjs.org/@tinacms/graphql', 'https://api.github.com/repos/dalayon/example']) {
    assert.deepEqual(await readSystemUpdateJson(url, async () => ok(response)), { state: 'unavailable' });
  }
  for (const invalid of [{ ...response, name: '@wrong/graphql' }, { ...response, time: null }, { ...response, time: { [version]: 'unknown' } },
    { ...response, 'dist-tags': {} }]) {
    assert.deepEqual(await readSystemUpdateJson(endpoint, async () => ok(invalid)), { state: 'unavailable' });
  }
  assert.deepEqual(await readSystemUpdateJson(endpoint, async () => absent()), { state: 'missing' });
  assert.deepEqual(await readSystemUpdateJson(endpoint, async () => new Response('', { status: 503 })), { state: 'unavailable' });
  assert.deepEqual(await readSystemUpdateJson(endpoint, async () => { throw new Error('Registry unavailable'); }), { state: 'unavailable' });
  assert.deepEqual(await readSystemUpdateJson(endpoint, async () => new Response('{}', { headers: { 'Content-Length': String(33 * 1024 * 1024) } })), { state: 'unavailable' });
  let chunks = 0, cancelled = false;
  const chunk = new Uint8Array(1024 * 1024);
  assert.deepEqual(await readSystemUpdateJson(endpoint, async () => new Response(new ReadableStream({
    pull(controller) { if (++chunks <= 34) controller.enqueue(chunk); else controller.close(); },
    cancel() { cancelled = true; },
  }))), { state: 'unavailable' });
  assert.equal(cancelled, true, 'The decoded stream must stop at the larger cap even without a Content-Length header.');
});

test('large npm packument reads have bounded concurrency', async () => {
  let active = 0, peak = 0;
  const results = await Promise.all(Array.from({ length: 12 }, (_, index) => {
    const name = `fixture-${index}`;
    return readSystemUpdateJson(`https://registry.npmjs.org/${name}`, async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 10));
      active--;
      return ok({ name, 'dist-tags': { latest: '1.0.1' }, time: { '1.0.1': '2026-12-29T00:00:00Z' } });
    });
  }));
  assert.ok(results.every(result => result.state === 'ok'));
  assert.equal(peak, 4);
});

test('large npm metadata reaches dashboard Tina and full-stack cooldown controls', async () => {
  const targets = [
    { name: '@tinacms/mdx', from: '2.4.2', to: '2.4.3', size: 6_480_000 },
    { name: '@tinacms/graphql', from: '4.1.2', to: '4.2.0', size: 10_430_000 },
    { name: '@tinacms/schema-tools', from: '2.11.0', to: '2.11.1', size: 4_470_000 },
    { name: 'astro', from: '7.5.3', to: '7.5.5', size: 9_740_000 },
  ];
  const released = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
  const eligibleAt = new Date(Date.parse(released) + 3 * 24 * 60 * 60_000).toISOString();
  const fallback = fakeFetch({ branch: false });
  const fetcher = (mdxReleasedAt = released) => async raw => {
    const url = new URL(raw);
    if (url.host === 'registry.npmjs.org') {
      const name = decodeURIComponent(url.pathname.slice(1).replace(/\/latest$/, ''));
      const target = targets.find(item => item.name === name);
      if (target) {
        if (url.pathname.endsWith('/latest')) return ok({ name, version: target.to });
        return ok({ name, 'dist-tags': { latest: target.to },
          time: { [target.to]: name === targets[0].name ? mdxReleasedAt : released },
          versions: { [target.to]: { readme: 'x'.repeat(target.size) } } });
      }
    }
    return fallback(raw);
  };
  const build = { ...snapshot, commit: previousSha, versions: { ...snapshot.versions, ...Object.fromEntries(targets.map(target => [target.name, [target.from]])) },
    technologyStack: { dependencies: [targets[0], targets[3]].map(target => ({ name: target.name, kind: 'Development', spec: `^${target.from}`, installed: target.from })), transitiveCount: 0, incomplete: false } };
  const status = await loadSystemUpdateStatus(build, fetcher());
  for (const target of targets.slice(0, 3)) {
    const pkg = status.packages.find(pkg => pkg.name === target.name);
    assert.equal(pkg.state, 'available');
    assert.equal(pkg.cooldownState, 'waiting');
    assert.equal(pkg.eligibleAt, eligibleAt);
    assert.equal(pkg.maintenanceEligible, false);
  }
  for (const target of [targets[0], targets[3]]) {
    const pkg = status.technologyStack.dependencies.find(pkg => pkg.name === target.name);
    assert.equal(pkg.cooldownState, 'waiting');
    assert.equal(pkg.eligibleAt, eligibleAt);
  }
  const pastCooldown = new Date(Date.now() - 4 * 24 * 60 * 60_000).toISOString();
  const afterCooldown = await loadSystemUpdateStatus(build, fetcher(pastCooldown));
  const mdx = afterCooldown.packages.find(pkg => pkg.name === targets[0].name);
  assert.equal(mdx.cooldownState, 'eligible');
  assert.equal(mdx.maintenanceEligible, true);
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
