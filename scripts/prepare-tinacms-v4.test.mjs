import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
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
      if (path === '/actions/workflows/auto-review-technology.yml') return { id: 42, name: 'Technology stack automatic review', path: '.github/workflows/auto-review-technology.yml' };
      if (path === '/actions/runs/51/attempts/1') return { id: 51, run_attempt: 1, workflow_id: 42, head_sha: options.staleSource ? changed : main,
        head_branch: 'main', head_repository: { full_name: repository }, event: 'workflow_run', status: 'in_progress' };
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

test('only exact trusted automatic review can prepare after verified cooldown and existing branches remain untouched', async () => {
  const automated = { ...dispatch(), GITHUB_ACTOR: 'github-actions[bot]', GITHUB_TRIGGERING_ACTOR: 'github-actions[bot]',
    AUTO_REVIEW_RUN: '51', AUTO_REVIEW_ATTEMPT: '1', AUTO_MAIN_SHA: main };
  const data = readPrepareInputs(automated);
  assert.deepEqual(data.automatic, { runId: 51, attempt: 1 });
  assert.throws(() => readPrepareInputs({ ...automated, AUTO_MAIN_SHA: changed }), /trusted automatic review/);
  const early = fakeApi();
  await assert.rejects(prepareMigrationBranch(early, data, async () => release, async () => false), /cooldown/);
  assert.equal(early.calls.some(call => call.method === 'POST'), false);
  const stale = fakeApi({ staleSource: true });
  await assert.rejects(prepareMigrationBranch(stale, data, async () => release, async () => true), /source run/);
  assert.equal(stale.calls.some(call => call.method === 'POST'), false);
  const eligible = fakeApi();
  assert.equal((await prepareMigrationBranch(eligible, data, async () => release, async () => true)).state, 'created');
  assert.equal(eligible.calls.filter(call => call.method === 'POST').length, 1);
  const preserved = fakeApi({ existing: true });
  assert.equal((await prepareMigrationBranch(preserved, data, async () => release, async () => true)).state, 'existing');
  assert.equal(preserved.calls.some(call => call.method === 'POST'), false);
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

function netlifyIgnoreRule(name) {
  const config = readFileSync(new URL('../netlify.toml', import.meta.url), 'utf8').split(/\r?\n/);
  const section = config.findIndex(line => line.trim() === `[context.${name}]`);
  assert.notEqual(section, -1, `Missing Netlify context ${name}`);
  const line = config.slice(section + 1).find(line => line.trim() !== '');
  const rule = /^\s*ignore\s*=\s*(".*")\s*$/.exec(line ?? '');
  assert.ok(rule, `Missing ignore command in ${name}`);
  return JSON.parse(rule[1]);
}

test('migration ignore rules are configured in both Netlify candidate contexts', () => {
  for (const name of ['deploy-preview', 'branch-deploy']) assert.match(netlifyIgnoreRule(name), /cms-migration\/\*/);
});

function findPosixShell() {
  if (process.platform !== 'win32') return '/bin/sh';
  const git = spawnSync('git', ['--exec-path'], { encoding: 'utf8' });
  if (git.status !== 0 || !git.stdout.trim()) return undefined;
  const shell = join(dirname(dirname(dirname(git.stdout.trim()))), 'bin', 'sh.exe');
  return existsSync(shell) ? shell : undefined;
}

const shell = findPosixShell();

test('Netlify candidate ignore rules block migration branches and preserve the staging and ordinary preview routes', { skip: !shell }, () => {
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(?:PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP)$/i.test(key)));
  const run = (name, environment) => spawnSync(shell, ['-c', netlifyIgnoreRule(name)], { env: { ...inherited, ...environment } }).status;
  assert.equal(run('deploy-preview', { HEAD: branch }), 0);
  assert.equal(run('branch-deploy', { BRANCH: branch }), 0);
  assert.equal(run('branch-deploy', { HEAD: branch }), 0);
  assert.equal(run('deploy-preview', { HEAD: 'dependabot/npm-and-yarn/tinacms' }), 0);
  assert.equal(run('deploy-preview', { HEAD: 'ordinary-preview' }), 1);
  assert.equal(run('branch-deploy', { BRANCH: 'cms-updates', HEAD: 'cms-updates' }), 1);
});

test('combined update branches cannot run the Netlify build command before owner approval', () => {
  const build = fileURLToPath(new URL('./build-netlify.mjs', import.meta.url));
  for (const names of [{ CONTEXT: 'deploy-preview', HEAD: 'cms-update-all' }, { CONTEXT: 'branch-deploy', BRANCH: 'cms-update-all' }, { CONTEXT: 'branch-deploy', HEAD: 'cms-update-all/test' }]) {
    const result = spawnSync(process.execPath, [build], {
      encoding: 'utf8', env: { ...names, TINA_TOKEN: 'synthetic-fake-token', NEXT_PUBLIC_TINA_CLIENT_ID: 'synthetic-client' },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Combined update candidates run GitHub QA before deployment/);
    assert.doesNotMatch(result.stdout + result.stderr, /synthetic-fake-token/);
  }
});

test('Netlify candidate ignore rules isolate combined updates and retain the dedicated staging branch', { skip: !shell }, () => {
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(?:PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP)$/i.test(key)));
  const run = (name, environment) => spawnSync(shell, ['-c', netlifyIgnoreRule(name)], { env: { ...inherited, ...environment } }).status;
  for (const combined of ['cms-update-all', 'cms-update-all/test']) {
    assert.equal(run('deploy-preview', { HEAD: combined }), 0);
    assert.equal(run('branch-deploy', { BRANCH: combined }), 0);
    assert.equal(run('branch-deploy', { HEAD: combined }), 0);
  }
  assert.equal(run('branch-deploy', { BRANCH: 'cms-updates', HEAD: 'cms-updates' }), 1);
  assert.equal(run('deploy-preview', { HEAD: 'ordinary-preview' }), 1);
});
