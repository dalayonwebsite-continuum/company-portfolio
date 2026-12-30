import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runCloudUpdates, verifyCloudTargetScope } from './cloud-update-runner.mjs';

const repository = 'dalayonwebsite-continuum/company-portfolio';
const granted = { name: 'astro', from: '7.5.3', to: '7.5.5', kind: 'direct' };
const mainSha = 'a'.repeat(40);
const published = 'b'.repeat(24);
const time = Date.now();
const statusBranch = 'cms-migration/cloud-owner-status';
const qaSteps = ['Verify checked-out revision', 'Install locked dependencies', 'Test the security policy', 'Test the staging policy',
  'Evaluate production and development advisories', 'Install Chromium for browser checks', 'Run isolated update compatibility tests'];

function snapshot(astro = granted.from, graphql = '4.1.2', react = '19.2.0') {
  const manifest = { name: 'example', version: '1.0.0', dependencies: { astro: '^' + astro, react: '^' + react } };
  const entry = (name, version) => ({ version, resolved: 'https://registry.npmjs.org/' + name + '/-/' + name.split('/').at(-1) + '-' + version + '.tgz', integrity: 'sha512-' + 'A'.repeat(86) + '==' });
  return { manifest, lock: { name: manifest.name, version: manifest.version, lockfileVersion: 3, packages: {
    '': manifest, 'node_modules/astro': entry('astro', astro), 'node_modules/react': entry('react', react),
    'node_modules/@tinacms/graphql': entry('@tinacms/graphql', graphql),
  } } };
}

test('cloud scope accepts only exact authorized same-major versions', () => {
  verifyCloudTargetScope(snapshot(), snapshot(granted.to), [granted]);
  assert.throws(() => verifyCloudTargetScope(snapshot(), snapshot('7.6.0'), [granted]), /outside its exact selected versions/);
  assert.throws(() => verifyCloudTargetScope(snapshot(), snapshot(granted.to, '4.2.0'), [granted]), /unrelated monitored TinaCMS/);
  assert.throws(() => verifyCloudTargetScope(snapshot(), snapshot(granted.to, '4.1.2', '19.3.0'), [granted]), /outside its exact selected versions/);
  assert.throws(() => verifyCloudTargetScope(snapshot(), snapshot('8.0.0'), [{ ...granted, to: '8.0.0' }]), /Major/);
});

function fixture() {
  let sequence = 20;
  let tick = time;
  const sha = () => (++sequence).toString(16).padStart(40, '0');
  const refs = new Map([['main', mainSha]]);
  const files = new Map(), commits = new Map(), trees = new Map();
  const requests = [], runs = [];
  const original = snapshot();
  const grant = { id: '10-1', runId: 10, runAttempt: 1, targets: [{ ...granted, eligibleAt: time - 1 }], expiresAt: time + 86400000 };
  let active = [grant], releasePr, failProvider = false, flipPublished = false, mergeErrors = false, rejectMerge = false;

  function blob(value) { const id = sha(); files.set(id, value); return id; }
  function tree(entries) { const id = sha(); trees.set(id, entries); return id; }
  function createCommit(treeSha, parents, message, id = sha()) {
    const entry = { sha: id, message, tree: { sha: treeSha }, parents: parents.map(parent => ({ sha: parent })) };
    commits.set(id, entry);
    return entry;
  }
  function changeTree(parent, changes) {
    const merged = new Map(trees.get(parent).map(entry => [entry.path, entry]));
    changes.forEach(entry => merged.set(entry.path, entry));
    return tree([...merged.values()]);
  }
  const initialTree = tree([['package.json', original.manifest], ['package-lock.json', original.lock], ['README.md', 'baseline']]
    .map(([path, value]) => ({ path, type: 'blob', mode: '100644', sha: blob(JSON.stringify(value)) })));
  createCommit(initialTree, [], 'Test current main', mainSha);
  const workflowId = file => file === 'system-updates.yml' ? 1 : 2;
  const workflowName = file => file === 'system-updates.yml' ? 'System Updates QA' : 'Security Advisory Monitor';
  function addRun(file, branch, headSha, event = 'workflow_dispatch') {
    runs.push({ id: ++sequence, run_attempt: 1, workflow_id: workflowId(file), name: workflowName(file), head_branch: branch,
      head_sha: headSha, head_repository: { full_name: repository }, event, status: 'queued', created_at: new Date(time).toISOString(),
      ...(releasePr && event === 'pull_request' ? { pull_requests: [{ number: releasePr.number, head: { sha: headSha }, base: { ref: 'main', sha: mainSha } }] } : {}) });
  }
  const api = { async request(path, { method = 'GET', body, allowMissing = false, raw = false } = {}) {
    requests.push({ path, method, body });
    const url = new URL('https://fixture.invalid' + path);
    const route = url.pathname;
    if (route.startsWith('/git/ref/heads/')) {
      const branch = route.slice('/git/ref/heads/'.length), head = refs.get(branch);
      if (!head && allowMissing) return null;
      return { ref: 'refs/heads/' + branch, object: { type: 'commit', sha: head } };
    }
    if (route === '/git/refs' && method === 'POST') { refs.set(body.ref.slice('refs/heads/'.length), body.sha); return {}; }
    if (route.startsWith('/git/refs/heads/') && method === 'PATCH') { assert.equal(body.force, false); refs.set(route.slice('/git/refs/heads/'.length), body.sha); return {}; }
    if (route.startsWith('/git/commits/')) return commits.get(route.split('/').at(-1));
    if (route === '/git/commits' && method === 'POST') return createCommit(body.tree, body.parents, body.message);
    if (route.startsWith('/git/trees/')) { const id = route.split('/').at(-1); return { sha: id, truncated: false, tree: trees.get(id) }; }
    if (route === '/git/trees' && method === 'POST') return { sha: changeTree(body.base_tree, body.tree), truncated: false };
    if (route === '/git/blobs' && method === 'POST') return { sha: blob(Buffer.from(body.content, 'base64').toString('utf8')) };
    if (route.startsWith('/contents/')) {
      const filename = route.slice('/contents/'.length);
      if (method === 'PUT') {
        assert.equal(body.branch, statusBranch);
        const old = refs.get(statusBranch), previousTree = commits.get(old).tree.sha;
        const entry = { path: filename, type: 'blob', mode: '100644', sha: blob(Buffer.from(body.content, 'base64').toString('utf8')) };
        const statusCommit = createCommit(changeTree(previousTree, [entry]), [old], body.message);
        refs.set(statusBranch, statusCommit.sha);
        return { content: { sha: entry.sha }, commit: statusCommit };
      }
      const source = commits.get(url.searchParams.get('ref'));
      const file = trees.get(source.tree.sha).find(item => item.path === filename);
      if (!file && allowMissing) return null;
      const content = files.get(file.sha);
      return raw ? content : { type: 'file', sha: file.sha, encoding: 'base64', content: Buffer.from(content).toString('base64') };
    }
    if (route === '/commits') return [{ commit: { tree: { sha: initialTree } } }];
    if (route.startsWith('/actions/workflows/')) {
      const [file, suffix] = route.slice('/actions/workflows/'.length).split('/');
      if (suffix === 'dispatches') { addRun(file, body.ref, body.inputs.expected_head_sha); return null; }
      if (suffix === 'runs') {
        const filtered = runs.filter(run => run.workflow_id === workflowId(file) && run.head_sha === url.searchParams.get('head_sha') &&
          run.head_branch === url.searchParams.get('branch') && run.event === url.searchParams.get('event'));
        return { total_count: filtered.length, workflow_runs: filtered };
      }
      return { id: workflowId(file), name: workflowName(file), path: '.github/workflows/' + file, state: 'active' };
    }
    if (route.startsWith('/actions/runs/') && route.endsWith('/jobs')) return { jobs: [{ name: 'Compatibility and security', conclusion: 'success', steps: qaSteps.map(name => ({ name, conclusion: 'success' })) }] };
    if (route === '/rules/branches/main') return [{ type: 'required_status_checks', parameters: { strict_required_status_checks_policy: true,
      required_status_checks: [{ context: 'Compatibility and security' }] } }];
    if (route === '/pulls') return releasePr ? [{ number: releasePr.number }] : [];
    if (route === '/pulls/42') return structuredClone(releasePr);
    if (route === '/pulls/42/merge') {
      assert.deepEqual(body, { sha: releasePr.head.sha, merge_method: 'merge' });
      assert.equal(refs.get('main'), mainSha);
      if (rejectMerge) throw new Error('Fixture branch restriction rejected merge');
      const merged = createCommit(commits.get(body.sha).tree.sha, [mainSha, body.sha], 'Merge exact cloud release');
      refs.set('main', merged.sha);
      releasePr = { ...releasePr, state: 'closed', merged: true, merge_commit_sha: merged.sha };
      if (mergeErrors) throw new Error('Fixture unconfirmed merge');
      return { merged: true, sha: merged.sha };
    }
    throw new Error('Unexpected fixture request: ' + method + ' ' + path);
  } };
  const readApprovals = async () => ({ active: structuredClone(active), history: [structuredClone(grant)] });
  const options = {
    now: () => tick, readApprovals,
    resolve: async () => snapshot(granted.to), verifyArtifacts: async () => {}, verifyEvidence: async () => {},
    verifyDeploy: async ({ sha, branch }) => {
      if (failProvider) throw new Error('Private deployment verification unavailable.');
      assert.equal(sha, refs.get(branch));
      return { publishedDeployId: flipPublished ? 'c'.repeat(24) : published };
    },
    createPull: async body => {
      assert.equal(body.base, 'main');
      assert.equal(body.draft, false);
      const headSha = refs.get(body.head);
      releasePr = { number: 42, state: 'open', merged: false, draft: false, mergeable: true,
        head: { ref: body.head, sha: headSha, repo: { full_name: repository } }, base: { ref: 'main', sha: mainSha, repo: { full_name: repository } } };
      addRun('system-updates.yml', body.head, headSha, 'pull_request');
    },
  };
  return { requests, refs, runs, grant, options, cancel() { active = []; }, unavailableProvider() { failProvider = true; },
    changePublished() { flipPublished = true; }, unconfirmedMerge() { mergeErrors = true; }, rejectMerge() { rejectMerge = true; },
    occupyStage() { refs.set('cms-updates', createCommit(tree([{ path: 'README.md', type: 'blob', mode: '100644', sha: blob('manual') }]), [mainSha], 'manual pending').sha); },
    finishRuns(conclusion = 'success') { runs.filter(run => run.status === 'queued').forEach(run => Object.assign(run, { status: 'completed', conclusion })); },
    async step() { tick += 1000; return runCloudUpdates(api, { workflowSha: refs.get('main'), runId: ++sequence }, options); },
  };
}

test('cloud tests wait for the exact cooldown and preserve main and stage', async () => {
  const f = fixture();
  f.grant.targets[0].eligibleAt = time + 60000;
  const state = await f.step();
  assert.equal(state.status, 'waiting');
  assert.equal(f.refs.get('main'), mainSha);
  assert.equal(f.refs.has('cms-updates'), false);
  assert.equal(f.runs.length, 0);
});

test('owner cancellation and failed compatibility stop unattended application', async () => {
  const cancelled = fixture();
  assert.equal((await cancelled.step()).status, 'testing');
  cancelled.finishRuns();
  cancelled.cancel();
  assert.equal((await cancelled.step()).status, 'cancelled');
  assert.equal(cancelled.refs.has('cms-updates'), false);
  const failed = fixture();
  await failed.step();
  failed.finishRuns('failure');
  assert.equal((await failed.step()).status, 'blocked');
  assert.equal(failed.refs.get('main'), mainSha);
  assert.equal(failed.refs.has('cms-updates'), false);
});

test('cloud runner requires verified private provider evidence and preserves a pending manual stage', async () => {
  const unavailable = fixture();
  await unavailable.step();
  unavailable.finishRuns();
  unavailable.unavailableProvider();
  assert.match((await unavailable.step()).message, /verification unavailable/);
  assert.equal(unavailable.refs.has('cms-updates'), false);
  const occupied = fixture();
  occupied.occupyStage();
  const previous = occupied.refs.get('cms-updates');
  await occupied.step();
  occupied.finishRuns();
  assert.match((await occupied.step()).message, /Finish its owner review/);
  assert.equal(occupied.refs.get('cms-updates'), previous);
  assert.equal(occupied.refs.get('main'), mainSha);
  const noPrAccess = fixture();
  delete noPrAccess.options.createPull;
  await noPrAccess.step();
  noPrAccess.finishRuns();
  assert.match((await noPrAccess.step()).message, /cloud pull-request connection is required before staging/);
  assert.equal(noPrAccess.refs.has('cms-updates'), false);
});

test('cloud release needs passing exact PR checks and unchanged publication lock', async () => {
  const f = fixture();
  await f.step();
  f.finishRuns();
  assert.equal((await f.step()).status, 'staging');
  f.finishRuns();
  assert.equal((await f.step()).status, 'ready');
  assert.equal((await f.step()).status, 'ready');
  assert.equal(f.refs.get('main'), mainSha);
  f.finishRuns();
  f.changePublished();
  assert.match((await f.step()).message, /published deployment changed/);
  assert.equal(f.refs.get('main'), mainSha);
  assert.equal(f.requests.some(request => request.path.endsWith('/merge')), false);
});

test('cloud happy path applies once, confirms uncertain merge and verifies unpublished exact main', async () => {
  const f = fixture();
  assert.equal((await f.step()).status, 'testing');
  assert.equal(f.runs.length, 1);
  assert.equal((await f.step()).status, 'testing');
  assert.equal(f.runs.length, 1);
  f.finishRuns();
  assert.equal((await f.step()).status, 'staging');
  f.finishRuns();
  assert.equal((await f.step()).status, 'ready');
  f.finishRuns();
  f.unconfirmedMerge();
  assert.equal((await f.step()).status, 'testing');
  assert.notEqual(f.refs.get('main'), mainSha);
  assert.equal((await f.step()).status, 'testing');
  const mergedSha = f.refs.get('main');
  assert.equal(f.runs.filter(run => run.head_sha === mergedSha).length, 2);
  f.finishRuns();
  assert.equal((await f.step()).status, 'applied');
  assert.equal((await f.step()).status, 'waiting');
  assert.equal(f.requests.filter(request => request.path.endsWith('/merge')).length, 1);
});

test('a rejected protected merge is never automatically resubmitted', async () => {
  const f = fixture();
  await f.step();
  f.finishRuns();
  await f.step();
  f.finishRuns();
  await f.step();
  f.finishRuns();
  f.rejectMerge();
  assert.match((await f.step()).message, /rejected or could not be confirmed/);
  assert.match((await f.step()).message, /prior release merge could not be confirmed/);
  assert.equal(f.refs.get('main'), mainSha);
  assert.equal(f.requests.filter(request => request.path.endsWith('/merge')).length, 1);
});
