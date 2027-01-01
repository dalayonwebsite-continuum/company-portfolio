import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import * as policy from './stage-system-update.mjs';
import { retryEvidenceRead, verifyRoutineRegistryArtifacts } from './registry-release-evidence.mjs';
import { discoverPreparedUpdates, maintenanceSelection, verifyMaintenanceScope, verifyPreparedEvidence, verifyPreparedReport } from './dependency-maintenance.mjs';
import {
  approveBatch, batchPlanFingerprint, combineDependencyChanges, discoverBatch, inspectAutomaticBatch, majorChange, notifyTechnologyOwner, prepareBatch, prepareAutomaticTinaV4,
  readBatchInputs, readBatchReport, refreshExactPrEvidence, reviewAutomaticBatch, reviewAutomaticPlatforms, reviewAutomaticTechnologyMajors, verifyBatchLock, verifyExactBatchQa,
} from './update-all.mjs';

const repository = 'dalayonwebsite-continuum/company-portfolio';
const integrity = 'sha512-' + 'A'.repeat(86) + '==';
const sha = input => createHash('sha1').update(JSON.stringify(input)).digest('hex');
const now = new Date().toISOString();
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
  const automation = new Map();
  const platformRuns = new Map();
  const issues = [];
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
  const api = { async readRegistryRelease(name, version) {
    return { name, version, dist: { integrity, tarball: `https://registry.npmjs.org/${name}/-/${name.split('/').at(-1)}-${version}.tgz` } };
  }, async request(path, options = {}) {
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
    if (path === '/actions/workflows/auto-review-technology.yml') return { name: 'Technology stack automatic review', path: '.github/workflows/auto-review-technology.yml', id: 102 };
    if (path === '/actions/workflows/prepare-tinacms-v4.yml') return { name: 'Prepare TinaCMS v4 migration', path: '.github/workflows/prepare-tinacms-v4.yml', id: 105 };
    if (path.startsWith('/actions/workflows/prepare-tinacms-v4.yml/runs?')) return { total_count: 0, workflow_runs: [] };
    if (path === '/actions/workflows/review-node-runtime.yml') return { name: 'Review Node.js Runtime', path: '.github/workflows/review-node-runtime.yml', id: 103 };
    if (path === '/actions/workflows/review-github-actions.yml') return { name: 'Review GitHub Actions Updates', path: '.github/workflows/review-github-actions.yml', id: 104 };
    if (path.startsWith('/actions/workflows/review-node-runtime.yml/runs?') || path.startsWith('/actions/workflows/review-github-actions.yml/runs?')) {
      const list = platformRuns.get(path.includes('review-node-runtime') ? 'node' : 'actions') ?? [];
      return { total_count: list.length, workflow_runs: list };
    }
    if (path === '') return { full_name: repository, owner: { login: 'dalayonwebsite-continuum', type: 'User' } };
    if (path.startsWith('/issues?')) return issues;
    if (path === '/issues' && method === 'POST') {
      const issue = { number: issues.length + 1, state: 'open', user: { login: 'github-actions[bot]', type: 'Bot' }, body: body.body,
        assignees: body.assignees.map(login => ({ login })) };
      issues.push(issue);
      return issue;
    }
    if (path.startsWith('/issues/') && method === 'PATCH') {
      const issue = issues.find(entry => entry.number === Number(path.split('/').at(-1)));
      issue.assignees = body.assignees.map(login => ({ login }));
      return issue;
    }
    if (path.includes('/runs?event=pull_request')) { const list = runs.get(new URL('https://example.com' + path).searchParams.get('head_sha')); return { total_count: list.length, workflow_runs: list }; }
    if (path.includes('/runs?event=workflow_dispatch&branch=main')) return { total_count: prepared.length, workflow_runs: prepared };
    if (path.includes('/runs?event=workflow_dispatch&branch=cms-update-all')) return { total_count: combined.length, workflow_runs: combined };
    if (path.includes('/attempts/') && !path.includes('/jobs')) return automation.get(Number(path.split('/')[3]));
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
    if (path.endsWith('/rerun') && method === 'POST') return null;
    throw new Error('Unexpected test API request: ' + path);
  } };
  return { api, env, refs, requests, writes, commits, trees, blobs, comparisons, runs, jobs, automation, platformRuns, issues, addPr, oldMain, stageBase, recordPrepare, recordCombined };
}

function dispatches(fixture) { return fixture.writes.filter(write => write.path.endsWith('/dispatches')).map(write => write.body); }
function refWrites(fixture) { return fixture.writes.filter(write => write.path === '/git/refs' || write.path.startsWith('/git/refs/heads/')); }
const approval = (fixture, sha) => ({ ...fixture.env, candidateSha: sha, runId: 600 });

function registryFixture(releases, released = '2025-01-01T00:00:00Z') {
  return async (name, suffix) => {
    const versions = releases[name];
    assert.ok(versions, 'Unexpected registry package ' + name);
    const latest = versions.at(-1);
    const documents = Object.fromEntries(versions.map(version => [version, { name, version }]));
    if (suffix === '/latest') return documents[latest];
    return { name, 'dist-tags': { latest }, versions: documents, time: Object.fromEntries(versions.map(version => [version, released])) };
  };
}

test('stable discovered maintenance respects cooldown, excludes majors and rejects invalid report selections', async () => {
  const base = depSnapshot();
  const readRegistry = registryFixture({ a: ['1.0.0', '1.0.1'], b: ['2.0.0', '3.0.0'] });
  const now = Date.parse('2025-01-04T00:00:00Z');
  const target = { name: 'a', from: '1.0.0', to: '1.0.1', kind: 'direct' };
  const dependencies = { readRegistry, audit: async () => ({}), now };
  assert.deepEqual(await discoverPreparedUpdates(base, { mode: 'all' }, dependencies), [target]);
  assert.deepEqual(await discoverPreparedUpdates(base, { mode: 'all' }, { ...dependencies, now: now - 1 }), []);
  assert.deepEqual(await discoverPreparedUpdates(base, { mode: 'package', name: 'b' }, dependencies), []);
  await assert.rejects(discoverPreparedUpdates(base, { mode: 'package', name: 'unmonitored' }, dependencies), /outside the monitored/);
  assert.throws(() => maintenanceSelection('all', 'a'), /exact npm package/);
  assert.throws(() => maintenanceSelection('package', '../a'), /exact npm package/);
  assert.throws(() => verifyPreparedReport({ maintenanceMode: 'package', maintenancePackage: 'a', prepared: [{ ...target, name: 'b' }] }), /out-of-scope/);
  assert.throws(() => verifyPreparedReport({ maintenanceMode: 'all', prepared: [{ ...target, to: '2.0.0' }] }), /out-of-scope/);
  await assert.rejects(verifyPreparedEvidence(base, [target], { ...dependencies, now: now - 1 }), /eligible stable/);
  assert.throws(() => verifyMaintenanceScope(base, depSnapshot('1.0.1', '2.1.0'), [target]), /outside its exact/);
});

test('security preparation proves a same-major patch against complete direct advisory evidence and preserves override scope', async () => {
  const base = depSnapshot();
  base.manifest.overrides = { parent: { minimatch: '11.0.23' }, untouched: '2.0.0' };
  const lockEntry = version => ({ version, integrity, resolved: 'https://registry.npmjs.org/minimatch/-/minimatch-' + version + '.tgz' });
  base.lock.packages['node_modules/minimatch'] = lockEntry('11.0.23');
  const affected = { name: 'minimatch', dependency: 'minimatch', range: '<11.0.24' };
  const finding = { name: 'minimatch', fixAvailable: true, nodes: ['node_modules/minimatch'], via: [affected] };
  const dependencies = { audit: async () => ({ minimatch: finding }),
    readRegistry: registryFixture({ minimatch: ['11.0.23', '11.0.24', '12.0.0'] }, '2030-01-01T00:00:00Z'),
    satisfies: version => version === '11.0.23', now: Date.parse('2029-01-01T00:00:00Z') };
  const target = { name: 'minimatch', from: '11.0.23', to: '11.0.24', kind: 'security' };
  const selection = { mode: 'security', name: 'minimatch' };
  assert.deepEqual(await discoverPreparedUpdates(base, selection, dependencies), [target]);
  await verifyPreparedEvidence(base, [target], dependencies);
  const candidate = structuredClone(base);
  candidate.manifest.overrides.parent.minimatch = '11.0.24';
  candidate.lock.packages['node_modules/minimatch'] = lockEntry('11.0.24');
  assert.doesNotThrow(() => verifyMaintenanceScope(base, candidate, [target]));
  candidate.manifest.overrides.untouched = '2.1.0';
  assert.throws(() => verifyMaintenanceScope(base, candidate, [target]), /outside its exact/);
  assert.deepEqual(await discoverPreparedUpdates(base, selection, { ...dependencies, audit: async () => ({ minimatch: { ...finding, via: ['another-package'] } }) }), []);
  await assert.rejects(verifyPreparedEvidence(base, [target], { ...dependencies, audit: async () => ({}) }), /reconfirm the recorded security patch/);
});

test('single discovered preparation uses exact QA and approval without fabricating a pull request', async () => {
  const f = fixture();
  const main = f.refs.get('main');
  const target = { name: 'a', from: '1.0.0', to: '1.0.1', kind: 'direct' };
  f.api.maintenanceDependencies = { readRegistry: registryFixture({ a: ['1.0.0', '1.0.1'] }), now: Date.parse('2025-01-05') };
  f.api.resolvePreparedUpdates = (snapshot, entries) => {
    assert.deepEqual(snapshot, depSnapshot());
    assert.deepEqual(entries, [target]);
    return depSnapshot('1.0.1');
  };
  f.addPr(1, '1.0.0', '2.1.0', { failed: true });
  const result = await prepareBatch(f.api, policy, { ...f.env, maintenance: { mode: 'package', name: 'a' } });
  assert.deepEqual(result.report.prepared, [target]);
  assert.equal(result.report.maintenanceMode, 'package');
  assert.equal(result.report.maintenancePackage, 'a');
  assert.deepEqual(result.report.included, []);
  assert.deepEqual(result.report.blocked, []);
  assert.deepEqual(result.report.excluded.map(item => item.number), [1]);
  assert.equal(result.qaRequested, true);
  f.recordPrepare(result.report, { display_title: 'Prepare DALAYON Update All manual' });
  await assert.rejects(approveBatch(f.api, policy, approval(f, result.sha)), /latest exact combined/);
  f.recordCombined(result.sha);
  const inspection = await inspectAutomaticBatch(f.api, policy, main, true);
  assert.equal(inspection.state, 'candidate');
  assert.equal(inspection.sha, result.sha);
  assert.deepEqual(inspection.plan.prepared, [target]);
  const approved = await approveBatch(f.api, policy, approval(f, result.sha));
  assert.equal(f.refs.get('cms-updates'), approved.staged);
  assert.equal(f.refs.get('main'), main);
  assert.ok(refWrites(f).every(write => !write.path.endsWith('/main')));
});

test('scheduled discovery prepares registry-only updates and sends a single readiness notice after exact QA', async () => {
  const f = fixture();
  f.api.maintenanceDependencies = { readRegistry: registryFixture({ a: ['1.0.0', '1.0.1'], b: ['2.0.0'] }),
    audit: async () => ({}), now: Date.parse('2025-01-05') };
  f.api.resolvePreparedUpdates = () => depSnapshot('1.0.1');
  const scan = { ...f.env, runId: 900 };
  f.automation.set(900, { name: 'Technology stack automatic review', workflow_id: 102, id: 900, run_attempt: 1,
    head_branch: 'main', head_sha: f.env.workflowSha, head_repository: { full_name: repository }, event: 'schedule', status: 'in_progress' });
  let candidate;
  const result = await reviewAutomaticBatch(f.api, policy, scan, async () => {
    assert.equal(candidate, undefined);
    const { automatic_plan_key, maintenance_mode } = dispatches(f)[0].inputs;
    assert.equal(maintenance_mode, 'all');
    candidate = await prepareBatch(f.api, policy, { ...f.env, maintenance: { mode: maintenance_mode },
      automatic: { runId: 900, runAttempt: 1, planKey: automatic_plan_key } });
    f.recordPrepare(candidate.report, { display_title: 'Prepare DALAYON Update All ' + automatic_plan_key });
    f.recordCombined(candidate.sha);
  }, true);
  assert.equal(result.state, 'ready');
  assert.equal(result.notice, 'notified');
  assert.deepEqual(candidate.report.prepared, [{ name: 'a', from: '1.0.0', to: '1.0.1', kind: 'direct' }]);
  assert.deepEqual(candidate.report.included, []);
  assert.equal(f.refs.has('cms-updates'), false);
  const repeat = await reviewAutomaticBatch(f.api, policy, scan, async () => assert.fail('No repeated preparation'), true);
  assert.equal(repeat.notice, 'already-notified');
  assert.equal(f.issues.length, 1);
  assert.equal(dispatches(f).filter(item => item.ref === 'main').length, 1);
});

test('routine review verifies exact new direct and nested artifacts and rejects changed integrity for the same artifact', async () => {
  const f = fixture();
  const base = depSnapshot('1.0.0', '2.0.0').lock;
  const proposed = depSnapshot('1.1.0', '2.0.0').lock;
  proposed.packages['node_modules/a/node_modules/c'] = { version: '3.2.1', integrity, resolved: 'https://registry.npmjs.org/c/-/c-3.2.1.tgz' };
  const seen = [];
  const reader = async (name, version) => { seen.push(`${name}@${version}`); return f.api.readRegistryRelease(name, version); };
  assert.equal(await verifyRoutineRegistryArtifacts(base, proposed, reader), 2);
  assert.deepEqual(seen.sort(), ['a@1.1.0', 'c@3.2.1']);
  const altered = structuredClone(proposed);
  altered.packages['node_modules/b'].integrity = 'sha512-' + 'B'.repeat(86) + '==';
  await assert.rejects(verifyRoutineRegistryArtifacts(base, altered, reader), /different package artifact/);
  const pr = f.addPr(1, '1.1.0', '2.0.0');
  f.api.readRegistryRelease = async (name, version) => ({ name, version, dist: { integrity: 'sha512-' + 'B'.repeat(86) + '==', tarball: 'https://registry.npmjs.org/a/-/a-1.1.0.tgz' } });
  const result = await prepareBatch(f.api, policy, f.env);
  assert.equal(result.report.blocked[0].number, pr.number);
  assert.match(result.report.blocked[0].reason, /differs from the official registry/);
  assert.equal(result.qaRequested, false);
});

test('retry only transient read-only provider failures; leave failed mutations and validation responses alone', async () => {
  let count = 0;
  const wait = async () => undefined;
  const mock = async () => new Response('', { status: ++count < 3 ? 503 : 200 });
  assert.equal((await retryEvidenceRead(mock, 'https://example.com', {}, wait)).status, 200);
  assert.equal(count, 3);
  count = 0;
  assert.equal((await retryEvidenceRead(mock, 'https://example.com', { method: 'POST' }, wait)).status, 503);
  assert.equal(count, 1);
  count = 0;
  assert.equal((await retryEvidenceRead(async () => { count++; return new Response('', { status: 404 }); }, 'https://example.com', {}, wait)).status, 404);
  assert.equal(count, 1);
});

test('daily review retains historical branches while only separate major requests are pending', async () => {
  const f = fixture();
  f.addPr(1, '2.0.0', '2.0.0');
  f.addPr(2, '1.0.0', '2.0.0', { branch: 'cms-migration/technology-astro', user: { login: 'owner', type: 'User' } });
  f.addPr(3, '1.0.0', '2.0.0', { branch: 'cms-migration/runtime-node', user: { login: 'owner', type: 'User' } });
  const result = await reviewAutomaticBatch(f.api, policy, f.env, async () => { throw new Error('No wait should be required.'); });
  assert.equal(result.state, 'waiting');
  assert.equal(result.plan.excluded.length, 3);
  assert.deepEqual(f.writes, []);
});

test('automated TinaCMS preparation dispatches only exact supported v4 evidence and preserves existing branch', async () => {
  const f = fixture();
  assert.equal((await prepareAutomaticTinaV4(f.api, f.env, 'tinacms', '4.0.0-beta.1')).state, 'waiting');
  assert.equal(f.writes.length, 0);
  const prepared = await prepareAutomaticTinaV4(f.api, f.env, 'tinacms', '4.0.1');
  assert.equal(prepared.state, 'isolated preparation requested');
  assert.deepEqual(dispatches(f), [{ ref: 'main', inputs: { v4_core_package: 'tinacms', expected_v4_version: '4.0.1',
    automatic_review_run: '500', automatic_review_attempt: '1', automatic_main_sha: f.env.workflowSha } }]);
  f.refs.set('cms-migration/v4-4.0.1', f.env.workflowSha);
  assert.equal((await prepareAutomaticTinaV4(f.api, f.env, 'tinacms', '4.0.1')).state, 'isolated branch available');
  assert.equal(dispatches(f).length, 1);
});

test('automated preparation requires exact trusted source run and never accepts automatic approval', async () => {
  const f = fixture();
  f.addPr(1, '1.1.0', '2.0.0');
  const planKey = batchPlanFingerprint(await discoverBatch(f.api, policy, f.env.workflowSha));
  const inputs = { ...f.env, automatic: { runId: 42, runAttempt: 1, planKey } };
  await assert.rejects(prepareBatch(f.api, policy, inputs), /exact current technology review/);
  assert.equal(f.writes.length, 0);
  f.automation.set(42, { name: 'Technology stack automatic review', workflow_id: 102, id: 42, run_attempt: 1,
    head_branch: 'main', head_sha: f.env.workflowSha, head_repository: { full_name: repository }, event: 'push', status: 'in_progress' });
  await assert.rejects(prepareBatch(f.api, policy, { ...inputs, automatic: { ...inputs.automatic, planKey: '0'.repeat(64) } }), /plan changed/);
  const result = await prepareBatch(f.api, policy, inputs);
  assert.equal(result.report.included.length, 1);
  assert.equal(f.refs.has('cms-updates'), false);
  await assert.rejects(approveBatch(f.api, policy, { ...inputs, candidateSha: result.sha }), /explicit owner approval/);
});

test('daily review dispatches fresh preparation once, then notifies the owner only for exact passing QA', async () => {
  const f = fixture();
  f.addPr(1, '1.1.0', '2.0.0');
  const scan = { ...f.env, runId: 900 };
  f.automation.set(900, { name: 'Technology stack automatic review', workflow_id: 102, id: 900, run_attempt: 1,
    head_branch: 'main', head_sha: f.env.workflowSha, head_repository: { full_name: repository }, event: 'schedule', status: 'in_progress' });
  let prepared;
  const result = await reviewAutomaticBatch(f.api, policy, scan, async () => {
    assert.equal(prepared, undefined);
    prepared = await prepareBatch(f.api, policy, { ...f.env, automatic: { runId: 900, runAttempt: 1, planKey: dispatches(f)[0].inputs.automatic_plan_key } });
    f.recordPrepare(prepared.report);
    f.recordCombined(prepared.sha);
  });
  assert.equal(result.state, 'ready');
  assert.equal(result.notice, 'notified');
  assert.equal(f.issues.length, 1);
  assert.match(f.issues[0].body, new RegExp(prepared.sha));
  assert.deepEqual(f.issues[0].assignees, [{ login: 'dalayonwebsite-continuum' }]);
  assert.equal(f.refs.has('cms-updates'), false);
  assert.equal((await inspectAutomaticBatch(f.api, policy, f.env.workflowSha)).state, 'candidate');
  const count = f.writes.length;
  const repeat = await reviewAutomaticBatch(f.api, policy, scan);
  assert.equal(repeat.notice, 'already-notified');
  assert.equal(f.writes.length, count);
  assert.equal(dispatches(f).filter(item => item.ref === 'main').length, 1);
});

test('failed or blocked combined tests never send a readiness issue', async () => {
  const f = fixture();
  f.addPr(1, '1.1.0', '2.0.0');
  const candidate = await prepareBatch(f.api, policy, f.env);
  f.recordPrepare(candidate.report);
  f.recordCombined(candidate.sha, { conclusion: 'failure' });
  assert.equal((await reviewAutomaticBatch(f.api, policy, f.env)).state, 'failed');
  assert.equal(f.issues.length, 0);
  const f2 = fixture();
  f2.addPr(1, '1.1.0', '2.0.0');
  f2.addPr(2, '1.0.0', '2.1.0', { failed: true });
  const blocked = await prepareBatch(f2.api, policy, f2.env);
  f2.recordPrepare(blocked.report);
  f2.recordCombined(blocked.sha);
  assert.equal((await reviewAutomaticBatch(f2.api, policy, f2.env)).state, 'blocked');
  assert.equal(f2.issues.length, 0);
});

test('a failed exact preparation plan is preserved and fresh request evidence allows reconsideration', async () => {
  const f = fixture();
  f.addPr(1, '1.1.0', '2.0.0');
  const key = batchPlanFingerprint(await discoverBatch(f.api, policy, f.env.workflowSha));
  f.recordPrepare({ runId: 500, runAttempt: 1, mainSha: f.env.workflowSha }, { conclusion: 'failure', display_title: 'Prepare DALAYON Update All ' + key });
  assert.equal((await reviewAutomaticBatch(f.api, policy, f.env, async () => assert.fail('No repeated preparation'))).state, 'preparation failed');
  assert.equal(f.writes.length, 0);
  f.addPr(2, '1.0.0', '2.1.0');
  assert.equal((await inspectAutomaticBatch(f.api, policy, f.env.workflowSha)).state, 'prepare');
});

test('automatic QA refresh only reruns current expired successful or first startup-failure evidence', async () => {
  const f = fixture();
  const stale = f.addPr(1, '1.1.0', '2.0.0');
  const failed = f.addPr(2, '1.2.0', '2.0.0', { failed: true });
  const startup = f.addPr(3, '1.0.0', '2.1.0');
  f.runs.get(stale.head.sha)[0].created_at = new Date(Date.now() - 73 * 60 * 60 * 1000).toISOString();
  f.runs.get(startup.head.sha)[0].conclusion = 'startup_failure';
  const plan = await discoverBatch(f.api, policy, f.env.workflowSha);
  const result = await refreshExactPrEvidence(f.api, f.env, plan);
  assert.deepEqual(result.map(item => item.number), [stale.number, startup.number]);
  assert.equal(f.writes.filter(write => write.path.endsWith('/rerun')).length, 2);
  assert.ok(!result.some(item => item.number === failed.number));
  f.runs.get(startup.head.sha)[0].run_attempt = 2;
  const second = await refreshExactPrEvidence(f.api, f.env, plan);
  assert.ok(!second.some(item => item.number === startup.number));
});

test('owner notice ignores spoofed public issues, preserves duplicates and checks readiness before writing', async () => {
  const f = fixture();
  const identity = { key: 'batch:' + 'a'.repeat(40), title: 'Ready', body: 'Verified.' };
  f.issues.push({ number: 1, user: { type: 'User', login: 'unverified' }, body: '<!-- DALAYON_TECHNOLOGY_READY_V1:' + identity.key + ' -->', assignees: [] });
  assert.equal(await notifyTechnologyOwner(f.api, identity, async () => false), 'stale');
  assert.equal(f.writes.length, 0);
  assert.equal(await notifyTechnologyOwner(f.api, identity, async () => true), 'notified');
  assert.equal(await notifyTechnologyOwner(f.api, identity, async () => true), 'already-notified');
  assert.equal(f.issues.length, 2);
});

test('a compatible major remains outside the combined batch and gets one verified individual owner notice', async () => {
  const f = fixture();
  const pr = f.addPr(1, '2.0.0', '2.0.0');
  const plan = (await inspectAutomaticBatch(f.api, policy, f.env.workflowSha)).plan;
  const official = async url => {
    assert.equal(String(url), 'https://registry.npmjs.org/a/2.0.0');
    return Response.json({ name: 'a', version: '2.0.0', dist: { integrity, tarball: 'https://registry.npmjs.org/a/-/a-2.0.0.tgz' } });
  };
  const result = await reviewAutomaticTechnologyMajors(f.api, policy, f.env, plan, official);
  assert.equal(result[0].state, 'ready');
  assert.equal(result[0].notice, 'notified');
  assert.equal(plan.included.length, 0);
  assert.ok(f.issues[0].body.includes(pr.head.sha));
  assert.equal((await reviewAutomaticTechnologyMajors(f.api, policy, f.env, plan, official))[0].notice, 'already-notified');
  assert.equal(f.issues.length, 1);
  const bad = fixture();
  bad.addPr(1, '2.0.0', '2.0.0', { failed: true });
  const badPlan = (await inspectAutomaticBatch(bad.api, policy, bad.env.workflowSha)).plan;
  assert.equal((await reviewAutomaticTechnologyMajors(bad.api, policy, bad.env, badPlan, official))[0].state, 'review');
  assert.equal(bad.issues.length, 0);
});

test('new Node LTS baseline and exact Actions PR dispatch separately, with no automatic stage or baseline approval', async () => {
  const f = fixture();
  const pr = f.addPr(1, '1.0.0', '2.0.0', { branch: 'dependabot/github_actions/actions' });
  const results = await reviewAutomaticPlatforms(f.api, f.env, '26.15.1');
  assert.deepEqual(results.map(item => item.state), ['testing requested', 'testing requested']);
  assert.deepEqual(dispatches(f).map(item => item.inputs), [
    { expected_node_version: '26.15.1', automatic_review_run: '500', automatic_review_attempt: '1' },
    { pull_request_number: '1', expected_head_sha: pr.head.sha, automatic_review_run: '500', automatic_review_attempt: '1' },
  ]);
  assert.equal(f.refs.has('cms-updates'), false);
  const run = (kind, id, display_title) => ({ id, display_title, workflow_id: kind === 'node' ? 103 : 104, run_attempt: 1,
    name: kind === 'node' ? 'Review Node.js Runtime' : 'Review GitHub Actions Updates', event: 'workflow_dispatch', head_branch: 'main',
    head_sha: f.env.workflowSha, head_repository: { full_name: repository }, status: 'completed', conclusion: 'success', created_at: now });
  f.platformRuns.set('node', [{ ...run('node', 50, 'Node runtime 26.15.1 baseline'), name: 'Node runtime 26.15.1 baseline', display_title: undefined }]);
  f.platformRuns.set('actions', [run('actions', 51, 'GitHub Actions review 1 ' + pr.head.sha)]);
  const proof = names => names.map((name, index) => ({ name, conclusion: 'success', steps: [
    { name: index === 1 ? 'Run complete isolated website, CMS and integration QA' : 'Record next owner review step', conclusion: 'success' },
  ] }));
  f.jobs.set(50, proof(['Verify trusted runtime and candidate scope', 'Exact Node runtime website and integration compatibility', 'Confirm exact successful runtime review']));
  f.jobs.set(51, proof(['Verify exact official action releases and protected changes', 'Isolated least-privilege action and application compatibility', 'Confirm the exact successful action review']));
  const verified = await reviewAutomaticPlatforms(f.api, f.env, '26.15.1');
  assert.deepEqual(verified.map(item => item.state), ['baseline tests passed', 'review ready']);
  assert.equal(verified[1].notice, 'notified');
  assert.equal(f.issues.length, 1);
  assert.equal(dispatches(f).length, 2);
  assert.equal((await reviewAutomaticPlatforms(f.api, f.env, '26.15.1'))[1].notice, 'already-notified');
  f.jobs.get(51)[1].steps[0].conclusion = 'failure';
  assert.equal((await reviewAutomaticPlatforms(f.api, f.env, '26.15.1'))[1].state, 'unverified');
  const baseline = fixture();
  assert.deepEqual((await reviewAutomaticPlatforms(baseline.api, baseline.env, undefined, true)).map(item => item.state), ['testing requested']);
  assert.equal(dispatches(baseline).length, 1);
  assert.equal(baseline.issues.length, 0);
});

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
  const automatic = { ...env, GITHUB_ACTOR: 'github-actions[bot]', GITHUB_TRIGGERING_ACTOR: 'github-actions[bot]',
    AUTOMATIC_REVIEW_RUN: '42', AUTOMATIC_REVIEW_ATTEMPT: '1', AUTOMATIC_MAIN_SHA: env.GITHUB_SHA, AUTOMATIC_PLAN_KEY: 'a'.repeat(64) };
  assert.deepEqual(readBatchInputs(automatic).automatic, { runId: 42, runAttempt: 1, planKey: 'a'.repeat(64) });
  assert.throws(() => readBatchInputs(automatic, true), /exact trusted technology review/);
  assert.throws(() => readBatchInputs({ ...automatic, GITHUB_ACTOR: 'owner' }), /exact trusted technology review/);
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
