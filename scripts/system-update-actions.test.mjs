import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { readRetestInputs, retestSystemUpdate } from './retest-system-update.mjs';

const bundle = await build({ entryPoints: ['src/editor/system-update-actions.ts'], bundle: true, write: false, platform: 'node', format: 'esm' });
const { dispatchSystemUpdate, parseSystemUpdateAction, getSystemUpdateActionAvailability, validateSystemUpdateAction } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
const sha = 'a'.repeat(40);

test('only fixed prepare and exact candidate approval payloads are accepted', () => {
  assert.deepEqual(parseSystemUpdateAction('{"action":"prepare"}'), { action: 'prepare' });
  assert.deepEqual(parseSystemUpdateAction(JSON.stringify({ action: 'approve', sha })), { action: 'approve', sha });
  for (const input of [{ action: 'publish' }, { action: 'prepare', ref: 'main' }, { action: 'approve', sha: 'main' },
    { action: 'approve', sha, workflow: 'other' }, [], null]) assert.equal(parseSystemUpdateAction(JSON.stringify(input)), undefined);
});

test('owner cloud controls dispatch only exact versions, keep known blocked updates pending and allow cancellation without registry evidence', async () => {
  const approve = { action: 'owner-approve-version', name: 'astro', from: '7.5.3', to: '7.5.5' };
  const cancel = { ...approve, action: 'owner-cancel-version' };
  const exact = { name: approve.name, from: approve.from, to: approve.to };
  for (const action of [approve, cancel]) assert.deepEqual(parseSystemUpdateAction(JSON.stringify(action)), action);
  for (const action of [{ ...approve, to: 'latest' }, { ...approve, ref: 'main' }, { ...approve, to: '8.0.0' },
    { ...approve, name: '@tinacms/graphql', from: '4.1.2', to: '4.2.0' }]) assert.equal(parseSystemUpdateAction(JSON.stringify(action)), undefined);
  const evidence = { currentMain: sha, githubState: 'available', packages: [], mainVersions: { astro: approve.from }, technologyStack: { mainSha: sha,
    dependencies: [{ name: 'astro', installed: approve.from, latest: approve.to, state: 'available', path: 'batch', cooldownState: 'waiting', eligibleAt: '2027-01-02T00:00:00Z' }] } };
  assert.equal(validateSystemUpdateAction(approve, evidence), undefined);
  assert.ok(validateSystemUpdateAction({ ...approve, to: '7.5.6' }, evidence));
  assert.ok(validateSystemUpdateAction(approve, { ...evidence, mainVersions: { astro: '7.5.4' } }));
  assert.equal(validateSystemUpdateAction(cancel, { githubState: 'unavailable' }), undefined);
  const requests = [];
  const fetcher = async (url, options) => { requests.push({ url, body: JSON.parse(options.body) }); return Response.json({ workflow_run_id: 21 }); };
  assert.equal(await dispatchSystemUpdate(approve, 'test-token', fetcher), undefined);
  assert.deepEqual(await dispatchSystemUpdate(approve, 'test-token', fetcher, sha), { runId: 21 });
  assert.deepEqual(await dispatchSystemUpdate(cancel, 'test-token', fetcher), { runId: 21 });
  assert.ok(requests.every(request => request.url.endsWith('/owner-cloud-update-approval.yml/dispatches') && request.body.ref === 'main'));
  assert.deepEqual(requests[0].body.inputs, { operation: 'approve', expected_main_sha: sha, targets_json: JSON.stringify([exact]) });
  assert.deepEqual(requests[1].body.inputs, { operation: 'cancel', expected_main_sha: '', targets_json: JSON.stringify([exact]) });
});

test('Actions connection is restricted to main production builds and disabled in staging', () => {
  const env = { DALAYON_SYSTEM_UPDATE_ACTIONS_TOKEN: 'test-token' };
  const build = { branch: 'main', context: 'production', commit: sha };
  assert.equal(getSystemUpdateActionAvailability(build, env).configured, true);
  assert.equal(getSystemUpdateActionAvailability({ ...build, branch: 'cms-updates' }, env).configured, false);
  assert.equal(getSystemUpdateActionAvailability({ ...build, context: 'deploy-preview' }, env).configured, false);
  assert.equal(getSystemUpdateActionAvailability(build, {}).configured, false);
});

test('only the trusted prepare and approval actions dispatch against main', async () => {
  const requests = [];
  const fetcher = async (url, options) => { requests.push({ url, options }); return new Response(null, { status: 204 }); };
  assert.deepEqual(await dispatchSystemUpdate({ action: 'prepare' }, 'test-token', fetcher), {});
  assert.deepEqual(await dispatchSystemUpdate({ action: 'approve', sha }, 'test-token', fetcher), {});
  assert.match(requests[0].url, /company-portfolio\/actions\/workflows\/update-all\.yml\/dispatches$/);
  assert.deepEqual(JSON.parse(requests[0].options.body), { ref: 'main', return_run_details: true });
  assert.match(requests[1].url, /company-portfolio\/actions\/workflows\/approve-update-all\.yml\/dispatches$/);
  assert.deepEqual(JSON.parse(requests[1].options.body), { ref: 'main', return_run_details: true, inputs: { expected_head_sha: sha, approve_combined_update: true } });
  assert.ok(requests.every(({ options }) => options.redirect === 'error' && options.method === 'POST'));
});

test('individual approval and private release use exact whitelisted inputs only', async () => {
  const requests = [];
  const fetcher = async (url, options) => { requests.push({ url, options }); return new Response(null, { status: 204 }); };
  const major = { action: 'stage-major', sha, number: 42 };
  const compiler = { action: 'stage-compiler', sha, version: '7.1.2' };
  const actions = { action: 'review-actions', sha, number: 43 };
  const release = { action: 'prepare-release', sha, deployId: 'c'.repeat(24), previousDeployId: 'd'.repeat(24) };
  const apply = { action: 'apply-release', sha, baseSha: 'b'.repeat(40), number: 44 };
  for (const action of [major, compiler, actions, release, apply]) {
    assert.deepEqual(parseSystemUpdateAction(JSON.stringify(action)), action);
    assert.deepEqual(await dispatchSystemUpdate(action, 'test-token', fetcher), {});
    assert.equal(parseSystemUpdateAction(JSON.stringify({ ...action, ref: 'main' })), undefined);
  }
  assert.equal(parseSystemUpdateAction(JSON.stringify({ ...major, number: '42' })), undefined);
  assert.equal(parseSystemUpdateAction(JSON.stringify({ ...release, previousDeployId: release.deployId })), undefined);
  assert.equal(parseSystemUpdateAction(JSON.stringify({ ...release, deployId: 'not-a-deploy' })), undefined);
  assert.match(requests[0].url, /\/stage-system-update\.yml\/dispatches$/);
  assert.deepEqual(JSON.parse(requests[0].options.body).inputs, { pull_request_number: '42', expected_head_sha: sha, candidate_type: 'technology-major', reviewed_migration: true });
  assert.deepEqual(JSON.parse(requests[1].options.body).inputs, { expected_head_sha: sha, candidate_type: 'typescript-7-auto', reviewed_migration: true, expected_typescript_version: '7.1.2' });
  assert.match(requests[2].url, /\/review-github-actions\.yml\/dispatches$/);
  assert.match(requests[3].url, /\/prepare-system-release\.yml\/dispatches$/);
  assert.deepEqual(JSON.parse(requests[3].options.body).inputs, { expected_staging_sha: sha, verified_netlify_deploy_id: release.deployId, approve_private_release: true, previous_ready_netlify_deploy_id: release.previousDeployId });
  assert.match(requests[4].url, /\/apply-system-release\.yml\/dispatches$/);
  assert.deepEqual(JSON.parse(requests[4].options.body).inputs, { pull_request_number: '44', expected_head_sha: sha, expected_base_sha: apply.baseSha, approve_apply: true });
  assert.ok(requests.every(request => JSON.parse(request.options.body).ref === 'main'));
});

test('dispatch tracking accepts only a valid exact workflow run ID without redispatch', async () => {
  let calls = 0;
  const fetcher = async () => { calls++; return Response.json({ workflow_run_id: 12345 }); };
  assert.deepEqual(await dispatchSystemUpdate({ action: 'prepare' }, 'test-token', fetcher), { runId: 12345 });
  assert.equal(calls, 1);
  for (const reply of [{ workflow_run_id: '12345' }, { workflow_run_id: -1 }, { unrelated: 12345 }]) {
    assert.deepEqual(await dispatchSystemUpdate({ action: 'prepare' }, 'test-token', async () => Response.json(reply)), {});
  }
  assert.equal(await dispatchSystemUpdate({ action: 'prepare' }, 'test-token', async () => new Response(null, { status: 422 })), undefined);
});

const feedbackBundle = await build({ entryPoints: ['src/editor/system-update-feedback.ts'], bundle: true, write: false, platform: 'node', format: 'esm' });
const { getSystemUpdateFeedback, isPendingSystemUpdate } = await import(`data:text/javascript;base64,${Buffer.from(feedbackBundle.outputFiles[0].contents).toString('base64')}`);
const runId = 12345;
const runUrl = `https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/${runId}`;
const startedAt = Date.now();
const pendingUpdate = { action: 'prepare', runId, baseSha: sha, startedAt };
const batchFeedback = { currentMain: sha, githubState: 'available', checkedAt: new Date().toISOString(), activity: [{ kind: 'update-all.yml', url: runUrl, sha, state: 'success' }],
  batch: { state: 'testing', preparationUrl: runUrl, report: { runId, mainSha: sha } } };

test('Update All feedback stays pending until the exact combined test results are known', () => {
  assert.ok(isPendingSystemUpdate(pendingUpdate));
  assert.equal(isPendingSystemUpdate({ ...pendingUpdate, runId: undefined }), false);
  assert.equal(getSystemUpdateFeedback(pendingUpdate, batchFeedback).tone, 'pending');
  const feedbackFor = state => getSystemUpdateFeedback(pendingUpdate, { ...batchFeedback, batch: { ...batchFeedback.batch, state } });
  assert.equal(feedbackFor('ready').tone, 'success');
  assert.equal(feedbackFor('failed').tone, 'failed');
  assert.equal(feedbackFor('no-updates').tone, 'info');
  assert.equal(feedbackFor('blocked').tone, 'warning');
  assert.equal(getSystemUpdateFeedback(pendingUpdate, { ...batchFeedback, batch: { ...batchFeedback.batch, state: 'ready', preparationUrl: runUrl + '6' } }).tone, 'pending');
  assert.equal(getSystemUpdateFeedback(pendingUpdate, { ...batchFeedback, batch: { ...batchFeedback.batch, state: 'ready', report: { runId: runId + 1, mainSha: sha } } }).tone, 'pending');
  assert.equal(getSystemUpdateFeedback(pendingUpdate, { ...batchFeedback, currentMain: 'b'.repeat(40) }).tone, 'warning');
});

test('owner workflow outcomes require matching run, workflow and main revision', () => {
  const pending = { ...pendingUpdate, action: 'apply-release', candidateSha: 'b'.repeat(40), number: 42 };
  const activity = { kind: 'apply-system-release.yml', url: runUrl, sha, state: 'success' };
  const state = run => getSystemUpdateFeedback(pending, { ...batchFeedback, currentMain: 'c'.repeat(40), activity: [run] });
  assert.equal(state(activity).tone, 'success');
  assert.equal(state({ ...activity, sha: 'b'.repeat(40) }).tone, 'pending');
  assert.equal(state({ ...activity, kind: 'stage-system-update.yml' }).tone, 'pending');
  assert.equal(state({ ...activity, url: runUrl + '6' }).tone, 'pending');
  assert.equal(state({ ...activity, state: 'failure' }).tone, 'failed');
  assert.equal(state({ ...activity, state: 'cancelled' }).tone, 'warning');
  assert.equal(getSystemUpdateFeedback(pending, undefined, startedAt + 91 * 60_000).tone, 'warning');
});

test('owner actions fail closed against stale evidence or changed candidate scope', () => {
  const currentMain = 'b'.repeat(40);
  const candidate = { number: 42, sha, state: 'open', candidateType: 'technology-major', migrationEligible: true, qa: { state: 'passed' },
    dependencyScopeState: 'verified', dependencyScope: { baseSha: currentMain, changes: [{ name: 'astro', from: '7.0.0', to: '8.0.0' }] } };
  const status = { currentMain, githubState: 'available', openRequests: [candidate], batch: { state: 'not-run' },
    automaticTypeScript: { state: 'ready', sha, version: '7.1.2', qa: { state: 'passed' } },
    staging: { state: 'available', sha, mainSha: currentMain, mainFreshness: 'current', qa: { state: 'passed' }, preview: 'verified' } };
  const major = { action: 'stage-major', sha, number: 42 };
  assert.equal(validateSystemUpdateAction(major, status), undefined);
  assert.ok(validateSystemUpdateAction(major, { ...status, currentMain: 'f'.repeat(40) }));
  assert.ok(validateSystemUpdateAction(major, { ...status, openRequests: [{ ...candidate, dependencyScopeState: 'unverified' }] }));
  assert.ok(validateSystemUpdateAction({ ...major, sha: 'c'.repeat(40) }, status));
  assert.ok(validateSystemUpdateAction(major, { ...status, githubState: 'unavailable' }));
  const compiler = { action: 'stage-compiler', sha, version: '7.1.2' };
  assert.equal(validateSystemUpdateAction(compiler, status), undefined);
  assert.ok(validateSystemUpdateAction(compiler, { ...status, automaticTypeScript: { ...status.automaticTypeScript, state: 'waiting' } }));
  const release = { action: 'prepare-release', sha, deployId: 'd'.repeat(24) };
  assert.equal(validateSystemUpdateAction(release, status), undefined);
  assert.ok(validateSystemUpdateAction(release, { ...status, staging: { ...status.staging, preview: 'unverified' } }));
  assert.ok(validateSystemUpdateAction(release, { ...status, staging: { ...status.staging, appliedRelease: { sha } } }));
  const prepared = { number: 45, sha: 'c'.repeat(40), state: 'open', branch: `cms-release/${sha}-100-1`, qa: { state: 'passed' },
    releaseCandidate: { baseSha: currentMain, stagingSha: sha, deploymentId: release.deployId, preparationUrl: 'https://github.com/...' } };
  const apply = { action: 'apply-release', sha: prepared.sha, baseSha: currentMain, number: prepared.number };
  const readyStatus = { ...status, openRequests: [prepared] };
  assert.equal(validateSystemUpdateAction(apply, readyStatus), undefined);
  for (const changed of [{ currentMain: 'f'.repeat(40) }, { openRequests: [{ ...prepared, qa: { state: 'stale' } }] },
    { openRequests: [{ ...prepared, releaseCandidate: undefined }] }, { staging: { ...status.staging, sha: 'f'.repeat(40) } },
    { openRequests: [{ ...prepared, releaseReason: 'unverified' }] }]) assert.ok(validateSystemUpdateAction(apply, { ...readyStatus, ...changed }));
});

test('maintenance and retest dispatches accept only their fixed scopes and current immutable targets', async () => {
  const actions = [{ action: 'prepare-maintenance', mode: 'all' }, { action: 'prepare-maintenance', mode: 'package', name: '@tinacms/graphql' },
    { action: 'prepare-maintenance', mode: 'security', name: 'zod' }, { action: 'retest', target: 'main', sha }, { action: 'retest', target: 'stage', sha },
    { action: 'retest', target: 'batch', sha }, { action: 'retest', target: 'request', sha, number: 42 }];
  const currentMain = 'b'.repeat(40);
  const requests = [];
  const fetcher = async (url, options) => { requests.push({ url, payload: JSON.parse(options.body) }); return Response.json({ workflow_run_id: 12345 }); };
  for (const action of actions) {
    assert.deepEqual(parseSystemUpdateAction(JSON.stringify(action)), action);
    assert.deepEqual(await dispatchSystemUpdate(action, 'test-token', fetcher, currentMain), { runId: 12345 });
    assert.equal(parseSystemUpdateAction(JSON.stringify({ ...action, ref: 'arbitrary' })), undefined);
  }
  for (const input of [{ action: 'prepare-maintenance', mode: 'package' }, { action: 'prepare-maintenance', mode: 'all', name: 'zod' },
    { action: 'prepare-maintenance', mode: 'security', name: '../zod' }, { action: 'prepare-maintenance', mode: 'package', name: 'https://example.com/x' },
    { action: 'retest', target: 'release', sha }, { action: 'retest', target: 'request', sha }, { action: 'retest', target: 'stage', sha, number: 42 }]) {
    assert.equal(parseSystemUpdateAction(JSON.stringify(input)), undefined);
  }
  assert.deepEqual(requests[0].payload.inputs, { maintenance_mode: 'all', package_name: '' });
  assert.deepEqual(requests[1].payload.inputs, { maintenance_mode: 'package', package_name: '@tinacms/graphql' });
  assert.deepEqual(requests[2].payload.inputs, { maintenance_mode: 'security', package_name: 'zod' });
  assert.match(requests[6].url, /\/retest-system-update\.yml\/dispatches$/);
  assert.deepEqual(requests[6].payload.inputs, { target: 'request', expected_head_sha: sha, expected_main_sha: currentMain, pull_request_number: '42' });
  assert.equal(await dispatchSystemUpdate(actions[3], 'test-token', fetcher), undefined);
});

test('maintenance preparation and retest reject cooldown, separate paths, mismatched audits and stale identities', () => {
  const currentMain = 'b'.repeat(40);
  const direct = { name: 'astro', installed: '7.5.3', state: 'available', path: 'batch', cooldownState: 'eligible' };
  const status = { currentMain, githubState: 'available', packages: [{ name: '@tinacms/graphql', maintenanceEligible: true }], mainVersions: { astro: '7.5.3' },
    technologyStack: { mainSha: currentMain, dependencies: [direct] }, batch: { state: 'failed', sha, report: { mainSha: currentMain }, qa: { state: 'failed' } },
    mainQa: { state: 'failed' }, staging: { state: 'available', sha, mainSha: currentMain, mainFreshness: 'current', qa: { state: 'failed' } },
    openRequests: [{ state: 'open', number: 42, sha, retestEligible: true, qa: { state: 'failed' } }] };
  const packageAction = { action: 'prepare-maintenance', mode: 'package', name: 'astro' };
  assert.equal(validateSystemUpdateAction(packageAction, status), undefined);
  assert.equal(validateSystemUpdateAction({ ...packageAction, name: '@tinacms/graphql' }, status), undefined);
  for (const change of [{ cooldownState: 'waiting' }, { path: 'major' }, { path: 'typescript' }]) {
    assert.ok(validateSystemUpdateAction(packageAction, { ...status, technologyStack: { ...status.technologyStack, dependencies: [{ ...direct, ...change }] } }));
  }
  assert.ok(validateSystemUpdateAction(packageAction, { ...status, mainVersions: { astro: '7.5.4' } }));
  assert.ok(validateSystemUpdateAction({ action: 'prepare-maintenance', mode: 'all' }, { ...status, batch: { state: 'testing' } }));
  const repair = { action: 'prepare-maintenance', mode: 'security', name: 'zod' };
  const audit = { state: 'passed', sha: currentMain, findings: [{ name: 'zod', category: 'accepted' }] };
  assert.equal(validateSystemUpdateAction(repair, status, audit), undefined);
  for (const name of ['tar', 'minimatch']) assert.equal(validateSystemUpdateAction({ ...repair, name }, status, { ...audit, findings: [{ name, category: 'other' }] }), undefined);
  assert.ok(validateSystemUpdateAction(repair, status, { ...audit, sha }));
  assert.ok(validateSystemUpdateAction(repair, status, { ...audit, state: 'unverified' }));
  assert.ok(validateSystemUpdateAction(repair, status, { ...audit, findings: [] }));
  assert.equal(validateSystemUpdateAction({ action: 'retest', target: 'main', sha: currentMain }, status), undefined);
  assert.equal(validateSystemUpdateAction({ action: 'retest', target: 'stage', sha }, status), undefined);
  assert.equal(validateSystemUpdateAction({ action: 'retest', target: 'batch', sha }, status), undefined);
  assert.equal(validateSystemUpdateAction({ action: 'retest', target: 'request', sha, number: 42 }, status), undefined);
  assert.ok(validateSystemUpdateAction({ action: 'retest', target: 'stage', sha }, { ...status, staging: { ...status.staging, mainFreshness: 'behind' } }));
  assert.ok(validateSystemUpdateAction({ action: 'retest', target: 'request', sha, number: 43 }, status));
  assert.ok(validateSystemUpdateAction({ action: 'retest', target: 'request', sha, number: 42 }, { ...status, openRequests: [{ ...status.openRequests[0], retestEligible: false }] }));
});

test('maintenance feedback requires exact selection receipt, and Retest waits for actual wrapper completion', () => {
  const maintenance = { ...pendingUpdate, action: 'prepare-maintenance', mode: 'security', name: 'zod' };
  assert.ok(isPendingSystemUpdate(maintenance));
  const batch = { ...batchFeedback.batch, report: { ...batchFeedback.batch.report, maintenanceMode: 'security', maintenancePackage: 'zod' } };
  assert.equal(getSystemUpdateFeedback(maintenance, { ...batchFeedback, batch: { ...batch, state: 'ready' } }).tone, 'success');
  assert.equal(getSystemUpdateFeedback(maintenance, { ...batchFeedback, batch: { ...batch, state: 'no-updates' } }).tone, 'warning');
  assert.equal(getSystemUpdateFeedback(maintenance, { ...batchFeedback, batch: { ...batch, state: 'ready', report: { ...batch.report, maintenancePackage: 'other' } } }).tone, 'pending');
  const retest = { ...pendingUpdate, action: 'retest', target: 'main', candidateSha: sha };
  assert.ok(isPendingSystemUpdate(retest));
  const activity = { kind: 'retest-system-update.yml', url: runUrl, sha };
  assert.equal(getSystemUpdateFeedback(retest, { ...batchFeedback, activity: [{ ...activity, state: 'in_progress' }] }).tone, 'pending');
  assert.equal(getSystemUpdateFeedback(retest, { ...batchFeedback, activity: [{ ...activity, state: 'success' }] }).tone, 'success');
  assert.equal(getSystemUpdateFeedback(retest, { ...batchFeedback, activity: [{ ...activity, state: 'failure' }] }).tone, 'failed');
});

const retestEnv = { RETEST_TARGET: 'main', EXPECTED_HEAD_SHA: sha, EXPECTED_MAIN_SHA: sha, GITHUB_SHA: sha, GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_REPOSITORY: 'dalayonwebsite-continuum/company-portfolio', GITHUB_REF: 'refs/heads/main', GITHUB_ACTOR: 'DalayonOwner', GITHUB_TRIGGERING_ACTOR: 'DalayonOwner' };
const requiredRetestSteps = ['Verify checked-out revision', 'Install locked dependencies', 'Test the security policy', 'Test the staging policy',
  'Evaluate production and development advisories', 'Install Chromium for browser checks', 'Run isolated update compatibility tests'];
const qaFile = '.github/workflows/system-updates.yml';
function retestMock({ target = 'main', admin = true, failure = false, mismatch = false, active = false, changedWorkflow = false } = {}) {
  const repository = retestEnv.GITHUB_REPOSITORY;
  const head = target === 'main' ? sha : 'b'.repeat(40);
  const branch = target === 'request' ? 'dependabot/npm_and_yarn/example' : target === 'stage' ? 'cms-updates' : 'main';
  const pull = { number: 42, head: { ref: branch, sha: head, repo: { full_name: repository } }, base: { ref: 'main', sha, repo: { full_name: repository } },
    state: 'open', draft: false, user: { login: 'dependabot[bot]', type: 'Bot' } };
  const run = { id: 100, workflow_id: 20, name: 'System Updates QA', head_sha: head, head_branch: branch, head_repository: { full_name: repository },
    event: target === 'request' ? 'pull_request' : 'workflow_dispatch', pull_requests: target === 'request' ? [pull] : [],
    created_at: '2026-12-30T00:00:00Z', run_attempt: target === 'request' ? 2 : 1, status: 'completed', conclusion: 'success' };
  const writes = [];
  const api = { async request(path, options = {}) {
    if (options.method === 'POST') {
      writes.push({ path, body: options.body });
      if (path.endsWith('/dispatches')) return { workflow_run_id: 100 };
      if (path === '/actions/runs/100/rerun') return null;
      throw new Error('Unexpected write: ' + path);
    }
    if (path.endsWith('/permission')) return { permission: admin ? 'admin' : 'write' };
    if (path === '/git/ref/heads/main') return { ref: 'refs/heads/main', object: { type: 'commit', sha } };
    if (path === '/git/ref/heads/' + branch) return { ref: 'refs/heads/' + branch, object: { type: 'commit', sha: head } };
    if (path === '/pulls/42') return pull;
    if (path.startsWith('/compare/')) return { status: 'ahead', behind_by: 0, base_commit: { sha }, merge_base_commit: { sha } };
    if (path.startsWith('/contents/' + qaFile)) return { type: 'file', path: qaFile, sha: changedWorkflow && path.endsWith(head) && head !== sha ? head : sha };
    if (path === '/actions/workflows/system-updates.yml') return { id: 20, path: qaFile, state: 'active' };
    if (path.startsWith('/actions/workflows/system-updates.yml/runs?')) {
      const workflow_runs = target === 'request' || active ? [{ ...run, run_attempt: 1, status: active ? 'in_progress' : 'completed' }] : [];
      return { total_count: workflow_runs.length, workflow_runs };
    }
    if (path.endsWith('/jobs?per_page=100')) return { total_count: 1, jobs: [{ name: 'Compatibility and security', conclusion: 'success', steps: requiredRetestSteps.map(name => ({ name, conclusion: 'success' })) }] };
    if (path === '/actions/runs/100/attempts/' + run.run_attempt) return { ...run, head_sha: mismatch ? 'c'.repeat(40) : head, conclusion: failure ? 'failure' : 'success' };
    throw new Error('Unexpected read: ' + path);
  } };
  const inputs = readRetestInputs({ ...retestEnv, RETEST_TARGET: target, EXPECTED_HEAD_SHA: head, ...(target === 'request' ? { RETEST_PR: '42' } : {}) });
  return { api, inputs, writes };
}

test('trusted retest dispatches only the known QA branch or reruns the exact PR attempt and checks all required jobs', async () => {
  for (const target of ['main', 'stage', 'request']) {
    const mock = retestMock({ target });
    const result = await retestSystemUpdate(mock.api, mock.inputs, async () => {});
    assert.deepEqual(result, { runId: 100, attempt: target === 'request' ? 2 : 1 });
    assert.equal(mock.writes.length, 1);
    assert.equal(mock.writes[0].path, target === 'request' ? '/actions/runs/100/rerun' : '/actions/workflows/system-updates.yml/dispatches');
  }
  assert.throws(() => readRetestInputs({ ...retestEnv, GITHUB_REF: 'refs/heads/other' }), /DALAYON main/);
  assert.throws(() => readRetestInputs({ ...retestEnv, RETEST_TARGET: 'other' }), /approved retest target/);
  assert.throws(() => readRetestInputs({ ...retestEnv, RETEST_PR: '42' }), /Invalid pull request/);
});

test('trusted retest rejects unverified access, changed QA workflow, active tests, failed results and mismatched exact run', async () => {
  for (const options of [{ admin: false }, { active: true }, { target: 'stage', changedWorkflow: true }]) {
    const mock = retestMock(options);
    await assert.rejects(retestSystemUpdate(mock.api, mock.inputs, async () => {}));
    assert.equal(mock.writes.length, 0);
  }
  for (const options of [{ failure: true }, { mismatch: true }]) {
    const mock = retestMock(options);
    await assert.rejects(retestSystemUpdate(mock.api, mock.inputs, async () => {}));
    assert.equal(mock.writes.length, 1);
  }
});
