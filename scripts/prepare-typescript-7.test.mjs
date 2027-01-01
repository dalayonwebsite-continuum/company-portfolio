import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { prepareMigrationBranch, readPrepareInputs, readOfficialTypeScriptLatest } from './prepare-typescript-7.mjs';

const repository = 'dalayonwebsite-continuum/company-portfolio';
const main = 'a'.repeat(40);
const tree = 'b'.repeat(40);
const prepared = 'c'.repeat(40);
const later = 'd'.repeat(40);
const other = 'e'.repeat(40);
const version = '7.1.2';
const branch = 'cms-migration/typescript-7-' + version + '-' + main;
const marker = 'DALAYON_TYPESCRIPT7_PREPARATION_V1: ';
const official = { version, tarball: 'https://registry.npmjs.org/typescript/-/typescript-' + version + '.tgz', integrity: 'sha512-' + 'A'.repeat(86) + '==' };
const inputs = { version, workflowSha: main, actors: ['owner'], runId: 55, runAttempt: 1 };
const lock = { lockfileVersion: 3, packages: { 'node_modules/typescript': { version: '6.0.3' } } };
const observation = { target: version, state: 'review', prepareAllowed: true, revision: 'f'.repeat(64) };
const receipt = { mainSha: main, ...official, observationRevision: observation.revision, runId: 55, runAttempt: 1 };

function environment() {
  return { EXPECTED_TYPESCRIPT_VERSION: version, CONFIRM_PREPARATION: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REF: 'refs/heads/main', GITHUB_REPOSITORY: repository, GITHUB_SHA: main,
    GITHUB_ACTOR: 'owner', GITHUB_TRIGGERING_ACTOR: 'owner', GITHUB_RUN_ID: '55', GITHUB_RUN_ATTEMPT: '1' };
}

function fixture(options = {}) {
  const calls = [];
  let currentBranch = options.prior ?? null;
  let mainReads = 0;
  async function request(path, config = {}) {
    calls.push({ path, ...config });
    if (path === '/collaborators/owner/permission') return { permission: options.permission ?? 'admin' };
    if (path === '/git/ref/heads/main') return ref('main', options.mainAdvances && ++mainReads > 1 ? other : main);
    if (path === '/contents/package-lock.json?ref=' + main) return JSON.stringify(options.lock ?? lock);
    if (path === '/git/ref/heads/' + branch) return currentBranch ? ref(branch, currentBranch) : null;
    if (path === '/git/commits/' + main) return commit(main, tree, [], 'Base');
    if (path === '/git/commits/' + prepared) return commit(prepared, options.changedTree ? other : tree, [main],
      'Prepare TypeScript 7 migration review\n\n' + marker + JSON.stringify(options.receipt ?? receipt));
    if (path.startsWith('/compare/')) return { status: 'ahead', behind_by: 0, base_commit: { sha: main }, merge_base_commit: { sha: main },
      total_commits: currentBranch === prepared ? 1 : 2, commits: [{ sha: prepared }, ...(currentBranch === prepared ? [] : [{ sha: later }])] };
    if (path === '/git/commits' && config.method === 'POST') {
      assert.equal(config.body.tree, tree);
      assert.deepEqual(config.body.parents, [main]);
      assert.deepEqual(JSON.parse(config.body.message.split(marker)[1]), receipt);
      return commit(prepared, tree, [main], config.body.message);
    }
    if (path === '/git/refs' && config.method === 'POST') {
      assert.equal(config.body.ref, 'refs/heads/' + branch);
      assert.equal(config.body.sha, prepared);
      currentBranch = prepared;
      return ref(branch, prepared);
    }
    throw new Error('Unexpected preparation request ' + path);
  }
  return { request, writes: () => calls.filter(call => call.method === 'POST' || call.method === 'PATCH') };
}

function ref(branch, sha) { return { ref: 'refs/heads/' + branch, object: { type: 'commit', sha } }; }
function commit(sha, tree, parents, message) { return { sha, tree: { sha: tree }, parents: parents.map(sha => ({ sha })), message }; }
const readObservation = async (reviewedLock, target) => {
  assert.deepEqual(reviewedLock, lock);
  assert.equal(target, version);
  return observation;
};
const readRelease = async requested => { assert.equal(requested, version); return official; };

test('TypeScript 7 preparation requires an explicit owner dispatch from exact DALAYON main', () => {
  assert.deepEqual(readPrepareInputs(environment()), inputs);
  for (const change of [{ CONFIRM_PREPARATION: 'false' }, { EXPECTED_TYPESCRIPT_VERSION: '6.0.3' },
    { EXPECTED_TYPESCRIPT_VERSION: '7.1.2-beta.1' }, { GITHUB_REF: 'refs/heads/cms-updates' },
    { GITHUB_REPOSITORY: 'elsewhere/repo' }, { GITHUB_ACTOR: '' }, { GITHUB_EVENT_NAME: 'push' }]) {
    assert.throws(() => readPrepareInputs({ ...environment(), ...change }));
  }
});

test('the exact official stable latest TypeScript package is required', async () => {
  const valid = { name: 'typescript', version, dist: { tarball: official.tarball, integrity: official.integrity } };
  const fetcher = async (url, options) => {
    assert.equal(url, 'https://registry.npmjs.org/typescript/latest');
    assert.equal(options.redirect, 'error');
    return new Response(JSON.stringify(valid));
  };
  assert.deepEqual(await readOfficialTypeScriptLatest(version, fetcher), official);
  await assert.rejects(readOfficialTypeScriptLatest('7.1.1', fetcher), /latest stable/);
  for (const bad of [{ ...valid, version: '7.1.2-beta.0' }, { ...valid, name: 'lookalike' },
    { ...valid, dist: { ...valid.dist, tarball: 'https://registry.npmjs.org/elsewhere.tgz' } },
    { ...valid, dist: { ...valid.dist, integrity: 'bad' } }]) {
    await assert.rejects(readOfficialTypeScriptLatest(version, async () => new Response(JSON.stringify(bad))), /latest stable/);
  }
});

test('waiting or incomplete ecosystem evidence records observation without writing a branch', async () => {
  for (const evidence of [{ ...observation, state: 'waiting', prepareAllowed: false }, { ...observation, state: 'unknown', prepareAllowed: false }]) {
    const api = fixture();
    const result = await prepareMigrationBranch(api, inputs, async () => evidence, readRelease);
    assert.equal(result.state, 'waiting');
    assert.equal(result.branch, undefined);
    assert.deepEqual(api.writes(), []);
  }
});

test('eligible preparation creates an empty isolated baseline commit, then preserves the branch on retry', async () => {
  const api = fixture();
  const result = await prepareMigrationBranch(api, inputs, readObservation, readRelease);
  assert.equal(result.state, 'created');
  assert.equal(result.branch, branch);
  assert.equal(result.sha, prepared);
  assert.deepEqual(api.writes().map(call => call.path), ['/git/commits', '/git/refs']);
  const retry = await prepareMigrationBranch(api, inputs, readObservation, readRelease);
  assert.equal(retry.state, 'existing');
  assert.equal(retry.sha, prepared);
  assert.equal(api.writes().length, 2);
  const progressed = fixture({ prior: later });
  const preserved = await prepareMigrationBranch(progressed, inputs, readObservation, readRelease);
  assert.equal(preserved.branchHead, later);
  assert.deepEqual(progressed.writes(), []);
});

test('wrong administrator, stale main, changed branch receipt or mismatched evidence fail without a ref write', async () => {
  for (const options of [{ permission: 'write' }, { mainAdvances: true }, { prior: prepared, changedTree: true },
    { prior: prepared, receipt: { ...receipt, version: '7.1.1' } },
    { lock: { ...lock, packages: { 'node_modules/typescript': { version } } } }]) {
    const api = fixture(options);
    await assert.rejects(prepareMigrationBranch(api, inputs, readObservation, readRelease));
    assert.ok(api.writes().every(call => call.path !== '/git/refs'));
  }
  const api = fixture();
  await assert.rejects(prepareMigrationBranch(api, inputs, async () => ({ ...observation, target: '7.1.1' }), readRelease));
  assert.deepEqual(api.writes(), []);
});

test('migration preview branches are ignored in Netlify and blocked before the build entry point', () => {
  const config = readFileSync(new URL('../netlify.toml', import.meta.url), 'utf8');
  assert.match(config, /\[context\.deploy-preview\][\s\S]+?cms-migration\/\*/);
  assert.match(config, /\[context\.branch-deploy\][\s\S]+?cms-migration\/\*/);
  const result = spawnSync(process.execPath, [new URL('./build-netlify.mjs', import.meta.url).pathname.replace(/^\/(?=[A-Z]:)/i, '')], {
    env: { ...process.env, HEAD: branch }, encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /migration candidates run GitHub QA before deployment/);
});
