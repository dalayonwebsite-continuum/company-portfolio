import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { candidateBranch, repository, repositoryApi, inspect, prepareCandidateCommit, finalizeCandidate, verifyExisting, qaAndNotify, notifyOwner } from './auto-typescript-7.mjs';
import { decodePublicationArchive, readPublicationArtifact } from './auto-typescript-7-artifact.mjs';

const main = '1'.repeat(40);
const baseTree = '2'.repeat(40);
const prepSha = '3'.repeat(40);
const headSha = '4'.repeat(40);
const newTree = '5'.repeat(40);
const revision = 'a'.repeat(64);
const version = '7.1.2';
const branch = candidateBranch(version, main, revision);
const official = { version, tarball: `https://registry.npmjs.org/typescript/-/typescript-${version}.tgz`, integrity: 'sha512-fixture' };
const observation = { state: 'review', prepareAllowed: true, target: version, revision };
const monitor = { id: 101, name: 'TypeScript 7 compatibility monitor', path: '.github/workflows/monitor-typescript-7.yml' };
const auto = { id: 102, name: 'Automatic TypeScript 7 migration candidate', path: '.github/workflows/auto-typescript-7.yml' };
const qa = { id: 103, name: 'System Updates QA', path: '.github/workflows/system-updates.yml' };
const owner = 'dalayonwebsite-continuum';
const makeRun = (workflow, event, branch, sha) => ({ name: workflow.name, workflow_id: workflow.id, head_branch: branch, head_sha: sha,
  head_repository: { full_name: repository }, event, id: workflow.id + 1000, run_number: 1, run_attempt: 1, status: 'completed', conclusion: 'success', created_at: new Date().toISOString() });
const source = makeRun(monitor, 'schedule', 'main', main);
const input = { mainSha: main, event: 'workflow_run', source, runId: 2000, runAttempt: 1 };
const files = Object.fromEntries(['package.json', 'package-lock.json', 'tsconfig.json'].map(path => [path, Buffer.from('{}')]));
const digest = value => createHash('sha256').update(value).digest('hex');
const artifact = { files, digest: 'b'.repeat(64), metadata: { version, baseSha: main, observationRevision: revision, official,
  files: Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, digest(bytes)])) } };
const receipt = { mainSha: main, version, branch, preparationSha: prepSha, runId: input.runId, runAttempt: input.runAttempt,
  artifactDigest: artifact.digest, observationRevision: revision, headSha };
const generate = { state: 'generate', version, branch, observationRevision: revision, official, head: null };
const existing = { ...generate, state: 'existing', head: headSha };
const ref = (branch, sha) => ({ ref: 'refs/heads/' + branch, object: { type: 'commit', sha } });
const commit = (sha, tree, parents, message = 'Fixture') => ({ sha, tree: { sha: tree }, parents: parents.map(sha => ({ sha })), message });
const readySteps = ['Verify checked-out revision', 'Install locked dependencies', 'Test the security policy', 'Test the staging policy',
  'Evaluate production and development advisories', 'Install Chromium for browser checks', 'Run isolated update compatibility tests'];

function fixture(options = {}) {
  const calls = [];
  let tip = options.existing ? headSha : null;
  let qaRuns = options.runs ?? [];
  let postedIssue = null;
  let blobNumber = 5;
  const api = { async request(path, request = {}) {
    calls.push({ path, ...request });
    if (path === '/git/ref/heads/main') return ref('main', options.drift ? '9'.repeat(40) : main);
    if (path === '/git/ref/heads/' + branch) return tip ? ref(branch, tip) : null;
    if (path === '/actions/workflows/monitor-typescript-7.yml') return monitor;
    if (path === `/actions/runs/${source.id}/attempts/${source.run_attempt}`) return options.badSource ? { ...source, conclusion: 'failure' } : options.managedSource ?? source;
    if (path === '/git/commits/' + main) return commit(main, baseTree, []);
    if (path === '/git/blobs') return { sha: (++blobNumber).toString().repeat(40) };
    if (path === '/git/trees') return { sha: newTree };
    if (path === '/git/commits' && request.body.parents[0] === main) return commit(prepSha, baseTree, [main]);
    if (path === '/git/commits' && request.body.parents[0] === prepSha) return commit(headSha, newTree, [prepSha]);
    if (path === '/git/refs') { tip = request.body.sha; return ref(branch, tip); }
    if (path === '/git/commits/' + headSha) {
      const { headSha: ignored, ...marker } = receipt;
      return commit(headSha, newTree, [prepSha], `DALAYON_TYPESCRIPT7_AUTOMATIC_CANDIDATE_V1: ${JSON.stringify(marker)}`);
    }
    if (path === '/git/commits/' + prepSha) return commit(prepSha, baseTree, [main], `DALAYON_TYPESCRIPT7_PREPARATION_V1: ${JSON.stringify({ mode: 'automatic', mainSha: main,
      version, tarball: official.tarball, integrity: official.integrity, observationRevision: revision, runId: input.runId, runAttempt: input.runAttempt })}`);
    if (path === '/actions/workflows/auto-typescript-7.yml') return auto;
    if (path === `/actions/runs/${input.runId}/attempts/${input.runAttempt}`) return { ...makeRun(auto, 'workflow_run', 'main', main), id: input.runId };
    if (path === `/actions/runs/${input.runId}/attempts/${input.runAttempt}/jobs?per_page=100`) return { jobs: [{ name: 'Publish guarded review branch', conclusion: 'failure',
      steps: ['Validate candidate artifact and publish guarded branch', 'Upload publication receipt'].map(name => ({ name, conclusion: options.badPublication ? 'failure' : 'success' })) }] };
    if (path === '/actions/workflows/system-updates.yml') return qa;
    if (path.startsWith('/actions/workflows/system-updates.yml/runs?')) return { total_count: qaRuns.length, workflow_runs: qaRuns };
    if (path === '/actions/workflows/system-updates.yml/dispatches') { qaRuns = options.afterDispatch ?? [makeRun(qa, 'workflow_dispatch', branch, headSha)]; return null; }
    if (path === `/actions/runs/${qa.id + 1000}/attempts/1/jobs?per_page=100`) return { jobs: [{ name: 'Compatibility and security', conclusion: 'success',
      steps: readySteps.map(name => ({ name, conclusion: options.badQaStep && name === readySteps[0] ? 'failure' : 'success' })) }] };
    if (path.startsWith('/issues?')) return [...(options.issues ?? []), ...(postedIssue ? [postedIssue] : [])];
    if (path === '') return { full_name: repository, owner: { login: owner, type: 'User' } };
    if (path === `/collaborators/${owner}/permission`) return { permission: 'admin' };
    if (path === '/issues' && request.method === 'POST') { postedIssue = { ...request.body, state: 'open', number: 7, user: { login: 'github-actions[bot]', type: 'Bot' },
      assignees: options.unassignedCreate ? [] : request.body.assignees.map(login => ({ login })) }; return postedIssue; }
    if (path === '/issues/7/assignees' && request.method === 'POST') {
      postedIssue = { ...(postedIssue ?? options.issues[0]), assignees: request.body.assignees.map(login => ({ login })) };
      return postedIssue;
    }
    throw new Error('Unexpected API path: ' + path);
  } };
  return { api, calls };
}

test('current waiting, stale main or untrusted monitor does not create a candidate or request official release', async () => {
  for (const options of [{}, { drift: true }, { badSource: true }]) {
    const { api, calls } = fixture(options);
    const result = await inspect(api, input, async () => ({ state: 'waiting', prepareAllowed: false }), async () => assert.fail());
    assert.equal(result.state, 'waiting');
    assert.ok(calls.every(call => !call.method));
  }
});

test('compatible evidence is revision scoped, preserving existing candidate branches', async () => {
  const read = async () => observation;
  const release = async () => official;
  assert.deepEqual(await inspect(fixture().api, input, read, release), generate);
  assert.deepEqual(await inspect(fixture({ existing: true }).api, input, read, release), existing);
  assert.notEqual(candidateBranch(version, main, 'c'.repeat(64)), branch);
  assert.throws(() => candidateBranch('7.1.2-beta.0', main, revision));
});

test('a managed monitor dispatch can provide exact candidate evidence with a dynamic run name', async () => {
  const title = 'Automation run 02fee4da-8d49-43bb-b624-264dea80d38f';
  const managedSource = { ...source, event: 'workflow_dispatch', name: title, display_title: title };
  assert.deepEqual(await inspect(fixture({ managedSource }).api, { ...input, source: managedSource }, async () => observation, async () => official), generate);
});

test('candidate branch is only created after exact validated objects and receipt exist; current-main drift blocks ref creation', async () => {
  const { api, calls } = fixture();
  assert.deepEqual(await prepareCandidateCommit(api, input, generate, artifact), receipt);
  assert.ok(!calls.some(call => call.path === '/git/refs'));
  await finalizeCandidate(api, input, generate, receipt);
  assert.deepEqual(calls.find(call => call.path === '/git/refs').body, { ref: `refs/heads/${branch}`, sha: headSha });
  await assert.rejects(finalizeCandidate(fixture({ drift: true }).api, input, generate, receipt), /changed/);
  await assert.rejects(finalizeCandidate(fixture({ existing: true }).api, input, generate, receipt), /changed/);
  await assert.rejects(prepareCandidateCommit(fixture().api, input, generate, { ...artifact, files: { ...files, 'package.json': Buffer.from('corrupted') } }), /digest mismatch/);
});

test('resume accepts only an immutable two-commit chain and exact successful publication steps and artifact', async () => {
  assert.deepEqual(await verifyExisting(fixture({ existing: true }).api, input, existing, async () => receipt), receipt);
  await assert.rejects(verifyExisting(fixture({ existing: true, badPublication: true }).api, input, existing, async () => receipt), /steps did not succeed/);
  await assert.rejects(verifyExisting(fixture({ existing: true }).api, input, existing, async () => ({ ...receipt, headSha: '9'.repeat(40) })), /does not match/);
});

test('exact QA is dispatched only once and successful current candidate is notified only once', async () => {
  const { api, calls } = fixture({ existing: true });
  assert.equal(await qaAndNotify(api, input, receipt, async () => existing, async () => {}), 'notified');
  assert.equal(await qaAndNotify(api, input, receipt, async () => existing, async () => {}), 'already-notified');
  const dispatches = calls.filter(call => call.path.endsWith('/dispatches'));
  assert.equal(dispatches.length, 1);
  assert.deepEqual(dispatches[0].body, { ref: branch, inputs: { expected_head_sha: headSha } });
  const issues = calls.filter(call => call.path === '/issues' && call.method === 'POST');
  assert.equal(issues.length, 1);
  assert.deepEqual(issues[0].body.assignees, [owner]);
  assert.match(issues[0].body.body, /stage-system-update\.yml/);
  assert.equal(calls.some(call => call.path === '/git/refs'), false);
});

test('failed, mismatched or incomplete QA and evidence drift cannot notify', async () => {
  const success = makeRun(qa, 'workflow_dispatch', branch, headSha);
  for (const [opts, expected] of [[{ existing: true, runs: [{ ...success, conclusion: 'failure' }] }, 'failed'],
    [{ existing: true, runs: [{ ...success, status: 'in_progress' }] }, 'testing']]) {
    const { api, calls } = fixture(opts);
    assert.equal(await qaAndNotify(api, input, receipt, async () => existing, async () => {}), expected);
    assert.ok(!calls.some(call => call.path === '/issues'));
  }
  for (const opts of [{ existing: true, runs: [{ ...success, head_sha: '9'.repeat(40) }] }, { existing: true, runs: [success], badQaStep: true }]) {
    const { api, calls } = fixture(opts);
    await assert.rejects(qaAndNotify(api, input, receipt, async () => existing, async () => {}));
    assert.ok(!calls.some(call => call.path === '/issues'));
  }
  const { api, calls } = fixture({ existing: true, runs: [success] });
  assert.equal(await qaAndNotify(api, input, receipt, async () => generate, async () => {}), 'stale');
  assert.ok(!calls.some(call => call.path === '/issues'));
});

test('a public unauthenticated issue author cannot suppress trusted owner notification', async () => {
  const spoof = { body: `<!-- DALAYON_TYPESCRIPT7_READY_V1:${headSha} -->`, user: { login: 'random', type: 'User' } };
  const { api } = fixture({ issues: [spoof] });
  assert.equal(await notifyOwner(api, receipt, makeRun(qa, 'workflow_dispatch', branch, headSha), async () => true), 'notified');
});

test('partial issue creation repairs the same unassigned trusted issue, without duplicates or unrelated owner changes', async () => {
  const qaRun = makeRun(qa, 'workflow_dispatch', branch, headSha);
  const { api, calls } = fixture({ unassignedCreate: true });
  assert.equal(await notifyOwner(api, receipt, qaRun, async () => true), 'notified');
  assert.equal(await notifyOwner(api, receipt, qaRun, async () => true), 'already-notified');
  assert.equal(calls.filter(call => call.path === '/issues').length, 1);
  assert.equal(calls.filter(call => call.path === '/issues/7/assignees').length, 1);
  const trusted = { number: 7, user: { login: 'github-actions[bot]', type: 'Bot' }, body: `<!-- DALAYON_TYPESCRIPT7_READY_V1:${headSha} -->`, state: 'open', assignees: [] };
  const stale = fixture({ issues: [trusted] });
  assert.equal(await notifyOwner(stale.api, receipt, qaRun, async () => false), 'stale');
  assert.ok(!stale.calls.some(call => call.method === 'POST'));
  const assignedElsewhere = fixture({ issues: [{ ...trusted, assignees: [{ login: 'another-user' }] }] });
  assert.equal(await notifyOwner(assignedElsewhere.api, receipt, qaRun, async () => true), 'notification-needs-owner');
  assert.ok(!assignedElsewhere.calls.some(call => call.method === 'POST'));
});
test('repository-root API path is permitted and token is not forwarded on artifact redirects', async () => {
  const calls = [];
  const client = repositoryApi('fixture-token', async (url, options) => {
    calls.push({ url, options });
    return options.redirect === 'manual' ? new Response(null, { status: 302, headers: { Location: 'https://example.com/archive' } }) : Response.json({});
  });
  await client.request('');
  assert.equal(calls[0].url, 'https://api.github.com/repos/' + repository);
  await client.request('/actions/artifacts/1/zip', { redirectLocation: true });
  assert.equal(calls[1].options.redirect, 'manual');
});

function zipReceipt(name = 'publication.json') {
  const payload = Buffer.from(JSON.stringify(receipt));
  const file = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50); local.writeUInt32LE(crc32(payload), 14); local.writeUInt32LE(payload.length, 18);
  local.writeUInt32LE(payload.length, 22); local.writeUInt16LE(file.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50); central.writeUInt32LE(crc32(payload), 16); central.writeUInt32LE(payload.length, 20);
  central.writeUInt32LE(payload.length, 24); central.writeUInt16LE(file.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + file.length, 12); end.writeUInt32LE(local.length + file.length + payload.length, 16);
  return Buffer.concat([local, file, payload, central, file, end]);
}

test('bounded publication receipt ZIP verifies exact name, digest, run, branch and credential-free signed download', async () => {
  const bytes = zipReceipt();
  assert.deepEqual(decodePublicationArchive(bytes), receipt);
  assert.throws(() => decodePublicationArchive(zipReceipt('../publication.json')));
  const storage = 'https://productionresultssa1.blob.core.windows.net/actions-results/test/artifact.zip?sig=fixture';
  const artifactInfo = { name: `typescript7-publication-${input.runId}-${input.runAttempt}`, expired: false, id: 11, size_in_bytes: bytes.length,
    digest: `sha256:${digest(bytes)}`, workflow_run: { id: input.runId, head_sha: main, head_branch: 'main' },
    archive_download_url: `https://api.github.com/repos/${repository}/actions/artifacts/11/zip` };
  const api = { request: async (path, options) => path.endsWith('/zip') ? (assert.equal(options.redirectLocation, true), storage) : { total_count: 1, artifacts: [artifactInfo] } };
  assert.deepEqual(await readPublicationArtifact(api, input.runId, input.runAttempt, main, async (url, options) => {
    assert.equal(url, storage); assert.equal(options.credentials, 'omit'); assert.equal(options.headers, undefined); return new Response(bytes);
  }), receipt);
  artifactInfo.digest = 'sha256:' + '0'.repeat(64);
  await assert.rejects(readPublicationArtifact(api, input.runId, input.runAttempt, main, async () => new Response(bytes)), /digest/);
  artifactInfo.expired = true;
  await assert.rejects(readPublicationArtifact(api, input.runId, input.runAttempt, main, async () => assert.fail()));
});
