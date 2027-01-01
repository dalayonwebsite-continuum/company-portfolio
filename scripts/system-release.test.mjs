import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import * as policy from './stage-system-update.mjs';
import { prepareRelease as prepareReleaseWithProbe, prepareRecovery, readReleaseInputs, recoveryChanges,
  verifyPrivateNetlifyAccess, netlifyDeployIdFromUrl, readApplyInputs, applySystemRelease } from './system-release.mjs';

const repository = 'dalayonwebsite-continuum/company-portfolio';
const sha = value => createHash('sha1').update(JSON.stringify(value)).digest('hex');
const file = value => ({ mode: '100644', type: 'blob', sha: sha(value) });
const deployId = 'a'.repeat(24);
const baselineDeployId = 'b'.repeat(24);
const freshQa = new Date(Date.now() - 60000).toISOString();
const anonymousAccess = { staging: 401, deployment: 401, editor: 401 };
const privateProbe = async () => ({ status: 401 });
const prepareRelease = (api, policy, inputs, probe = privateProbe) => prepareReleaseWithProbe(api, policy, inputs, probe);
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
  let applyPr;
  const workflows = {
    'approve-update-all.yml': { id: 10, name: 'Update All - Approve' },
    'stage-system-update.yml': { id: 11, name: 'Stage System Update' },
    'system-updates.yml': { id: 12, name: 'System Updates QA' },
    'prepare-system-release.yml': { id: 13, name: 'Prepare System Release' },
    'security-advisory-monitor.yml': { id: 14, name: 'Security Advisory Monitor' },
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
      status: 'completed', conclusion: 'success', created_at: freshQa, ...overrides };
  }
  const runs = new Map([
    [20, run(20, workflows[kind === 'combined' ? 'approve-update-all.yml' : 'stage-system-update.yml'], main.sha, 'main', options.approvalFailed ? { conclusion: 'failure' } : {})],
    [50, run(50, workflows['prepare-system-release.yml'], main.sha, 'main')],
  ]);
  function compare(base, tip, params) {
    if (base === main.sha && (tip === candidate.sha || tip === applyPr?.head.sha)) return {
      status: options.behind ? 'diverged' : 'ahead', ahead_by: 1, behind_by: options.behind ? 1 : 0,
      base_commit: { sha: base }, merge_base_commit: { sha: base },
      files: [
        { filename: 'package.json', status: 'modified' }, { filename: 'package-lock.json', status: 'modified' },
        ...(options.typescriptMigration ? [{ filename: 'tsconfig.json', status: 'modified' }] : []),
        ...(options.protectedChange ? [{ filename: 'content/main.json', status: 'modified' }] : []),
        ...(tip === applyPr?.head.sha && options.protectedRelease ? [{ filename: 'src/new-feature.ts', status: 'modified' }] : []),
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
    if (path === '/rules/branches/main') return options.unprotected ? [] : [{ type: 'required_status_checks', parameters: {
      strict_required_status_checks_policy: !options.relaxedRule, required_status_checks: [{ context: 'Compatibility and security' }],
    } }];
    if (path === '/pulls/' + applyPr?.number && method === 'GET') return applyPr;
    if (path === '/pulls/' + applyPr?.number + '/merge' && method === 'PUT') {
      assert.equal(body.sha, applyPr.head.sha);
      assert.equal(body.merge_method, 'merge');
      if (options.mergeRejected) throw new Error('GitHub rejected the merge');
      const merged = commit(commits.get(applyPr.head.sha).tree.sha,
        [options.mergeWrongParent ? sha('unexpected main') : refs.get('main'), applyPr.head.sha], 'Verified merge');
      refs.set('main', merged.sha);
      applyPr = { ...applyPr, state: 'closed', merged: true, merge_commit_sha: merged.sha };
      if (options.mergeTimeout) throw new Error('Synthetic merge response timeout');
      return { merged: true, sha: merged.sha };
    }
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
      if (path.includes('event=pull_request')) {
        const candidateQa = run(31, workflows['system-updates.yml'], applyPr.head.sha, applyPr.head.ref, {
          event: 'pull_request',
          pull_requests: [{ number: applyPr.number, base: { ref: 'main', sha: options.stalePrQa ? sha('old baseline') : main.sha }, head: { sha: applyPr.head.sha } }],
          ...(options.prQaFailed ? { conclusion: 'failure' } : {}),
        });
        return { total_count: 1, workflow_runs: [candidateQa] };
      }
      const stageQa = run(30, workflows['system-updates.yml'], staged.sha, 'cms-updates',
        { ...(options.qaFailed ? { conclusion: 'failure' } : {}),
          ...(options.staleQa ? { created_at: new Date(Date.now() - 73 * 3600000).toISOString() } : {}) });
      return { total_count: 1, workflow_runs: [stageQa] };
    }
    if (/^\/actions\/runs\/\d+\/attempts\/\d+\/jobs\?/.test(path)) {
      return { jobs: [{ name: 'Compatibility and security', conclusion: 'success',
        steps: options.skippedStep ? steps.slice(1) : steps }] };
    }
    if (/^\/actions\/runs\/\d+\/attempts\/\d+$/.test(path)) return runs.get(Number(path.split('/')[3]));
    if (path.includes('/check-runs?') && path.includes(main.sha)) return { check_runs: options.netlifyBaseline ? [{
      head_sha: main.sha, app: { slug: 'netlify' }, name: 'Netlify dalayon-website-continuum production deploy',
      status: 'completed', conclusion: 'success',
      details_url: 'https://app.netlify.com/projects/dalayon-website-continuum/deploys/' + baselineDeployId,
    }] : [] };
    if (path.includes('/check-runs?')) return { check_runs: options.netlifyKnown ? [{
      head_sha: staged.sha, app: { slug: 'netlify' }, name: 'Netlify dalayon-website-continuum branch deploy',
      status: 'completed', conclusion: options.netlifyFailed ? 'failure' : 'success',
      details_url: options.netlifyUnbound ? 'https://app.netlify.com/projects/dalayon-website-continuum' :
        'https://app.netlify.com/projects/dalayon-website-continuum/deploys/' + (options.netlifyMismatched ? baselineDeployId : deployId),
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
    if (path === '/actions/workflows/system-updates.yml/dispatches' && method === 'POST') {
      if (body.ref === 'main' && options.compatibilityDispatchFailed) throw new Error('Synthetic dispatch error');
      return null;
    }
    if (path === '/actions/workflows/security-advisory-monitor.yml/dispatches' && method === 'POST') {
      if (options.securityDispatchFailed) throw new Error('Synthetic security dispatch error');
      return null;
    }
    throw new Error('Unexpected API request ' + path);
  }
  function openRelease(ready, overrides = {}) {
    applyPr = { number: 41, state: 'open', merged: false, draft: false, mergeable: true, changed_files: ready.paths.length,
      head: { repo: { full_name: repository }, sha: ready.sha, ref: ready.branch },
      base: { repo: { full_name: repository }, sha: main.sha, ref: 'main' }, ...overrides };
    return { actors: ['owner'], workflowSha: main.sha, headSha: ready.sha, number: applyPr.number, runId: 70, runAttempt: 1 };
  }
  return { api: { request }, main, staged, candidate, calls, refs, commits, tree, commit, baseFiles, updatedFiles, inputs, openRelease,
    writes: () => calls.filter(call => call.method !== 'GET') };
}

test('requires an explicit owner-approved dispatch, exact SHA and exact Ready deploy reference', () => {
  const env = dispatchEnvironment();
  assert.equal(readReleaseInputs(env).deployId, deployId);
  assert.equal(readReleaseInputs({ ...env, PREVIOUS_READY_NETLIFY_DEPLOY_ID: baselineDeployId }).previousDeployId, baselineDeployId);
  assert.equal(readReleaseInputs(env, true).selectedSha, env.RELEASE_COMMIT_SHA);
  for (const change of [{ GITHUB_REF: 'refs/heads/cms-updates' }, { APPROVE_PRIVATE_RELEASE: 'false' },
    { EXPECTED_STAGING_SHA: 'short' }, { VERIFIED_NETLIFY_DEPLOY_ID: 'bad' },
    { PREVIOUS_READY_NETLIFY_DEPLOY_ID: deployId }, { PREVIOUS_READY_NETLIFY_DEPLOY_ID: 'bad' }]) {
    assert.throws(() => readReleaseInputs({ ...env, ...change }));
  }
  assert.throws(() => readReleaseInputs({ ...env, APPROVE_RECOVERY: 'false' }, true));
});

test('final apply inputs require explicit approval, exact release PR and current dispatch base', () => {
  const env = { ...dispatchEnvironment(), UPDATE_PR: '41', EXPECTED_HEAD_SHA: sha('prepared release'),
    EXPECTED_BASE_SHA: dispatchEnvironment().GITHUB_SHA, APPROVE_APPLY: 'true' };
  assert.equal(readApplyInputs(env).number, 41);
  assert.equal(readApplyInputs(env).headSha, env.EXPECTED_HEAD_SHA);
  for (const change of [{ UPDATE_PR: 'abc' }, { APPROVE_APPLY: 'false' }, { EXPECTED_HEAD_SHA: 'short' },
    { EXPECTED_BASE_SHA: sha('stale') }, { GITHUB_REF: 'refs/heads/cms-updates' }]) {
    assert.throws(() => readApplyInputs({ ...env, ...change }));
  }
});

test('prepares exactly the tested private tree from current main, with immutable candidate and fresh QA', async () => {
  const f = fixture({ netlifyKnown: true });
  const ready = await prepareRelease(f.api, policy, f.inputs);
  const candidate = f.commits.get(ready.sha);
  assert.equal(ready.record.deployment.kind, 'github-netlify-check');
  assert.deepEqual(ready.record.deployment.anonymousAccess, anonymousAccess);
  assert.equal(ready.record.stageQaStartedAt, freshQa);
  assert.deepEqual(ready.record.recoveryBaseline, { commit: f.main.sha, tree: f.main.tree.sha, previousDeploy: null });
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
  assert.deepEqual(ready.record.deployment, { kind: 'owner-verified-private-deploy', deployId, anonymousAccess });
});

test('records an unbound Netlify check as qualified owner verification and rejects a different exact deployment', async () => {
  const f = fixture({ netlifyKnown: true, netlifyUnbound: true });
  const ready = await prepareRelease(f.api, policy, f.inputs);
  assert.deepEqual(ready.record.deployment, { kind: 'owner-verified-private-deploy', deployId,
    providerEvidence: 'github-netlify-check', anonymousAccess });
  const mismatched = fixture({ netlifyKnown: true, netlifyMismatched: true });
  await assert.rejects(prepareRelease(mismatched.api, policy, mismatched.inputs), /different deployment ID/);
  assert.deepEqual(mismatched.writes(), []);
  assert.equal(netlifyDeployIdFromUrl('https://evil.invalid/?url=https://' + deployId + '--dalayon-website-continuum.netlify.app'), null);
  assert.equal(netlifyDeployIdFromUrl('https://app.netlify.com/sites/dalayon-website-continuum/deploys/' + deployId), deployId);
});

test('requires anonymous denial on the stable stage, exact deploy and editor without sending credentials', async () => {
  const urls = [];
  const result = await verifyPrivateNetlifyAccess(deployId, async (url, options) => {
    urls.push(url);
    assert.equal(options.redirect, 'manual');
    assert.equal(options.headers, undefined);
    return { status: 403 };
  });
  assert.deepEqual(result, { staging: 403, deployment: 403, editor: 403 });
  assert.equal(urls.length, 3);
  assert.ok(urls[1].includes(deployId) && urls[2].endsWith('/admin/index.html'));
  const f = fixture();
  await assert.rejects(prepareRelease(f.api, policy, f.inputs, async () => ({ status: 200 })), /deny anonymous access/);
  assert.deepEqual(f.writes(), []);
});

test('persists and validates the exact code baseline and an optional prior Ready deployment reference', async () => {
  const automatic = fixture({ netlifyBaseline: true });
  const discovered = await prepareRelease(automatic.api, policy, automatic.inputs);
  assert.deepEqual(discovered.record.recoveryBaseline.previousDeploy, { id: baselineDeployId, verification: 'github-netlify' });
  const f = fixture({ netlifyBaseline: true });
  const release = await prepareRelease(f.api, policy, { ...f.inputs, previousDeployId: baselineDeployId });
  assert.deepEqual(release.record.recoveryBaseline, { commit: f.main.sha, tree: f.main.tree.sha,
    previousDeploy: { id: baselineDeployId, verification: 'github-netlify' } });
  const badRef = fixture({ netlifyBaseline: true });
  await assert.rejects(prepareRelease(badRef.api, policy, { ...badRef.inputs, previousDeployId: 'c'.repeat(24) }), /does not match/);
  const manual = fixture();
  const recorded = await prepareRelease(manual.api, policy, { ...manual.inputs, previousDeployId: baselineDeployId });
  assert.deepEqual(recorded.record.recoveryBaseline.previousDeploy, { id: baselineDeployId, verification: 'owner-recorded' });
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
    { qaFailed: true }, { staleQa: true }, { skippedStep: true }, { netlifyKnown: true, netlifyFailed: true }]) {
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

test('final apply merges only the exact prepared release and requests exact post-merge QA and security', async () => {
  const f = fixture();
  const ready = await prepareRelease(f.api, policy, f.inputs);
  const inputs = f.openRelease(ready);
  const writeCount = f.writes().length;
  const applied = await applySystemRelease(f.api, policy, inputs, privateProbe);
  assert.equal(applied.state, 'applied');
  assert.deepEqual(applied.checks, { compatibility: 'requested', security: 'requested' });
  assert.deepEqual(f.commits.get(applied.mergeSha).parents, [{ sha: f.main.sha }, { sha: ready.sha }]);
  assert.equal(f.commits.get(applied.mergeSha).tree.sha, f.staged.tree.sha);
  assert.equal(f.refs.get('main'), applied.mergeSha);
  assert.equal(f.refs.get('cms-updates'), f.staged.sha);
  const writes = f.writes().slice(writeCount);
  assert.deepEqual(writes.map(write => [write.path, write.method]), [
    ['/pulls/41/merge', 'PUT'],
    ['/actions/workflows/system-updates.yml/dispatches', 'POST'],
    ['/actions/workflows/security-advisory-monitor.yml/dispatches', 'POST'],
  ]);
  assert.deepEqual(writes[0].body, { sha: ready.sha, merge_method: 'merge' });
  assert.deepEqual(writes[1].body, { ref: 'main', inputs: { expected_head_sha: applied.mergeSha } });
  assert.deepEqual(writes[2].body, writes[1].body);
});

test('final apply rejects unapproved scope, stale or failed checks, changed stage, protected changes and relaxed branch rules without merging', async () => {
  for (const variant of ['permission', 'unprotected', 'relaxedRule', 'prQaFailed', 'stalePrQa', 'staleQa', 'protectedRelease',
    'branchMoved', 'stageMoved', 'mainMoved', 'arbitraryPr', 'otherRepo', 'invalidReceipt']) {
    const options = {};
    const f = fixture(options);
    const ready = await prepareRelease(f.api, policy, f.inputs);
    const inputs = f.openRelease(ready);
    if (variant === 'permission') options.permission = 'write';
    else if (variant === 'branchMoved') f.refs.set(ready.branch, f.candidate.sha);
    else if (variant === 'stageMoved') f.refs.set('cms-updates', f.candidate.sha);
    else if (variant === 'mainMoved') f.refs.set('main', f.candidate.sha);
    else if (variant === 'arbitraryPr' || variant === 'otherRepo') {
      f.openRelease(ready, { head: { sha: ready.sha, ref: variant === 'arbitraryPr' ? 'feature/arbitrary' : ready.branch,
        repo: { full_name: variant === 'otherRepo' ? 'another/portfolio' : repository } } });
    } else if (variant === 'invalidReceipt') f.commits.get(ready.sha).message = 'Not a trusted prepared release';
    else options[variant] = true;
    const writes = f.writes().length;
    await assert.rejects(applySystemRelease(f.api, policy, inputs, privateProbe), undefined, variant);
    assert.equal(f.writes().length, writes, variant);
  }
});

test('a rejected merge is never retried and a confirmed merge with a failed check dispatch reports partial success', async () => {
  const blocked = fixture({ mergeRejected: true });
  const prepared = await prepareRelease(blocked.api, policy, blocked.inputs);
  await assert.rejects(applySystemRelease(blocked.api, policy, blocked.openRelease(prepared), privateProbe), /did not apply/);
  assert.equal(blocked.writes().filter(write => write.method === 'PUT').length, 1);
  assert.equal(blocked.refs.get('main'), blocked.main.sha);

  const f = fixture({ securityDispatchFailed: true });
  const ready = await prepareRelease(f.api, policy, f.inputs);
  const inputs = f.openRelease(ready);
  const result = await applySystemRelease(f.api, policy, inputs, privateProbe);
  assert.equal(result.state, 'applied-checks-unconfirmed');
  assert.equal(result.checks.compatibility, 'requested');
  assert.equal(result.checks.security, 'dispatch-unconfirmed');
  assert.equal(f.refs.get('main'), result.mergeSha);
  await assert.rejects(applySystemRelease(f.api, policy, inputs, privateProbe), /Main advanced/);
  assert.equal(f.writes().filter(write => write.method === 'PUT').length, 1);
});

test('an ambiguous merge response is reconciled from the verified PR without repeating the merge', async () => {
  const f = fixture({ mergeTimeout: true });
  const ready = await prepareRelease(f.api, policy, f.inputs);
  const result = await applySystemRelease(f.api, policy, f.openRelease(ready), privateProbe);
  assert.equal(result.state, 'applied');
  assert.equal(f.writes().filter(write => write.method === 'PUT').length, 1);
  const mismatch = fixture({ mergeWrongParent: true });
  const wrong = await prepareRelease(mismatch.api, policy, mismatch.inputs);
  const review = await applySystemRelease(mismatch.api, policy, mismatch.openRelease(wrong), privateProbe);
  assert.equal(review.state, 'merged-unverified');
  assert.equal(mismatch.writes().filter(write => write.path.includes('/dispatches')).length, 1,
    'Only the earlier release candidate QA was dispatched.');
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
