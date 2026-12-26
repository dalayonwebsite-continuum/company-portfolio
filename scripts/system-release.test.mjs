import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import * as policy from './stage-system-update.mjs';
import { prepareRelease, prepareRecovery, readReleaseInputs, recoveryChanges } from './system-release.mjs';

const repository = 'dalayonwebsite-continuum/company-portfolio';
const sha = value => createHash('sha1').update(JSON.stringify(value)).digest('hex');
const file = value => ({ mode: '100644', type: 'blob', sha: sha(value) });
const deployId = 'a'.repeat(24);
const technologyMajors = [{ name: 'astro', from: '7.5.3', to: '8.0.0' }, { name: 'react', from: '19.3.1', to: '20.0.0' }];
const steps = [
  'Verify checked-out revision', 'Install locked dependencies', 'Test the security policy', 'Test the staging policy',
  'Evaluate production and development advisories', 'Install Chromium for browser checks', 'Run isolated update compatibility tests',
].map(name => ({ name, conclusion: 'success' }));

function dispatchEnvironment() {
  return { GITHUB_REPOSITORY: repository, GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main',
    GITHUB_SHA: sha('main'), GITHUB_ACTOR: 'owner', GITHUB_TRIGGERING_ACTOR: 'owner',
    GITHUB_RUN_ID: '50', GITHUB_RUN_ATTEMPT: '1', EXPECTED_STAGING_SHA: sha('stage'),
    APPROVE_PRIVATE_RELEASE: 'true', VERIFIED_NETLIFY_DEPLOY_ID: deployId,
    RELEASE_COMMIT_SHA: sha('release'), APPROVE_RECOVERY: 'true' };
}

function fixture(options = {}) {
  const trees = new Map();
  const commits = new Map();
  const refs = new Map();
  const calls = [];
  const workflows = {
    'approve-update-all.yml': { id: 10, name: 'Update All - Approve' },
    'stage-system-update.yml': { id: 11, name: 'Stage System Update' },
    'system-updates.yml': { id: 12, name: 'System Updates QA' },
    'prepare-system-release.yml': { id: 13, name: 'Prepare System Release' },
  };
  function tree(entries) {
    const result = { sha: sha(entries), truncated: false, tree: Object.entries(entries).map(([path, entry]) => ({ path, ...entry })) };
    trees.set(result.sha, result);
    return result;
  }
  function commit(treeSha, parents = [], message = 'Fixture') {
    const result = { sha: sha([treeSha, parents, message]), tree: { sha: treeSha }, parents: parents.map(sha => ({ sha })), message };
    commits.set(result.sha, result);
    return result;
  }
  const baseFiles = { 'package.json': file('manifest-old'), 'package-lock.json': file('lock-old'),
    ...(options.typescriptMigration ? { 'tsconfig.json': file('strict-old') } : {}),
    'content/main.json': file('content-current'), 'src/new-feature.ts': file('custom-feature') };
  const updatedFiles = { ...baseFiles, 'package.json': file('manifest-new'), 'package-lock.json': file('lock-new'),
    ...(options.typescriptMigration ? { 'tsconfig.json': file('strict-mapper') } : {}),
    ...(options.protectedChange ? { 'content/main.json': file('changed') } : {}) };
  const main = commit(tree(baseFiles).sha);
  const candidate = commit(tree(updatedFiles).sha, [main.sha], 'Tested candidate');
  const stageApproval = { workflowSha: main.sha, runId: 20, runAttempt: 1,
    ...(options.typescriptMigration ? { migration: { version: '7.1.2' } } : {}) };
  const kind = options.typescriptMigration ? 'typescript-7' : options.technologyMajor ? 'technology-major' : 'combined';
  const staged = commit(options.differentStageTree ? main.tree.sha : candidate.tree.sha, [candidate.sha],
    options.missingReceipt ? 'Unreviewed stage' : 'Staged\n' + policy.stageApprovalReceipt(
      { ...stageApproval, ...(options.staleReceipt ? { workflowSha: sha('old main') } : {}) }, kind, candidate.sha, technologyMajors));
  refs.set('main', main.sha);
  refs.set('cms-updates', staged.sha);
  const inputs = { actors: ['owner'], workflowSha: main.sha, runId: 50, runAttempt: 1, selectedSha: staged.sha, deployId };
  function run(id, workflow, head, branch, overrides = {}) {
    return { id, workflow_id: workflow.id, name: workflow.name, head_sha: head, head_branch: branch,
      event: 'workflow_dispatch', head_repository: { full_name: repository }, run_attempt: 1,
      status: 'completed', conclusion: 'success', created_at: '2026-12-26T01:00:00Z', ...overrides };
  }
  const runs = new Map([
    [20, run(20, workflows[kind === 'combined' ? 'approve-update-all.yml' : 'stage-system-update.yml'], main.sha, 'main', options.approvalFailed ? { conclusion: 'failure' } : {})],
    [50, run(50, workflows['prepare-system-release.yml'], main.sha, 'main')],
  ]);
  function compare(base, tip, params) {
    if (base === main.sha && tip === candidate.sha) return {
      status: options.behind ? 'diverged' : 'ahead', ahead_by: 1, behind_by: options.behind ? 1 : 0,
      base_commit: { sha: base }, merge_base_commit: { sha: base },
      files: [
        { filename: 'package.json', status: 'modified' }, { filename: 'package-lock.json', status: 'modified' },
        ...(options.typescriptMigration ? [{ filename: 'tsconfig.json', status: 'modified' }] : []),
        ...(options.protectedChange ? [{ filename: 'content/main.json', status: 'modified' }] : []),
      ],
    };
    const current = commits.get(tip);
    assert.ok(commits.get(base) && current, params);
    const included = current.parents.some(parent => parent.sha === base) || current.sha === base;
    return { base_commit: { sha: base }, merge_base_commit: { sha: included ? base : main.sha },
      status: included ? current.sha === base ? 'identical' : 'ahead' : 'diverged', behind_by: included ? 0 : 1 };
  }
  async function request(path, { method = 'GET', body, allowMissing } = {}) {
    calls.push({ path, method, body });
    if (path === '/collaborators/owner/permission') return { permission: options.permission ?? 'admin' };
    if (path.startsWith('/git/ref/heads/')) {
      const branch = path.slice('/git/ref/heads/'.length);
      if (!refs.has(branch) && allowMissing) return null;
      assert.ok(refs.has(branch), branch);
      return { ref: 'refs/heads/' + branch, object: { type: 'commit', sha: refs.get(branch) } };
    }
    if (method === 'GET' && path.startsWith('/git/commits/')) return commits.get(path.split('/').at(-1));
    if (method === 'GET' && path.startsWith('/git/trees/')) return trees.get(path.split('/').at(-1).split('?')[0]);
    if (path.startsWith('/compare/')) {
      const [base, tip] = path.slice('/compare/'.length).split('?')[0].split('...');
      return compare(base, tip, path);
    }
    if (path.startsWith('/actions/workflows/') && !path.includes('/runs?') && !path.endsWith('/dispatches')) {
      const filename = path.split('/').at(-1);
      return { ...workflows[filename], path: '.github/workflows/' + filename };
    }
    if (path.startsWith('/actions/workflows/system-updates.yml/runs?')) {
      const stageQa = run(30, workflows['system-updates.yml'], staged.sha, 'cms-updates',
        options.qaFailed ? { conclusion: 'failure' } : {});
      return { total_count: 1, workflow_runs: [stageQa] };
    }
    if (/^\/actions\/runs\/\d+\/attempts\/\d+\/jobs\?/.test(path)) {
      return { jobs: [{ name: 'Compatibility and security', conclusion: 'success',
        steps: options.skippedStep ? steps.slice(1) : steps }] };
    }
    if (/^\/actions\/runs\/\d+\/attempts\/\d+$/.test(path)) return runs.get(Number(path.split('/')[3]));
    if (path.includes('/check-runs?')) return { check_runs: options.netlifyKnown ? [{
      head_sha: staged.sha, app: { slug: 'netlify' }, name: 'Netlify dalayon-website-continuum branch deploy',
      status: 'completed', conclusion: options.netlifyFailed ? 'failure' : 'success',
    }] : [] };
    if (path.includes('/status?')) return { sha: staged.sha, statuses: [] };
    if (path.startsWith('/deployments?')) return [];
    if (path === '/git/commits' && method === 'POST') return commit(body.tree, body.parents, body.message);
    if (path === '/git/trees' && method === 'POST') {
      const before = Object.fromEntries(trees.get(body.base_tree).tree.map(({ path, ...entry }) => [path, entry]));
      for (const { path, ...entry } of body.tree) {
        if (entry.sha === null) delete before[path];
        else before[path] = entry;
      }
      return tree(before);
    }
    if (path === '/git/refs' && method === 'POST') {
      const branch = body.ref.slice('refs/heads/'.length);
      assert.ok(branch.startsWith('cms-release/') || branch.startsWith('cms-recovery/'));
      assert.ok(!refs.has(branch), 'Candidate branches are immutable');
      refs.set(branch, body.sha);
      return { ref: body.ref, object: { sha: body.sha } };
    }
    if (path === '/actions/workflows/system-updates.yml/dispatches' && method === 'POST') return null;
    throw new Error('Unexpected API request ' + path);
  }
  return { api: { request }, main, staged, candidate, calls, refs, commits, tree, commit, baseFiles, updatedFiles, inputs,
    writes: () => calls.filter(call => call.method !== 'GET') };
}

test('requires an explicit owner-approved dispatch, exact SHA and exact Ready deploy reference', () => {
  const env = dispatchEnvironment();
  assert.equal(readReleaseInputs(env).deployId, deployId);
  assert.equal(readReleaseInputs(env, true).selectedSha, env.RELEASE_COMMIT_SHA);
  for (const change of [{ GITHUB_REF: 'refs/heads/cms-updates' }, { APPROVE_PRIVATE_RELEASE: 'false' },
    { EXPECTED_STAGING_SHA: 'short' }, { VERIFIED_NETLIFY_DEPLOY_ID: 'bad' }]) {
    assert.throws(() => readReleaseInputs({ ...env, ...change }));
  }
  assert.throws(() => readReleaseInputs({ ...env, APPROVE_RECOVERY: 'false' }, true));
});

test('prepares exactly the tested private tree from current main, with immutable candidate and fresh QA', async () => {
  const f = fixture({ netlifyKnown: true });
  const ready = await prepareRelease(f.api, policy, f.inputs);
  const candidate = f.commits.get(ready.sha);
  assert.equal(ready.record.deployment.kind, 'github-netlify-check');
  assert.equal(f.refs.get('main'), f.main.sha);
  assert.equal(f.refs.get('cms-updates'), f.staged.sha);
  assert.equal(candidate.tree.sha, f.staged.tree.sha);
  assert.deepEqual(candidate.parents, [{ sha: f.main.sha }]);
  assert.match(ready.branch, /^cms-release\/[a-f0-9]{40}-50-1$/);
  assert.match(candidate.message, /DALAYON_SYSTEM_RELEASE_V1:/);
  assert.deepEqual(f.writes().map(call => call.path), ['/git/commits', '/git/refs', '/actions/workflows/system-updates.yml/dispatches']);
  assert.deepEqual(f.writes().at(-1).body, { ref: ready.branch, inputs: { expected_head_sha: ready.sha } });
  const retry = await prepareRelease(f.api, policy, f.inputs);
  assert.equal(retry.sha, ready.sha);
  assert.equal(f.writes().filter(call => call.path === '/git/refs').length, 1);
});

test('records explicit owner verification when the private Netlify project exposes no GitHub deploy evidence', async () => {
  const f = fixture();
  const ready = await prepareRelease(f.api, policy, f.inputs);
  assert.deepEqual(ready.record.deployment, { kind: 'owner-verified-private-deploy', deployId });
});

test('reviewed TypeScript release and recovery retain the exact compiler receipt and restore its configuration only', async () => {
  const f = fixture({ typescriptMigration: true });
  const release = await prepareRelease(f.api, policy, f.inputs);
  assert.equal(release.record.kind, 'typescript-7');
  assert.equal(release.record.typescriptVersion, '7.1.2');
  assert.deepEqual(release.paths, ['package-lock.json', 'package.json', 'tsconfig.json']);
  const currentFiles = { ...f.updatedFiles, 'src/new-feature.ts': file('subsequent custom feature') };
  const current = f.commit(f.tree(currentFiles).sha, [release.sha], 'Approved release then later work');
  f.refs.set('main', current.sha);
  const recovery = await prepareRecovery(f.api, policy, { ...f.inputs, selectedSha: release.sha, workflowSha: current.sha, runId: 51 });
  assert.equal(f.commits.get(recovery.sha).tree.sha, f.tree({ ...currentFiles, 'package.json': f.baseFiles['package.json'],
    'package-lock.json': f.baseFiles['package-lock.json'], 'tsconfig.json': f.baseFiles['tsconfig.json'] }).sha);
  assert.equal(f.refs.get('main'), current.sha);
  const protectedStage = fixture({ typescriptMigration: true, protectedChange: true });
  await assert.rejects(prepareRelease(protectedStage.api, policy, protectedStage.inputs), /protected files/);
  assert.deepEqual(protectedStage.writes(), []);
});

test('reviewed major technology release preserves the exact approved versions and recovers dependencies only', async () => {
  const f = fixture({ technologyMajor: true });
  const release = await prepareRelease(f.api, policy, f.inputs);
  assert.equal(release.record.kind, 'technology-major');
  assert.deepEqual(release.record.majorVersions, technologyMajors);
  assert.deepEqual(release.paths, ['package-lock.json', 'package.json']);
  const currentFiles = { ...f.updatedFiles, 'src/new-feature.ts': file('subsequent custom feature') };
  const current = f.commit(f.tree(currentFiles).sha, [release.sha], 'Approved technology release and later custom work');
  f.refs.set('main', current.sha);
  const recovery = await prepareRecovery(f.api, policy, { ...f.inputs, selectedSha: release.sha, workflowSha: current.sha, runId: 51 });
  assert.deepEqual(recovery.paths, ['package-lock.json', 'package.json']);
  assert.equal(f.commits.get(recovery.sha).tree.sha, f.tree({ ...currentFiles, 'package.json': f.baseFiles['package.json'],
    'package-lock.json': f.baseFiles['package-lock.json'] }).sha);
  assert.equal(f.refs.get('main'), current.sha);
  const changedApproval = fixture({ technologyMajor: true });
  changedApproval.staged.message = changedApproval.staged.message.replace('"to":"8.0.0"', '"to":"7.6.0"');
  await assert.rejects(prepareRelease(changedApproval.api, policy, changedApproval.inputs), /major approval versions/);
  assert.deepEqual(changedApproval.writes(), []);
  const protectedStage = fixture({ technologyMajor: true, protectedChange: true });
  await assert.rejects(prepareRelease(protectedStage.api, policy, protectedStage.inputs), /manifest and resolved lockfile only/);
  assert.deepEqual(protectedStage.writes(), []);
  f.staged.message = f.staged.message.replace('"to":"8.0.0"', '"to":"9.0.0"');
  await assert.rejects(prepareRecovery(f.api, policy, { ...f.inputs, selectedSha: release.sha, workflowSha: current.sha, runId: 52 }),
    /differ from the original private staging approval/);
});

test('blocks stale, unapproved, unsafe, failed or mismatched staging without any candidate writes', async () => {
  for (const options of [{ permission: 'write' }, { missingReceipt: true }, { staleReceipt: true },
    { approvalFailed: true }, { differentStageTree: true }, { protectedChange: true }, { behind: true },
    { qaFailed: true }, { skippedStep: true }, { netlifyKnown: true, netlifyFailed: true }]) {
    const f = fixture(options);
    await assert.rejects(prepareRelease(f.api, policy, f.inputs), undefined, JSON.stringify(options));
    assert.deepEqual(f.writes(), [], JSON.stringify(options));
  }
});

test('recovery prepares only the exact reverted release changes and preserves subsequent content and custom features', async () => {
  const f = fixture();
  const release = await prepareRelease(f.api, policy, f.inputs);
  const currentFiles = { ...f.updatedFiles, 'content/main.json': file('new content'), 'src/later.ts': file('later feature') };
  const current = f.commit(f.tree(currentFiles).sha, [release.sha], 'Merged release and later content');
  f.refs.set('main', current.sha);
  const result = await prepareRecovery(f.api, policy, { ...f.inputs, selectedSha: release.sha, workflowSha: current.sha, runId: 51 });
  assert.match(result.branch, /^cms-recovery\/[a-f0-9]{40}-51-1$/);
  const recovery = f.commits.get(result.sha);
  assert.equal(recovery.tree.sha, f.tree({ ...currentFiles, 'package.json': f.baseFiles['package.json'],
    'package-lock.json': f.baseFiles['package-lock.json'] }).sha);
  assert.deepEqual(recovery.parents, [{ sha: current.sha }]);
  assert.equal(f.refs.get('main'), current.sha);
  assert.match(recovery.message, /DALAYON_SYSTEM_RECOVERY_V1:/);
  assert.deepEqual(f.writes().at(-1).body, { ref: result.branch, inputs: { expected_head_sha: result.sha } });
});

test('recovery blocks an unmerged release and later changes to any released file', async () => {
  const f = fixture();
  const release = await prepareRelease(f.api, policy, f.inputs);
  await assert.rejects(prepareRecovery(f.api, policy, { ...f.inputs, selectedSha: release.sha, runId: 51 }), /not in current main history/);
  const current = f.commit(f.tree({ ...f.updatedFiles, 'package.json': file('newly changed') }).sha, [release.sha], 'Changed package later');
  f.refs.set('main', current.sha);
  await assert.rejects(prepareRecovery(f.api, policy, { ...f.inputs, selectedSha: release.sha, workflowSha: current.sha, runId: 51 }),
    /changed afterward/);
  assert.equal(f.writes().filter(call => call.path === '/git/refs').length, 1);
});

test('recovery handles additions and removals while preserving unrelated current files', () => {
  const before = new Map([['removed.ts', file('old')], ['other.ts', file('old other')]]);
  const released = new Map([['added.ts', file('new')], ['other.ts', file('old other')]]);
  const current = new Map([...released, ['other.ts', file('new other')], ['later.ts', file('later')]]);
  const plan = recoveryChanges(before, released, current);
  assert.equal(plan.expected.get('added.ts'), undefined);
  assert.deepEqual(plan.expected.get('removed.ts'), file('old'));
  assert.deepEqual(plan.expected.get('other.ts'), file('new other'));
  assert.deepEqual(plan.expected.get('later.ts'), file('later'));
});

test('release and recovery branches are blocked in both Netlify contexts and by the build entry point', () => {
  const config = readFileSync(new URL('../netlify.toml', import.meta.url), 'utf8');
  const ignoreRules = config.split('\n').filter(line => line.startsWith('  ignore ='));
  assert.equal(ignoreRules.length, 2);
  for (const rule of ignoreRules) {
    assert.match(rule, /cms-release\/\*/);
    assert.match(rule, /cms-recovery\/\*/);
  }
  for (const branch of ['cms-release/review', 'cms-recovery/review']) {
    for (const key of ['BRANCH', 'HEAD']) {
      const result = spawnSync(process.execPath, ['scripts/build-netlify.mjs'], {
        env: { ...process.env, [key]: branch }, encoding: 'utf8',
      });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /Release and recovery candidates run GitHub QA/);
    }
  }
});
