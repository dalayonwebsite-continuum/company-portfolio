import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const bundle = await build({ entryPoints: ['src/editor/system-update-actions.ts'], bundle: true, write: false, platform: 'node', format: 'esm' });
const { dispatchSystemUpdate, parseSystemUpdateAction, getSystemUpdateActionAvailability, validateSystemUpdateAction } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
const sha = 'a'.repeat(40);

test('only fixed prepare and exact candidate approval payloads are accepted', () => {
  assert.deepEqual(parseSystemUpdateAction('{"action":"prepare"}'), { action: 'prepare' });
  assert.deepEqual(parseSystemUpdateAction(JSON.stringify({ action: 'approve', sha })), { action: 'approve', sha });
  for (const input of [{ action: 'publish' }, { action: 'prepare', ref: 'main' }, { action: 'approve', sha: 'main' },
    { action: 'approve', sha, workflow: 'other' }, [], null]) assert.equal(parseSystemUpdateAction(JSON.stringify(input)), undefined);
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
  assert.equal(await dispatchSystemUpdate({ action: 'prepare' }, 'test-token', fetcher), true);
  assert.equal(await dispatchSystemUpdate({ action: 'approve', sha }, 'test-token', fetcher), true);
  assert.match(requests[0].url, /company-portfolio\/actions\/workflows\/update-all\.yml\/dispatches$/);
  assert.deepEqual(JSON.parse(requests[0].options.body), { ref: 'main' });
  assert.match(requests[1].url, /company-portfolio\/actions\/workflows\/approve-update-all\.yml\/dispatches$/);
  assert.deepEqual(JSON.parse(requests[1].options.body), { ref: 'main', inputs: { expected_head_sha: sha, approve_combined_update: true } });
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
    assert.equal(await dispatchSystemUpdate(action, 'test-token', fetcher), true);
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
