import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runCloudNotificationSample, runCloudUpdates, verifyCloudTargetScope } from './cloud-update-runner.mjs';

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

function fixture({ installed = granted.from } = {}) {
  let sequence = 20;
  let tick = time;
  const sha = () => (++sequence).toString(16).padStart(40, '0');
  const refs = new Map([['main', mainSha]]);
  const files = new Map(), commits = new Map(), trees = new Map();
  const requests = [], runs = [];
  const original = snapshot(installed);
  const grant = { id: '10-1', runId: 10, runAttempt: 1, targets: [{ ...granted, eligibleAt: time - 1 }], expiresAt: time + 86400000 };
  let active = [grant], releasePr, failProvider = false, flipPublished = false, mergeErrors = false, rejectMerge = false, sampleOutcomeWriteFailure = false;
  let applyingCheckpoint, appliedOutcomeWriteFailure = false;
  const owner = { login: repository.split('/')[0], type: 'User', id: 123 };
  const sampleEnvironment = { SEND_NOTIFICATION_SAMPLE: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REPOSITORY: repository, GITHUB_REF: 'refs/heads/main', GITHUB_SHA: mainSha, GITHUB_RUN_ID: '88', GITHUB_RUN_ATTEMPT: '1',
    GITHUB_ACTOR: owner.login, GITHUB_TRIGGERING_ACTOR: owner.login };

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
    if (path === '') return { owner, full_name: repository };
    if (route === '/actions/runs/88') return { id: 88, run_attempt: Number(sampleEnvironment.GITHUB_RUN_ATTEMPT), event: 'workflow_dispatch',
      head_sha: mainSha, head_branch: 'main', head_repository: { full_name: repository }, path: '.github/workflows/owner-cloud-updates.yml', actor: owner, triggering_actor: owner };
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
        const payload = JSON.parse(Buffer.from(body.content, 'base64').toString('utf8'));
        if (sampleOutcomeWriteFailure && payload.samples?.[0]?.status === 'sent') throw new Error('Fixture interrupted sample receipt write.');
        if (appliedOutcomeWriteFailure && payload.notifications?.[0]?.kind === 'applied' && payload.notifications[0].status === 'sent') throw new Error('Fixture interrupted completion receipt write.');
        const old = refs.get(statusBranch), previousTree = commits.get(old).tree.sha;
        const entry = { path: filename, type: 'blob', mode: '100644', sha: blob(Buffer.from(body.content, 'base64').toString('utf8')) };
        const statusCommit = createCommit(changeTree(previousTree, [entry]), [old], body.message);
        refs.set(statusBranch, statusCommit.sha);
        if (applyingCheckpoint && payload.entries.some(entry => entry.phase === 'applying')) {
          const callback = applyingCheckpoint;
          applyingCheckpoint = undefined;
          callback();
        }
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
  return { requests, refs, runs, grant, options, cancel() { active = []; }, unavailableProvider() { failProvider = true; }, availableProvider() { failProvider = false; },
    changePublished() { flipPublished = true; }, unconfirmedMerge() { mergeErrors = true; }, rejectMerge() { rejectMerge = true; },
    onApplyingCheckpoint(callback) { applyingCheckpoint = callback; },
    failAppliedOutcomeWrite(fail = true) { appliedOutcomeWriteFailure = fail; },
    occupyStage() { refs.set('cms-updates', createCommit(tree([{ path: 'README.md', type: 'blob', mode: '100644', sha: blob('manual') }]), [mainSha], 'manual pending').sha); },
    finishRuns(conclusion = 'success') { runs.filter(run => run.status === 'queued').forEach(run => Object.assign(run, { status: 'completed', conclusion })); },
    advanceTime(ms) { tick += ms; },
    statusData() {
      const head = refs.get(statusBranch);
      if (!head) return undefined;
      const file = trees.get(commits.get(head).tree.sha).find(item => item.path === 'owner-cloud-update-status.json');
      return JSON.parse(files.get(file.sha));
    },
    sampleEnvironment,
    failSampleOutcomeWrite() { sampleOutcomeWriteFailure = true; },
    async sample(sender, environment = sampleEnvironment) { return runCloudNotificationSample(api, environment, { now: () => tick, sender }); },
    async step() { tick += 1000; return runCloudUpdates(api, { workflowSha: refs.get('main'), runId: ++sequence }, options); },
  };
}

test('cloud tests wait for the exact cooldown and preserve main and stage', async () => {
  const f = fixture();
  f.grant.targets[0].eligibleAt = time + 60000;
  f.grant.targets.push({ name: 'react', from: '19.2.0', to: '19.3.0', kind: 'direct', eligibleAt: time + 60_000 });
  const state = await f.step();
  assert.equal(state.status, 'waiting');
  assert.equal(f.refs.get('main'), mainSha);
  assert.equal(f.refs.has('cms-updates'), false);
  assert.equal(f.runs.length, 0);
  assert.equal(f.statusData().entries.length, 2);
  assert.equal(f.statusData().events.length, 1);
});

test('owner cancellation and failed compatibility stop unattended application', async () => {
  const cancelled = fixture();
  const notices = [];
  cancelled.options.notificationSender = async event => { notices.push(event); return 'sent'; };
  assert.equal((await cancelled.step()).status, 'testing');
  cancelled.finishRuns();
  cancelled.cancel();
  assert.equal((await cancelled.step()).status, 'cancelled');
  assert.equal(cancelled.refs.has('cms-updates'), false);
  const failed = fixture();
  failed.options.notificationSender = cancelled.options.notificationSender;
  await failed.step();
  failed.finishRuns('failure');
  assert.equal((await failed.step()).status, 'blocked');
  assert.equal(failed.refs.get('main'), mainSha);
  assert.equal(failed.refs.has('cms-updates'), false);
  assert.equal(notices.length, 0);
  assert.equal(cancelled.statusData().notifications, undefined);
  assert.equal(failed.statusData().notifications, undefined);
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

test('cloud lifecycle records every group status and sends one email only after final verification', async () => {
  const f = fixture();
  const notices = [];
  f.options.notificationSender = async event => { notices.push(event); return 'sent'; };
  f.grant.targets[0].eligibleAt = time + 60_000;
  f.grant.targets.push({ name: 'react', from: '19.2.0', to: '19.3.0', kind: 'direct', eligibleAt: time + 60_000 });
  f.options.resolve = async () => snapshot(granted.to, '4.1.2', '19.3.0');
  assert.equal((await f.step()).status, 'waiting');
  assert.equal((await f.step()).status, 'waiting');
  assert.deepEqual(f.statusData().events.map(item => item.phase), ['cooldown']);
  assert.equal(notices.length, 0);
  f.advanceTime(60_000);
  assert.equal((await f.step()).status, 'testing');
  assert.equal(notices.length, 0);
  assert.equal((await f.step()).status, 'testing');
  f.finishRuns();
  assert.equal((await f.step()).status, 'staging');
  f.finishRuns();
  assert.equal((await f.step()).status, 'ready');
  f.finishRuns();
  assert.equal((await f.step()).status, 'testing');
  assert.equal(notices.length, 0);
  assert.equal((await f.step()).status, 'testing');
  f.finishRuns();
  assert.equal((await f.step()).status, 'applied');
  assert.equal((await f.step()).status, 'waiting');
  assert.deepEqual(notices.map(item => item.kind), ['applied']);
  assert.equal(notices[0].grantId, f.grant.id);
  assert.deepEqual(notices[0].targets, f.grant.targets.map(({ name, from, to }) => ({ name, from, to })));
  const data = f.statusData();
  assert.deepEqual(data.events.map(item => item.phase).reverse(), ['cooldown', 'preparing', 'candidate-tests', 'staging', 'release-checks', 'applying', 'post-release', 'applied']);
  assert.ok(data.events.every(item => item.grantId === f.grant.id && item.runId === f.grant.runId && Number.isFinite(Date.parse(item.updatedAt))));
  assert.deepEqual(data.notifications.map(({ kind, status }) => [kind, status]), [['applied', 'sent']]);
  assert.equal(data.job, null);
  assert.equal(f.requests.filter(item => item.path.endsWith('/merge')).length, 1);
});

test('uncertain notification delivery is not retried and cannot block the verified cloud release', async () => {
  const f = fixture();
  const notices = [];
  f.options.notificationSender = async event => {
    notices.push(event.kind);
    assert.equal(f.statusData().notifications[0].status, 'processing');
    throw new Error('Ambiguous send response');
  };
  await f.step();
  await f.step();
  f.finishRuns(); await f.step();
  f.finishRuns(); await f.step();
  f.finishRuns(); await f.step();
  await f.step(); f.finishRuns();
  assert.equal((await f.step()).status, 'applied');
  assert.equal((await f.step()).status, 'waiting');
  assert.deepEqual(notices, ['applied']);
  assert.deepEqual(f.statusData().notifications.map(({ kind, status }) => [kind, status]), [['applied', 'unknown']]);
});

test('protected merge rechecks consent and publication lock immediately after the application checkpoint', async () => {
  for (const invalidate of [f => f.cancel(), f => f.changePublished()]) {
    const f = fixture();
    const notices = [];
    f.options.notificationSender = async event => { notices.push(event.kind); return 'sent'; };
    f.onApplyingCheckpoint(() => invalidate(f));
    await f.step(); f.finishRuns();
    await f.step(); f.finishRuns();
    await f.step(); f.finishRuns();
    assert.equal((await f.step()).status, 'blocked');
    assert.equal(notices.length, 0);
    assert.equal(f.refs.get('main'), mainSha);
    assert.equal(f.requests.some(item => item.path.endsWith('/merge')), false);
  }
});

test('repeated blocked verification records dashboard history without sending email', async () => {
  const f = fixture();
  const notices = [];
  f.options.notificationSender = async event => { notices.push(event.kind); return 'sent'; };
  await f.step(); f.finishRuns(); f.unavailableProvider();
  assert.equal((await f.step()).status, 'blocked');
  assert.equal((await f.step()).status, 'blocked');
  assert.equal(notices.length, 0);
  assert.equal(f.statusData().notifications, undefined);
  assert.equal(f.statusData().events.filter(event => event.phase === 'blocked').length, 1);
  assert.equal(f.statusData().entries[0].lastPhase, 'candidate-tests');
  assert.equal(f.refs.get('main'), mainSha);
});

test('a failed post-release test or unavailable final private deployment cannot send a completion email', async () => {
  for (const failQa of [true, false]) {
    const f = fixture();
    const notices = [];
    f.options.notificationSender = async event => { notices.push(event.kind); return 'sent'; };
    await f.step(); f.finishRuns();
    await f.step(); f.finishRuns();
    await f.step(); f.finishRuns();
    assert.equal((await f.step()).status, 'testing');
    assert.notEqual(f.refs.get('main'), mainSha);
    assert.equal((await f.step()).status, 'testing');
    f.finishRuns(failQa ? 'failure' : 'success');
    if (!failQa) f.unavailableProvider();
    assert.equal((await f.step()).status, 'blocked');
    assert.equal(notices.length, 0);
    assert.equal(f.statusData().notifications, undefined);
    if (!failQa) {
      f.availableProvider();
      assert.equal((await f.step()).status, 'applied');
      assert.deepEqual(notices, ['applied']);
    }
  }
});

test('an interrupted completion receipt leaves the claimed email unretried after reconciliation', async () => {
  const f = fixture();
  let sent = 0;
  f.options.notificationSender = async () => {
    assert.equal(f.statusData().notifications[0].status, 'processing');
    sent++;
    return 'sent';
  };
  await f.step(); f.finishRuns();
  await f.step(); f.finishRuns();
  await f.step(); f.finishRuns();
  await f.step(); await f.step(); f.finishRuns();
  f.failAppliedOutcomeWrite();
  await assert.rejects(f.step(), /interrupted completion receipt write/);
  assert.equal(f.statusData().notifications[0].status, 'processing');
  f.failAppliedOutcomeWrite(false);
  assert.equal((await f.step()).status, 'applied');
  assert.equal((await f.step()).status, 'waiting');
  assert.equal(sent, 1);
  assert.equal(f.statusData().notifications[0].status, 'processing');
});

test('already installed versions and absent email configuration do not claim a fresh verified release', async () => {
  const installed = fixture({ installed: granted.to });
  const notices = [];
  installed.options.notificationSender = async event => { notices.push(event); return 'sent'; };
  assert.equal((await installed.step()).status, 'applied');
  assert.equal(installed.statusData().entries[0].phase, 'already-installed');
  assert.equal(notices.length, 0);
  assert.equal(installed.statusData().notifications, undefined);
  const absent = fixture();
  assert.equal((await absent.step()).status, 'testing');
  assert.equal(absent.statusData().notifications, undefined);
  absent.finishRuns(); await absent.step();
  absent.finishRuns(); await absent.step();
  absent.finishRuns(); await absent.step();
  await absent.step(); absent.finishRuns();
  assert.equal((await absent.step()).status, 'applied');
  assert.equal(absent.statusData().notifications[0].status, 'not-configured');
});

test('one explicit authenticated owner sample is claimed durably without processing real approvals', async () => {
  const f = fixture();
  const events = [];
  const sender = async event => {
    events.push(event);
    assert.equal(f.statusData().samples[0].status, 'processing');
    return 'sent';
  };
  await assert.rejects(f.sample(sender, { ...f.sampleEnvironment, GITHUB_EVENT_NAME: 'schedule' }), /separate owner-dispatched/);
  await assert.rejects(f.sample(sender, { ...f.sampleEnvironment, GITHUB_TRIGGERING_ACTOR: 'unexpected' }), /separate owner-dispatched/);
  assert.equal(await f.sample(sender), 'sent');
  f.sampleEnvironment.GITHUB_RUN_ATTEMPT = '2';
  assert.equal(await f.sample(sender), 'sent');
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, 'sample');
  assert.deepEqual(f.statusData().entries, []);
  assert.equal(f.statusData().job, null);
  assert.equal(f.runs.length, 0);
  assert.equal(f.refs.get('main'), mainSha);
  assert.equal(f.refs.has('cms-updates'), false);
});

test('a crash after possibly accepted sample delivery leaves its durable claim and cannot resend', async () => {
  const f = fixture();
  let sent = 0;
  const sender = async () => { sent++; return 'sent'; };
  f.failSampleOutcomeWrite();
  await assert.rejects(f.sample(sender), /interrupted sample receipt write/);
  assert.equal(f.statusData().samples[0].status, 'processing');
  assert.equal(await f.sample(sender), 'processing');
  assert.equal(sent, 1);
});
