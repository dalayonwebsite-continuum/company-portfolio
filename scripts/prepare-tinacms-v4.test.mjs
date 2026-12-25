import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readPrepareInputs, readOfficialLatest, prepareMigrationBranch } from './prepare-tinacms-v4.mjs';

const repository = 'dalayonwebsite-continuum/company-portfolio';
const main = 'a'.repeat(40);
const changed = 'b'.repeat(40);
const branch = 'cms-migration/v4-4.0.1';
const inputs = { packageName: '@tinacms/tinacms', version: '4.0.1', workflowSha: main, actors: ['owner'] };
const release = { name: inputs.packageName, version: inputs.version };

const ref = (branchName, sha) => ({ ref: 'refs/heads/' + branchName, object: { type: 'commit', sha } });
function fakeApi(options = {}) {
  const calls = [];
  let reads = 0;
  return {
    calls,
    async request(path, config = {}) {
      calls.push({ path, ...config });
      if (path === '/collaborators/owner/permission') return { permission: options.permission ?? 'admin' };
      if (path === '/git/ref/heads/main') return ref('main', options.advanced && ++reads > 1 ? changed : main);
      if (path === '/git/ref/heads/' + branch) return options.existing ? ref(branch, changed) : null;
      assert.equal(path, '/git/refs');
      assert.equal(config.method, 'POST');
      assert.deepEqual(config.body, { ref: 'refs/heads/' + branch, sha: main });
      return ref(branch, main);
    },
  };
}

function dispatch() {
  return { GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main', GITHUB_REPOSITORY: repository,
    GITHUB_SHA: main, GITHUB_ACTOR: 'owner', GITHUB_TRIGGERING_ACTOR: 'owner',
    V4_CORE_PACKAGE: inputs.packageName, EXPECTED_V4_VERSION: inputs.version };
}

test('requires explicit main dispatch and a stable v4 core version', () => {
  assert.deepEqual(readPrepareInputs(dispatch()), inputs);
  assert.throws(() => readPrepareInputs({ ...dispatch(), GITHUB_REF: 'refs/heads/cms-updates' }), /main only/);
  assert.throws(() => readPrepareInputs({ ...dispatch(), V4_CORE_PACKAGE: '@tinacms/cli' }), /official TinaCMS core/);
  assert.throws(() => readPrepareInputs({ ...dispatch(), EXPECTED_V4_VERSION: '4.0.0-beta.1' }), /stable version 4/);
});

test('reads only official core registry latest and rejects missing, prerelease, foreign or older releases', async () => {
  const respond = (body, status = 200) => async (url, config) => {
    assert.equal(url, 'https://registry.npmjs.org/%40tinacms%2Ftinacms/latest');
    assert.equal(config.redirect, 'error');
    assert.equal(config.headers.Authorization, undefined);
    return Response.json(body, { status });
  };
  assert.deepEqual(await readOfficialLatest(inputs.packageName, respond(release)), release);
  await assert.rejects(readOfficialLatest(inputs.packageName, respond({}, 404)), /No official/);
  for (const invalid of [{ ...release, version: '4.0.1-beta.2' }, { ...release, version: '3.15.4' }, { ...release, name: 'unofficial' }]) {
    await assert.rejects(readOfficialLatest(inputs.packageName, respond(invalid)), /stable TinaCMS v4 core/);
  }
});

test('creates just the isolated migration branch from the exact current main', async () => {
  const api = fakeApi();
  assert.deepEqual(await prepareMigrationBranch(api, inputs, async () => release), { state: 'created', branch, sha: main, release });
  assert.equal(api.calls.filter(call => call.method === 'POST').length, 1);
});

test('keeps an existing migration branch and its work on retry', async () => {
  const api = fakeApi({ existing: true });
  assert.deepEqual(await prepareMigrationBranch(api, inputs, async () => release), { state: 'existing', branch, sha: changed, release });
  assert.equal(api.calls.some(call => call.method === 'POST'), false);
});

test('rejects unauthorized, stale-main, missing and changed-release attempts without writing', async () => {
  for (const [api, altered, fetchRelease, reason] of [
    [fakeApi({ permission: 'write' }), inputs, async () => release, /administrator/],
    [fakeApi(), { ...inputs, workflowSha: changed }, async () => release, /Main advanced/],
    [fakeApi({ advanced: true }), inputs, async () => release, /Main advanced during/],
    [fakeApi(), inputs, async () => { throw new Error('Release unavailable'); }, /Release unavailable/],
    [fakeApi(), inputs, async () => ({ ...release, version: '4.0.2' }), /changed/],
  ]) {
    await assert.rejects(prepareMigrationBranch(api, altered, fetchRelease), reason);
    assert.equal(api.calls.some(call => call.method === 'POST' || call.method === 'PATCH'), false);
  }
});

test('migration branches cannot run the Netlify build command even if an ignore rule is bypassed', () => {
  const build = fileURLToPath(new URL('./build-netlify.mjs', import.meta.url));
  for (const names of [{ CONTEXT: 'deploy-preview', HEAD: branch }, { CONTEXT: 'branch-deploy', BRANCH: branch }]) {
    const result = spawnSync(process.execPath, [build], {
      encoding: 'utf8', env: { ...names, TINA_TOKEN: 'synthetic-fake-token', NEXT_PUBLIC_TINA_CLIENT_ID: 'synthetic-client' },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /migration candidates run GitHub QA before deployment/);
    assert.doesNotMatch(result.stdout + result.stderr, /synthetic-fake-token/);
  }
});

test('Netlify candidate ignore rules block migration branches and preserve the staging and ordinary preview routes', { skip: process.platform === 'win32' }, () => {
  const config = readFileSync(new URL('../netlify.toml', import.meta.url), 'utf8');
  const ignore = name => JSON.parse(config.match(new RegExp('\\[context\\.' + name + '\\]\\r?\\nignore = ("[^\\n]*")'))[1]);
  const run = (name, environment) => spawnSync('/bin/sh', ['-c', ignore(name)], { env: environment }).status;
  assert.equal(run('deploy-preview', { HEAD: branch }), 0);
  assert.equal(run('branch-deploy', { BRANCH: branch }), 0);
  assert.equal(run('branch-deploy', { HEAD: branch }), 0);
  assert.equal(run('deploy-preview', { HEAD: 'dependabot/npm-and-yarn/tinacms' }), 0);
  assert.equal(run('deploy-preview', { HEAD: 'ordinary-preview' }), 1);
  assert.equal(run('branch-deploy', { BRANCH: 'cms-updates', HEAD: 'cms-updates' }), 1);
});
