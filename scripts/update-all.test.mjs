import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import * as policy from './stage-system-update.mjs';
import {
  approveBatch, combineDependencyChanges, majorChange, prepareBatch, readBatchInputs, readBatchReport, verifyBatchLock, verifyExactBatchQa,
} from './update-all.mjs';

const repository = 'dalayonwebsite-continuum/company-portfolio';
const integrity = 'sha512-' + 'A'.repeat(86) + '==';
const sha = input => createHash('sha1').update(JSON.stringify(input)).digest('hex');
const now = '2026-12-25T01:00:00Z';
const manifest = (a = '1.0.0', b = '2.0.0') => ({
  name: 'dalayon', version: '1.0.0', scripts: { build: 'astro build' }, dependencies: { a, b },
});
function lockfile(value) {
  return { name: value.name, version: value.version, lockfileVersion: 3, packages: {
    '': { name: value.name, version: value.version, dependencies: value.dependencies },
    ...Object.fromEntries(Object.entries(value.dependencies).map(([name, version]) => ['node_modules/' + name, {
      version, integrity, resolved: 'https://registry.npmjs.org/' + name + '/-/' + name + '-' + version + '.tgz',
    }])),
  } };
}
function depSnapshot(a, b) {
  const value = manifest(a, b);
  return { manifest: value, lock: lockfile(value) };
}
const qaSteps = [
  'Verify checked-out revision', 'Install locked dependencies', 'Test the security policy', 'Test the staging policy',
  'Evaluate production and development advisories', 'Install Chromium for browser checks', 'Run isolated update compatibility tests',
];
const successfulJobs = () => [{ name: 'Compatibility and security', conclusion: 'success', steps: qaSteps.map(name => ({ name, conclusion: 'success' })) }];

function fixture() {
  const commits = new Map();
  const trees = new Map();
  const blobs = new Map();
  const refs = new Map();
  const writes = [];
  const requests = [];
  const comparisons = new Map();
  const runs = new Map();
  const jobs = new Map();
  const prepared = [];
  const combined = [];
  let nextId = 10;
  function writeBlob(content) {
    const value = sha(content);
    blobs.set(value, content);
    return value;
  }
  function treeFor(snapshot, source = 'Current custom website') {
    const entries = [
      { path: 'package-lock.json', mode: '100644', type: 'blob', sha: writeBlob(JSON.stringify(snapshot.lock)) },
      { path: 'package.json', mode: '100644', type: 'blob', sha: writeBlob(JSON.stringify(snapshot.manifest)) },
      { path: 'src', mode: '040000', type: 'tree', sha: sha(source) },
    ];
    return saveTree(entries);
  }
  function saveTree(entries) {
    const value = sha(entries);
    trees.set(value, entries);
    return value;
  }
  function commit(tree, parents = [], message = 'test commit') {
    const value = sha([tree, parents, message]);
    const result = { sha: value, tree: { sha: tree }, parents: parents.map(sha => ({ sha })), message };
    commits.set(value, result);
    return result;
  }
  const baseline = depSnapshot();
  const main = commit(treeFor(baseline));
  refs.set('main', main.sha);
  const env = { actors: ['owner'], workflowSha: main.sha, runId: 500, runAttempt: 1 };
  function addPr(number, a, b, options = {}) {
    const ancestor = options.ancestor ?? main;
    const source = options.source ?? (ancestor === main ? 'Current custom website' : 'Earlier custom website');
    const head = commit(treeFor(depSnapshot(a, b), source), [ancestor.sha], 'PR ' + number);
    const branch = options.branch ?? 'dependabot/npm_and_yarn/update-' + number;
    const user = options.user ?? { login: 'dependabot[bot]', type: 'Bot' };
    const pr = { number, title: 'Update #' + number, state: 'open', draft: false, merged: false, changed_files: 2,
      base: { sha: ancestor.sha, ref: 'main', repo: { full_name: repository } },
      head: { ref: branch, sha: head.sha, repo: { full_name: repository } }, user };
    requests.push(pr);
    comparisons.set(head.sha, { status: ancestor === main ? 'ahead' : 'diverged', behind_by: ancestor === main ? 0 : 1, ahead_by: 1,
      base_commit: { sha: main.sha }, merge_base_commit: { sha: ancestor.sha }, files: [
        { filename: 'package.json', status: 'modified' }, { filename: 'package-lock.json', status: 'modified' },
      ] });
    const id = nextId++;
    runs.set(head.sha, [{ id, run_attempt: 1, name: 'System Updates QA', workflow_id: 100, event: 'pull_request',
      created_at: now, head_sha: head.sha, head_branch: branch, head_repository: { full_name: repository }, status: 'completed',
      conclusion: options.failed ? 'failure' : 'success', pull_requests: [{ number, head: { sha: head.sha }, base: { ref: 'main', sha: ancestor.sha } }] }]);
    jobs.set(id, successfulJobs());
    return pr;
  }
  function oldMain(snapshot = baseline) { return commit(treeFor(snapshot, 'Earlier custom website')); }
  function stageBase() {
    const old = commit(treeFor(baseline, 'Current old staging'), [], 'staging');
    refs.set('cms-updates', old.sha);
    return old;
  }
  function recordPrepare(report, overrides = {}) {
    prepared.unshift({ id: report.runId, run_attempt: report.runAttempt, workflow_id: 101, head_branch: 'main', event: 'workflow_dispatch',
      head_repository: { full_name: repository }, head_sha: report.mainSha, created_at: now, status: 'completed', conclusion: 'success', ...overrides });
  }
  function recordCombined(candidate, overrides = {}) {
    const id = nextId++;
    combined.unshift({ id, run_attempt: 1, workflow_id: 100, name: 'System Updates QA', head_branch: 'cms-update-all', event: 'workflow_dispatch',
      head_repository: { full_name: repository }, head_sha: candidate, created_at: now, status: 'completed', conclusion: 'success', ...overrides });
    jobs.set(id, successfulJobs());
    return id;
  }
  const api = { async request(path, options = {}) {
    const { method = 'GET', body, allowMissing } = options;
    if (method !== 'GET') writes.push({ method, path, body });
    if (path.startsWith('/collaborators/')) return { permission: 'admin' };
    if (path.startsWith('/git/ref/heads/')) {
      const name = path.slice('/git/ref/heads/'.length);
      if (!refs.has(name) && allowMissing) return null;
      return { ref: 'refs/heads/' + name, object: { sha: refs.get(name), type: 'commit' } };
    }
    if (path.startsWith('/git/commits/')) return commits.get(path.split('/').at(-1));
    if (path.startsWith('/git/trees/')) { const value = path.split('/').at(-1); return { sha: value, truncated: false, tree: trees.get(value) }; }
    if (path.startsWith('/contents/')) {
      const [file, ref] = path.slice('/contents/'.length).split('?ref=');
      const entry = trees.get(commits.get(ref).tree.sha).find(entry => entry.path === file);
      return blobs.get(entry.sha);
    }
    if (path === '/pulls?state=open&base=main&per_page=100&page=1') return requests.filter(pr => pr.state === 'open');
    if (path.startsWith('/pulls/')) return requests.find(pr => pr.number === Number(path.split('/').at(-1)));
    if (path.startsWith('/compare/')) return comparisons.get(path.split('...')[1].split('?')[0]);
    if (path === '/actions/workflows/system-updates.yml') return { name: 'System Updates QA', path: '.github/workflows/system-updates.yml', id: 100 };
    if (path === '/actions/workflows/update-all.yml') return { name: 'Update All - Prepare', path: '.github/workflows/update-all.yml', id: 101 };
    if (path.includes('/runs?event=pull_request')) { const list = runs.get(new URL('https://example.com' + path).searchParams.get('head_sha')); return { total_count: list.length, workflow_runs: list }; }
    if (path.includes('/runs?event=workflow_dispatch&branch=main')) return { total_count: prepared.length, workflow_runs: prepared };
    if (path.includes('/runs?event=workflow_dispatch&branch=cms-update-all')) return { total_count: combined.length, workflow_runs: combined };
    if (path.includes('/attempts/')) return { jobs: jobs.get(Number(path.split('/')[3])) };
    if (path === '/git/blobs') return { sha: writeBlob(Buffer.from(body.content, body.encoding).toString('utf8')) };
    if (path === '/git/trees') {
      const value = trees.get(body.base_tree).map(entry => body.tree.find(change => change.path === entry.path) ?? entry);
      return { sha: saveTree(value), truncated: false };
    }
    if (path === '/git/commits') return commit(body.tree, body.parents, body.message);
    if (path === '/git/refs') { const name = body.ref.slice('refs/heads/'.length); assert.ok(!refs.has(name)); refs.set(name, body.sha); return null; }
    if (path.startsWith('/git/refs/heads/')) { assert.equal(body.force, false); refs.set(path.split('/').at(-1), body.sha); return null; }
    if (path.endsWith('/dispatches')) return null;
    throw new Error('Unexpected test API request: ' + path);
  } };
  return { api, env, refs, requests, writes, commits, trees, blobs, comparisons, runs, jobs, addPr, oldMain, stageBase, recordPrepare, recordCombined };
}

function dispatches(fixture) { return fixture.writes.filter(write => write.path.endsWith('/dispatches')).map(write => write.body); }
function refWrites(fixture) { return fixture.writes.filter(write => write.path === '/git/refs' || write.path.startsWith('/git/refs/heads/')); }
const approval = (fixture, sha) => ({ ...fixture.env, candidateSha: sha, runId: 600 });

test('combines disjoint version changes and rejects conflicting manifest or atomic package entries', () => {
  const base = depSnapshot();
  const a = depSnapshot('1.1.0', '2.0.0');
  const b = depSnapshot('1.0.0', '2.1.0');
  const combined = combineDependencyChanges(base, a, b);
  assert.deepEqual(combined, depSnapshot('1.1.0', '2.1.0'));
  assert.deepEqual(combineDependencyChanges(base, a, a), a);
  assert.throws(() => combineDependencyChanges(base, a, depSnapshot('1.2.0', '2.0.0')), /Conflicting changes/);
  const changed = structuredClone(base);
  changed.lock.packages['node_modules/a'].integrity = 'sha512-' + 'B'.repeat(86) + '==';
  assert.throws(() => combineDependencyChanges(base, a, changed), /Conflicting changes/);
});

test('lock must match direct declarations and use regular npm registry tarballs with SHA-512 integrity', () => {
  const base = depSnapshot();
  assert.doesNotThrow(() => verifyBatchLock(base.manifest, base.lock));
  for (const patch of [{ resolved: 'https://malicious.example/pkg.tgz' }, { link: true }, { integrity: 'sha1-whatever' }]) {
    const candidate = structuredClone(base);
    Object.assign(candidate.lock.packages['node_modules/a'], patch);
    assert.throws(() => verifyBatchLock(candidate.manifest, candidate.lock), /registry packages with SHA-512/);
  }
  assert.throws(() => verifyBatchLock(manifest('1.1.0'), base.lock), /does not match/);
  assert.match(majorChange(base, depSnapshot('2.0.0')), /Major version change for a/);
  assert.equal(majorChange(base, depSnapshot('1.1.0')), undefined);
});

test('requires exact owner approval and trusted main dispatch', () => {
  const env = { GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main', GITHUB_REPOSITORY: repository,
    GITHUB_SHA: 'a'.repeat(40), GITHUB_ACTOR: 'owner', GITHUB_TRIGGERING_ACTOR: 'owner', GITHUB_RUN_ID: '3', GITHUB_RUN_ATTEMPT: '1' };
  assert.equal(readBatchInputs(env).runId, 3);
  assert.throws(() => readBatchInputs(env, true), /Confirm approval/);
  assert.throws(() => readBatchInputs({ ...env, GITHUB_REF: 'refs/heads/cms-update-all' }), /main only/);
  assert.equal(readBatchInputs({ ...env, EXPECTED_HEAD_SHA: 'b'.repeat(40), APPROVE_COMBINED_UPDATE: 'true' }, true).candidateSha, 'b'.repeat(40));
});

test('preparation builds the exact combined candidate, excludes majors and protected workflow proposals and dispatches credential-free QA', async () => {
  const f = fixture();
  const main = f.refs.get('main');
  f.addPr(1, '1.1.0', '2.0.0');
  f.addPr(2, '1.0.0', '2.1.0');
  f.addPr(3, '2.0.0', '2.0.0');
  f.addPr(4, '1.0.0', '2.0.0', { branch: 'dependabot/github_actions/checkout' });
  f.addPr(5, '1.0.0', '2.0.0', { branch: 'cms-migration/v4-4.0.0', user: { login: 'human', type: 'User' } });
  f.addPr(6, '1.0.0', '2.0.0', { branch: 'cms-migration/typescript-7-7.1.2-' + main, user: { login: 'human', type: 'User' } });
  const result = await prepareBatch(f.api, policy, f.env);
  assert.deepEqual(result.report.included.map(item => item.number), [1, 2]);
  assert.deepEqual(result.report.excluded.map(item => item.number), [3, 4, 5, 6]);
  assert.match(result.report.excluded.at(-1).reason, /TypeScript major migration/);
  assert.deepEqual(result.report.blocked, []);
  const report = readBatchReport(f.commits.get(result.sha));
  assert.deepEqual(report, result.report);
  assert.equal(f.refs.get('cms-update-all'), result.sha);
  assert.equal(f.refs.get('main'), main);
  assert.equal(f.refs.has('cms-updates'), false);
  assert.deepEqual(dispatches(f), [{ ref: 'cms-update-all', inputs: { expected_head_sha: result.sha } }]);
  const tree = f.trees.get(f.commits.get(result.sha).tree.sha);
  const mainTree = f.trees.get(f.commits.get(main).tree.sha);
  assert.deepEqual(tree.find(entry => entry.path === 'src'), mainTree.find(entry => entry.path === 'src'));
  assert.deepEqual(JSON.parse(f.blobs.get(tree.find(entry => entry.path === 'package.json').sha)), manifest('1.1.0', '2.1.0'));
});

test('safe stale proposals reapply only when the old dependency baseline exactly matches current main', async () => {
  const f = fixture();
  const ancestor = f.oldMain();
  f.addPr(1, '1.1.0', '2.0.0', { ancestor });
  f.addPr(2, '1.0.0', '2.1.0', { ancestor: f.oldMain(depSnapshot('1.0.1', '2.0.0')) });
  const result = await prepareBatch(f.api, policy, f.env);
  assert.equal(result.report.included[0].reapplied, true);
  assert.equal(result.report.included[0].ancestorSha, ancestor.sha);
  assert.match(result.report.blocked[0].reason, /Stale request/);
  assert.equal(dispatches(f).length, 1);
  assert.equal(f.refs.has('cms-updates'), false);
});

test('conflicts, protected scope and failed individual tests block combined approval while safe subset is tested', async () => {
  const f = fixture();
  f.addPr(1, '1.1.0', '2.0.0');
  f.addPr(2, '1.2.0', '2.0.0');
  f.addPr(3, '1.0.0', '2.1.0', { failed: true });
  const protectedPr = f.addPr(4, '1.0.0', '2.2.0');
  f.comparisons.get(protectedPr.head.sha).files[0].filename = 'src/private.ts';
  const result = await prepareBatch(f.api, policy, f.env);
  assert.deepEqual(result.report.included.map(item => item.number), [1]);
  assert.deepEqual(result.report.blocked.map(item => item.number), [2, 3, 4]);
  assert.match(result.report.blocked[0].reason, /Conflicting changes/);
  assert.match(result.report.blocked[1].reason, /latest System Updates QA/);
  assert.match(result.report.blocked[2].reason, /protected files/);
  f.recordPrepare(result.report);
  f.recordCombined(result.sha);
  await assert.rejects(approveBatch(f.api, policy, approval(f, result.sha)), /remain blocked/);
  assert.equal(f.refs.has('cms-updates'), false);
});

test('report-only preparation records blocked and excluded proposals without QA or private staging', async () => {
  const f = fixture();
  f.addPr(1, '1.1.0', '2.0.0', { failed: true });
  f.addPr(2, '2.0.0', '2.0.0');
  const result = await prepareBatch(f.api, policy, f.env);
  assert.equal(result.qaRequested, false);
  assert.equal(result.report.included.length, 0);
  assert.equal(result.report.blocked.length, 1);
  assert.equal(result.report.excluded.length, 1);
  assert.equal(dispatches(f).length, 0);
  assert.equal(f.refs.has('cms-updates'), false);
  assert.equal(f.commits.get(result.sha).tree.sha, f.commits.get(f.refs.get('main')).tree.sha);
});

test('exact combined successful QA and explicit approval only advance private staging and preserve its history', async () => {
  const f = fixture();
  const old = f.stageBase();
  const main = f.refs.get('main');
  f.addPr(1, '1.1.0', '2.0.0');
  f.addPr(2, '2.0.0', '2.0.0');
  const result = await prepareBatch(f.api, policy, f.env);
  f.recordPrepare(result.report);
  await assert.rejects(approveBatch(f.api, policy, approval(f, result.sha)), /latest exact combined/);
  f.recordCombined(result.sha, { conclusion: 'failure' });
  await assert.rejects(approveBatch(f.api, policy, approval(f, result.sha)), /latest exact combined/);
  f.recordCombined(result.sha);
  const approved = await approveBatch(f.api, policy, approval(f, result.sha));
  assert.equal(f.refs.get('main'), main);
  assert.equal(f.refs.get('cms-update-all'), result.sha);
  assert.equal(f.refs.get('cms-updates'), approved.staged);
  const staged = f.commits.get(approved.staged);
  assert.deepEqual(staged.parents.map(parent => parent.sha), [old.sha, result.sha]);
  assert.equal(staged.tree.sha, f.commits.get(result.sha).tree.sha);
  assert.match(staged.message, /Update-All approved/);
  assert.deepEqual(dispatches(f).at(-1), { ref: 'cms-updates', inputs: { expected_head_sha: approved.staged } });
  assert.ok(refWrites(f).every(write => !write.path.endsWith('/main') && write.body.ref !== 'refs/heads/main'));
});

test('latest failed preparation and changed open requests invalidate a previously successful batch', async () => {
  const f = fixture();
  f.addPr(1, '1.1.0', '2.0.0');
  const result = await prepareBatch(f.api, policy, f.env);
  f.recordPrepare(result.report);
  f.recordCombined(result.sha);
  f.recordPrepare(result.report, { id: result.report.runId + 1, conclusion: 'failure' });
  await assert.rejects(approveBatch(f.api, policy, approval(f, result.sha)), /Latest Update All preparation/);
  const changed = fixture();
  changed.addPr(1, '1.1.0', '2.0.0');
  const old = await prepareBatch(changed.api, policy, changed.env);
  changed.recordPrepare(old.report);
  changed.recordCombined(old.sha);
  changed.addPr(2, '1.0.0', '2.1.0');
  await assert.rejects(approveBatch(changed.api, policy, approval(changed, old.sha)), /Open update requests/);
  assert.equal(changed.refs.has('cms-updates'), false);
});

test('an unrelated or stale successful QA run cannot substitute for exact combined verification', () => {
  const candidate = 'a'.repeat(40);
  const run = { id: 10, run_attempt: 1, event: 'workflow_dispatch', head_sha: candidate, head_branch: 'cms-update-all',
    head_repository: { full_name: repository }, name: 'System Updates QA', workflow_id: 10, status: 'completed', conclusion: 'success', created_at: now };
  assert.equal(verifyExactBatchQa({ total_count: 1, workflow_runs: [run] }, candidate, 10).id, 10);
  assert.throws(() => verifyExactBatchQa({ total_count: 2, workflow_runs: [run, { ...run, id: 11, conclusion: 'failure' }] }, candidate, 10), /latest exact combined/);
  assert.throws(() => verifyExactBatchQa({ total_count: 1, workflow_runs: [{ ...run, head_branch: 'main' }] }, candidate, 10), /latest exact combined/);
});
