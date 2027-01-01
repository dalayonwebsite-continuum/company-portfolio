import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import {
  readReviewInputs, verifyNodeRelease, readNetlifyNodePin, verifyNodeCandidate, buildNodeRuntimeProposal,
  verifyActionCandidate, verifyOfficialAction, reviewPlatform, verifyAutomaticSource, repositoryApi,
} from './technology-platform-review.mjs';

const repository = 'dalayonwebsite-continuum/company-portfolio';
const main = 'a'.repeat(40);
const head = 'b'.repeat(40);
const baseTree = 'c'.repeat(40);
const headTree = 'd'.repeat(40);
const version = '26.2.1';
const currentConfig = '[build]\ncommand = "npm run build:netlify"\n[build.environment]\n  NODE_VERSION = "24"\n  SECRETS_SCAN_OMIT_KEYS = "NEXT_PUBLIC_TINA_CLIENT_ID"\n[[headers]]\n  for = "/admin/*"\n';
const proposedConfig = currentConfig.replace('"24"', `"${version}"`);
const currentWorkflow = 'jobs:\n  qa:\n    permissions:\n      contents: read\n    steps:\n      - uses: actions/setup-node@' + '1'.repeat(40) + ' # v7.2.0\n        with:\n          node-version: "24"\n      - run: npm run qa:update\n';
const proposedWorkflow = currentWorkflow.replace('"24"', `"${version}"`);
const schedule = { v26: { lts: '2026-10-01', end: '2029-04-01' }, v24: { lts: '2025-10-01', end: '2028-04-01' } };
const releases = [{ version: `v${version}`, date: '2026-11-15', lts: 'LTS', files: ['linux-x64'] }];
const now = new Date('2026-12-26');
const delta = (before, after) => ({ before, after });
const normalRuntimeFiles = () => new Map([
  ['netlify.toml', delta(currentConfig, proposedConfig)],
  ['.github/workflows/system-updates.yml', delta(currentWorkflow, proposedWorkflow)],
]);

test('automatic runtime preparation only changes exact supported pins and rejects unknown selectors', () => {
  const files = new Map([['netlify.toml', currentConfig], ['.github/workflows/system-updates.yml', currentWorkflow],
    ['infra/gmail-push/Dockerfile', 'FROM node:24-slim\nUSER node\n']]);
  const proposal = buildNodeRuntimeProposal(files, version);
  assert.equal(proposal.get('netlify.toml').after, proposedConfig);
  assert.equal(proposal.get('.github/workflows/system-updates.yml').after, proposedWorkflow);
  assert.equal(proposal.get('infra/gmail-push/Dockerfile').after, `FROM node:${version}-slim\nUSER node\n`);
  assert.throws(() => buildNodeRuntimeProposal(files, '22.2.0'), /cannot downgrade/);
  files.set('.github/workflows/unsafe.yml', 'node-version: ${{ inputs.runtime }}');
  assert.throws(() => buildNodeRuntimeProposal(files, version), /selector requires individual review/);
});

test('requires the trusted current-main owner dispatch, and optional PR data must be paired', () => {
  const env = { REVIEW_KIND: 'node', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main', GITHUB_REPOSITORY: repository,
    GITHUB_SHA: main, GITHUB_ACTOR: 'dalayonwebsite-continuum', GITHUB_TRIGGERING_ACTOR: 'dalayonwebsite-continuum', EXPECTED_NODE_VERSION: version };
  assert.equal(readReviewInputs(env).mainSha, main);
  assert.equal(readReviewInputs(env).headSha, undefined);
  assert.throws(() => readReviewInputs({ ...env, GITHUB_REF: 'refs/heads/cms-updates' }), /main branch/);
  assert.throws(() => readReviewInputs({ ...env, EXPECTED_NODE_VERSION: '26' }), /exact stable/);
  assert.throws(() => readReviewInputs({ ...env, EXPECTED_NODE_VERSION: '26.0.0-rc.1' }), /exact stable/);
  assert.throws(() => readReviewInputs({ ...env, UPDATE_PR: '1' }), /both/);
  assert.throws(() => readReviewInputs({ ...env, REVIEW_KIND: 'actions', EXPECTED_HEAD_SHA: head }), /both/);
  assert.equal(readReviewInputs({ ...env, REVIEW_KIND: 'actions', UPDATE_PR: '9', EXPECTED_HEAD_SHA: head }).headSha, head);
  const bot = { ...env, GITHUB_ACTOR: 'github-actions[bot]', GITHUB_TRIGGERING_ACTOR: 'github-actions[bot]' };
  assert.throws(() => readReviewInputs(bot), /trusted automatic review/);
  assert.throws(() => readReviewInputs({ ...env, AUTO_REVIEW_RUN: '111', AUTO_REVIEW_ATTEMPT: '1' }), /trusted automatic review/);
  assert.throws(() => readReviewInputs({ ...bot, AUTO_REVIEW_RUN: '111' }), /trusted automatic review/);
  assert.deepEqual(readReviewInputs({ ...bot, AUTO_REVIEW_RUN: '111', AUTO_REVIEW_ATTEMPT: '1' }).automatic, { run: 111, attempt: 1 });
});

test('accepts an exact supported official LTS release and rejects future, retired, non-LTS and downgraded targets', () => {
  assert.equal(verifyNodeRelease(version, releases, schedule, '24', now), version);
  assert.throws(() => verifyNodeRelease(version, releases, schedule, '27', now), /above/);
  assert.throws(() => verifyNodeRelease('26.2.2', releases, schedule, '24', now), /official released LTS/);
  assert.throws(() => verifyNodeRelease(version, [{ ...releases[0], lts: false }], schedule, '24', now), /LTS/);
  assert.throws(() => verifyNodeRelease(version, releases, { v26: { lts: '2027-01-01', end: '2029-01-01' } }, '24', now), /LTS/);
  assert.throws(() => verifyNodeRelease(version, releases, { v26: { lts: '2026-10-01', end: '2027-01-31' } }, '24', now), /60 days/);
  assert.throws(() => verifyNodeRelease(version, [{ ...releases[0], files: [] }], schedule, '24', now), /Linux build/);
});

test('validates real Netlify Node runtime config and only exact candidate pin replacements', () => {
  assert.equal(readNetlifyNodePin(currentConfig), '24');
  assert.equal(readNetlifyNodePin(readFileSync(new URL('../netlify.toml', import.meta.url), 'utf8')), '24');
  assert.throws(() => readNetlifyNodePin(currentConfig + '\n[context.other.environment]\nNODE_VERSION = "22"\n'), /single trusted/);
  assert.deepEqual(verifyNodeCandidate(normalRuntimeFiles(), version), { testDocker: false });
  const badCommand = normalRuntimeFiles();
  badCommand.set('netlify.toml', delta(currentConfig, proposedConfig.replace('npm run build:netlify', 'npm run other')));
  assert.throws(() => verifyNodeCandidate(badCommand, version), /protected/);
  const badWorkflow = normalRuntimeFiles();
  badWorkflow.set('.github/workflows/system-updates.yml', delta(currentWorkflow, proposedWorkflow.replace('contents: read', 'contents: write')));
  assert.throws(() => verifyNodeCandidate(badWorkflow, version), /protected/);
  const badPath = normalRuntimeFiles();
  badPath.set('src/pages/index.astro', delta('one', 'two'));
  assert.throws(() => verifyNodeCandidate(badPath, version), /protected/);
  const badPin = normalRuntimeFiles();
  badPin.set('.github/workflows/system-updates.yml', delta(currentWorkflow, proposedWorkflow.replace(version, '26.3.0')));
  assert.throws(() => verifyNodeCandidate(badPin, version), /protected/);
  const missingQa = normalRuntimeFiles();
  missingQa.delete('.github/workflows/system-updates.yml');
  assert.throws(() => verifyNodeCandidate(missingQa, version), /QA runtime/);
});

test('reviews consistent engine metadata and Docker base without touching dependencies or worker commands', () => {
  const files = normalRuntimeFiles();
  const manifest = { engines: { node: '>=22.23.4' }, dependencies: { astro: '^7.5.3' }, scripts: { qa: 'test' } };
  const lock = { packages: { '': { engines: { node: manifest.engines.node } }, 'node_modules/astro': { version: '7.5.3' } } };
  const proposed = structuredClone(manifest);
  const proposedLock = structuredClone(lock);
  proposed.engines.node = proposedLock.packages[''].engines.node = `>=${version}`;
  files.set('package.json', delta(JSON.stringify(manifest), JSON.stringify(proposed)));
  files.set('package-lock.json', delta(JSON.stringify(lock), JSON.stringify(proposedLock)));
  files.set('infra/gmail-push/Dockerfile', delta('FROM node:24-slim\nCMD ["node", "server.mjs"]', `FROM node:${version}-slim\nCMD ["node", "server.mjs"]`));
  assert.deepEqual(verifyNodeCandidate(files, version), { testDocker: true });
  const badManifest = structuredClone(proposed);
  badManifest.scripts.qa = 'skip';
  files.set('package.json', delta(JSON.stringify(manifest), JSON.stringify(badManifest)));
  assert.throws(() => verifyNodeCandidate(files, version), /only the Node engine/);
  files.set('package.json', delta(JSON.stringify(manifest), JSON.stringify(proposed)));
  files.delete('package-lock.json');
  assert.throws(() => verifyNodeCandidate(files, version), /root lockfile/);
});

const checkout = '2'.repeat(40);
const setup = '3'.repeat(40);
const upload = '4'.repeat(40);
const download = '5'.repeat(40);
const checkoutNext = '6'.repeat(40);
const actionsWorkflow = `steps:\n  - uses: actions/checkout@${checkout} # v7.0.1\n  - uses: actions/setup-node@${setup} # v7.2.0\n  - uses: actions/upload-artifact@${upload}\n  - uses: actions/download-artifact@${download}\n  - run: npm run qa:update\n`;
const actionsCandidate = actionsWorkflow.replace(checkout, checkoutNext).replace('v7.0.1', 'v8.0.0');
const workflow = '.github/workflows/system-updates.yml';

test('only accepts consistent existing full SHA action replacements, with no workflow execution or permissions changes', () => {
  const baseline = new Map([[workflow, actionsWorkflow]]);
  const files = new Map([[workflow, delta(actionsWorkflow, actionsCandidate)]]);
  const result = verifyActionCandidate(baseline, files);
  assert.equal(result.pins.checkout, checkoutNext);
  assert.deepEqual(result.updated, { checkout: checkoutNext });
  files.set(workflow, delta(actionsWorkflow, actionsCandidate.replace('npm run qa:update', 'echo skip')));
  assert.throws(() => verifyActionCandidate(baseline, files), /protected/);
  files.set(workflow, delta(actionsWorkflow, actionsCandidate.replace(checkoutNext, 'main')));
  assert.throws(() => verifyActionCandidate(baseline, files), /protected/);
  files.set(workflow, delta(actionsWorkflow, actionsCandidate));
  baseline.set('.github/workflows/other.yml', actionsWorkflow);
  assert.throws(() => verifyActionCandidate(baseline, files), /Inconsistent/);
  baseline.delete('.github/workflows/other.yml');
  files.set('scripts/qa-update.mjs', delta('a', 'b'));
  assert.throws(() => verifyActionCandidate(baseline, files), /Only existing/);
});

test('the real current workflow set is consistently pinned including the local action test harness', () => {
  const directory = new URL('../.github/workflows/', import.meta.url);
  const files = readdirSync(directory).filter(path => /\.ya?ml$/.test(path));
  const baseline = new Map(files.map(path => ['.github/workflows/' + path, readFileSync(new URL(path, directory), 'utf8')]));
  // The fixture models a future official checkout release replacing every
  // current pin. Existing local test invocations stay unchanged.
  const oldSha = baseline.get('.github/workflows/system-updates.yml').match(/uses:\s*actions\/checkout@([a-f0-9]{40})/)[1];
  const newSha = 'f'.repeat(40);
  const changed = new Map([...baseline].filter(([, text]) => text.includes(`actions/checkout@${oldSha}`))
    .map(([path, before]) => [path, delta(before, before.replaceAll(`actions/checkout@${oldSha}`, `actions/checkout@${newSha}`))]));
  assert.equal(verifyActionCandidate(baseline, changed).pins.checkout, newSha);
});

test('verifies that the official latest stable action tag resolves to the exact proposed commit, including annotated tags', async () => {
  const repo = '/repos/actions/checkout';
  const tagSha = '7'.repeat(40);
  const make = overrides => ({ async request(path) {
    const replies = {
      [`${repo}/releases/latest`]: { tag_name: 'v8.0.0', draft: false, prerelease: false },
      [`${repo}/git/ref/tags/v8.0.0`]: { ref: 'refs/tags/v8.0.0', object: { type: 'tag', sha: tagSha } },
      [`${repo}/git/tags/${tagSha}`]: { sha: tagSha, object: { type: 'commit', sha: checkoutNext } },
      ...overrides,
    };
    assert.ok(replies[path], `unexpected path ${path}`);
    return replies[path];
  } });
  assert.equal(await verifyOfficialAction(make(), 'checkout', checkoutNext), 'v8.0.0');
  await assert.rejects(verifyOfficialAction(make(), 'checkout', checkout), /exact official/);
  await assert.rejects(verifyOfficialAction(make({ [`${repo}/releases/latest`]: { tag_name: 'v8.0.0', prerelease: true, draft: false } }), 'checkout', checkoutNext), /official latest action release/);
  await assert.rejects(verifyOfficialAction(make(), 'unknown-action', checkoutNext), /Unsupported/);
});

function mockRuntimeApi({ drift = false, actor = 'admin', protectedFile = false, modifiedMode = false } = {}) {
  const repo = '/repos/' + repository;
  let mainReads = 0;
  const treeFiles = [{ path: 'netlify.toml', type: 'blob', mode: '100644', sha: '8'.repeat(40) },
    { path: '.github/workflows/system-updates.yml', type: 'blob', mode: '100644', sha: '9'.repeat(40) }];
  const pr = { number: 12, state: 'open', merged: false, draft: false, user: { type: 'User' }, changed_files: 2,
    base: { ref: 'main', sha: main, repo: { full_name: repository } },
    head: { ref: 'cms-migration/runtime-node-26', sha: head, repo: { full_name: repository } } };
  const record = { [`${repo}/collaborators/owner/permission`]: { permission: actor },
    [`${repo}/git/commits/${main}`]: { sha: main, tree: { sha: baseTree } },
    [`${repo}/git/commits/${head}`]: { sha: head, tree: { sha: headTree } },
    [`${repo}/git/trees/${baseTree}?recursive=1`]: { sha: baseTree, truncated: false, tree: treeFiles },
    [`${repo}/git/trees/${headTree}?recursive=1`]: { sha: headTree, truncated: false, tree: modifiedMode ? [treeFiles[0], { ...treeFiles[1], mode: '120000' }] : treeFiles },
    [`${repo}/pulls/12`]: pr,
    [`${repo}/compare/${main}...${head}?per_page=100`]: { status: 'ahead', behind_by: 0, ahead_by: 1, base_commit: { sha: main }, merge_base_commit: { sha: main },
      files: [{ filename: 'netlify.toml', status: 'modified' }, { filename: protectedFile ? 'src/server.mjs' : '.github/workflows/system-updates.yml', status: 'modified' }] },
    [`${repo}/contents/netlify.toml?ref=${main}`]: currentConfig,
    [`${repo}/contents/netlify.toml?ref=${head}`]: proposedConfig,
    [`${repo}/contents/.github/workflows/system-updates.yml?ref=${main}`]: currentWorkflow,
    [`${repo}/contents/.github/workflows/system-updates.yml?ref=${head}`]: proposedWorkflow,
  };
  return { async request(path) {
    if (path === `${repo}/git/ref/heads/main`) return { ref: 'refs/heads/main', object: { type: 'commit', sha: drift && ++mainReads > 1 ? 'e'.repeat(40) : main } };
    assert.ok(Object.hasOwn(record, path), `unexpected path ${path}`);
    return record[path];
  } };
}

test('trusted review binds exact current main, exact candidate, regular file modes, actor and verified Node evidence', async () => {
  const input = { kind: 'node', actors: ['owner'], mainSha: main, number: 12, headSha: head, version };
  const evidence = async () => ({ releases, schedule, now });
  const result = await reviewPlatform(mockRuntimeApi(), input, evidence);
  assert.equal(result.candidateSha, head);
  assert.equal(result.version, version);
  const baseline = await reviewPlatform(mockRuntimeApi(), { kind: 'node', actors: ['owner'], mainSha: main, version }, evidence);
  assert.equal(baseline.candidateSha, main);
  assert.equal(baseline.candidate, false);
  await assert.rejects(reviewPlatform(mockRuntimeApi({ drift: true }), input, evidence), /Main advanced/);
  await assert.rejects(reviewPlatform(mockRuntimeApi({ actor: 'write' }), input, evidence), /administrators/);
  await assert.rejects(reviewPlatform(mockRuntimeApi({ protectedFile: true }), input, evidence), /protected files/);
  await assert.rejects(reviewPlatform(mockRuntimeApi({ modifiedMode: true }), input, evidence), /regular files/);
});

test('automation verifies the originating scheduler identity, exact current main and run attempt', async () => {
  const input = { kind: 'node', actors: ['github-actions[bot]'], mainSha: main, version, automatic: { run: 111, attempt: 2 } };
  const path = '.github/workflows/auto-review-technology.yml';
  const make = (runChanges = {}, workflowChanges = {}) => ({ async request(url) {
    if (url.endsWith('/actions/workflows/auto-review-technology.yml')) return { id: 4, name: 'Technology stack automatic review', path, ...workflowChanges };
    assert.ok(url.endsWith('/actions/runs/111/attempts/2'));
    return { id: 111, run_attempt: 2, workflow_id: 4, path, head_sha: main, head_branch: 'main', head_repository: { full_name: repository },
      event: 'schedule', status: 'in_progress', ...runChanges };
  } });
  await verifyAutomaticSource(make(), input);
  await verifyAutomaticSource(make({ event: 'push' }), input);
  await verifyAutomaticSource(make({ status: 'completed', conclusion: 'success' }), input);
  for (const change of [{ head_sha: head }, { head_branch: 'other' }, { run_attempt: 1 }, { workflow_id: 3 }, { status: 'completed', conclusion: 'failure' }, { event: 'pull_request' }]) {
    await assert.rejects(verifyAutomaticSource(make(change), input), /exact trusted current-main/);
  }
  await assert.rejects(verifyAutomaticSource(make({}, { name: 'Other workflow' }), input), /exact trusted current-main/);
  await assert.rejects(verifyAutomaticSource(make(), { ...input, actors: ['owner'] }), /Only the exact trusted automatic/);
});

test('repository evidence uses bounded official responses and anonymous fallback only for public action repositories', async () => {
  const requests = [];
  const fetcher = async (url, options) => {
    requests.push([url, Boolean(options.headers.Authorization)]);
    if (options.headers.Authorization) return new Response('', { status: 403 });
    return new Response('{"ok":true}', { status: 200 });
  };
  const api = repositoryApi('fixture-token', fetcher);
  assert.deepEqual(await api.request('/repos/actions/checkout/releases/latest'), { ok: true });
  assert.deepEqual(requests.map(item => item[1]), [true, false]);
  await assert.rejects(api.request(`/repos/${repository}/git/ref/heads/main`), /HTTP 403/);
  assert.deepEqual(requests.map(item => item[1]), [true, false, true]);
  await assert.rejects(api.request('/repos/unknown/other/anything'), /Unexpected/);
  const oversized = repositoryApi('fixture-token', async () => new Response('{}', { headers: { 'content-length': '16777217' } }));
  await assert.rejects(oversized.request('/repos/actions/checkout/releases/latest'), /exceeds/);
});

test('platform workflows use separate, main-only evidence and least-privilege isolated compatibility jobs', () => {
  for (const name of ['review-node-runtime.yml', 'review-github-actions.yml']) {
    const source = readFileSync(new URL('../.github/workflows/' + name, import.meta.url), 'utf8');
    assert.match(source, /^permissions: \{\}$/m);
    assert.match(source, /github\.ref == 'refs\/heads\/main'/);
    assert.match(source, /needs: \[verify, compatibility\]/);
    assert.match(source, /npm run qa:update/);
    assert.doesNotMatch(source, /(?:contents|checks|actions|pull-requests|deployments): write|secrets\./);
  }
});
