import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const bundle = await build({ entryPoints: ['src/editor/system-update-actions.ts'], bundle: true, write: false, platform: 'node', format: 'esm' });
const { dispatchSystemUpdate, parseSystemUpdateAction, getSystemUpdateActionAvailability } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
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
