import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { crc32, deflateRawSync } from 'node:zlib';
import { createOwnerCloudApprovalApi, loadCloudApprovals, ownerCloudApprovalWorkflow, ownerCloudRepository,
  parseOwnerCloudTargets, readOwnerCloudArtifactZip, registerOwnerCloudApproval, verifyApprovalTargets } from './cloud-update-approvals.mjs';

const now = Date.parse('2027-01-02T00:00:00Z');
const day = 24 * 60 * 60 * 1000;
const sha = 'a'.repeat(40);
const actor = 'dalayonwebsite-continuum';
const owner = { login: actor, type: 'User', id: 17 };
const repository = { full_name: ownerCloudRepository, owner };
const workflow = { id: 91, name: 'Owner Cloud Update Approval', path: '.github/workflows/' + ownerCloudApprovalWorkflow };
const target = { name: 'astro', from: '7.5.3', to: '7.5.5' };
const mdl = { name: '@tinacms/mdx', from: '2.4.2', to: '2.4.3' };
const integrity = 'sha512-' + 'A'.repeat(86) + '==';
const targetRecord = item => ({ ...item, kind: 'direct', eligibleAt: now + day });
const exactRun = (id, operation, offset = 0, overrides = {}) => ({ id, run_attempt: 1, path: workflow.path, workflow_id: workflow.id,
  created_at: new Date(now - day + offset).toISOString(), event: 'workflow_dispatch', head_branch: 'main', head_sha: sha, head_repository: repository,
  repository, status: 'completed', conclusion: 'success', actor: owner, triggering_actor: owner, name: workflow.name, display_title: `Owner cloud update ${operation}`, ...overrides });
const record = (run, operation, targets) => ({ version: 1, operation, actor, mainSha: sha, runId: run.id, runAttempt: run.run_attempt,
  approvedAt: Date.parse(run.created_at), expiresAt: Date.parse(run.created_at) + 30 * day, targets });

function fixture(runs, receipts) {
  return {
    async request(path) {
      if (path === '') return repository;
      if (path === '/actions/workflows/' + ownerCloudApprovalWorkflow) return workflow;
      if (path.startsWith('/actions/workflows/' + ownerCloudApprovalWorkflow + '/runs?')) return { total_count: runs.length, workflow_runs: [...runs].reverse() };
      const attempt = /^\/actions\/runs\/(\d+)\/attempts\/(\d+)$/.exec(path);
      if (attempt) return runs.find(run => run.id === Number(attempt[1]) && run.run_attempt === Number(attempt[2]));
      const artifacts = /^\/actions\/runs\/(\d+)\/artifacts\?per_page=100$/.exec(path);
      if (artifacts) {
        const id = Number(artifacts[1]);
        const run = runs.find(candidate => candidate.id === id);
        const items = receipts.get(id) ? [{ id, name: `dalayon-owner-cloud-approval-v1-${run.run_attempt}`, workflow_run: { id, head_sha: run.head_sha } }] : [];
        return { total_count: items.length, artifacts: items };
      }
      if (path === '/git/ref/heads/main') return { object: { sha } };
      throw new Error('Unexpected fixture request ' + path);
    },
    async downloadArtifact(artifact) { return receipts.get(artifact.id); },
  };
}

test('approval selects exact distinct compatible versions with a bounded group', () => {
  assert.deepEqual(parseOwnerCloudTargets(JSON.stringify([target, mdl])), [mdl, target]);
  for (const invalid of [[target, target], [{ ...target, to: '8.0.0' }], [{ ...target, to: '*' }],
    [{ ...target, to: '7.5.5-beta.1' }], [{ ...target, main: sha }], [{ ...target, name: '../astro' }], [],
    [{ name: '@tinacms/graphql', from: '4.1.2', to: '4.2.0' }]]) assert.throws(() => parseOwnerCloudTargets(JSON.stringify(invalid)));
  assert.equal(parseOwnerCloudTargets('[{"name":"@tinacms/graphql","from":"4.1.2","to":"4.2.0"}]', false).length, 1);
});

test('registration verifies package identity, exact official stable version and waiting period without testing early', async () => {
  const run = exactRun(11, 'approve');
  const manifest = { dependencies: { astro: '^7.5.3' } };
  const lock = { lockfileVersion: 3, packages: { '': {}, 'node_modules/astro': { version: '7.5.3' } } };
  const published = Date.parse(run.created_at) - 2 * day;
  const release = { name: 'astro', version: '7.5.5', dist: { integrity, tarball: 'https://registry.npmjs.org/astro/-/astro-7.5.5.tgz' } };
  const packument = { name: target.name, 'dist-tags': { latest: target.to }, time: { [target.to]: new Date(published).toISOString() }, versions: { [target.to]: release } };
  const env = { OWNER_CLOUD_OPERATION: 'approve', OWNER_CLOUD_TARGETS: JSON.stringify([target]), EXPECTED_MAIN_SHA: sha, GITHUB_SHA: sha,
    GITHUB_REF: 'refs/heads/main', GITHUB_REPOSITORY: ownerCloudRepository, GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_RUN_ID: '11',
    GITHUB_RUN_ATTEMPT: '1', GITHUB_ACTOR: actor, GITHUB_TRIGGERING_ACTOR: actor };
  const options = { api: fixture([run], new Map()), now, manifest, lock, registry: async () => packument };
  const result = await registerOwnerCloudApproval(env, options);
  assert.equal(result.targets[0].eligibleAt, published + 3 * day);
  assert.equal(result.approvedAt, Date.parse(run.created_at));
  await assert.rejects(registerOwnerCloudApproval({ ...env, EXPECTED_MAIN_SHA: 'b'.repeat(40) }, options), /current DALAYON main/);
  await assert.rejects(registerOwnerCloudApproval({ ...env, GITHUB_ACTOR: 'outsider' }, options), /approval workflow changed/);
  await assert.rejects(verifyApprovalTargets([target], manifest, lock, { now, registry: async () => ({ ...packument, 'dist-tags': { latest: '7.5.6' } }) }), /stable release/);
  await assert.rejects(verifyApprovalTargets([target], manifest, { ...lock, packages: { ...lock.packages, 'node_modules/other/node_modules/astro': { version: '6.0.0' } } }, { now, registry: async () => packument }), /individual review/);
});

test('only exact successful administrator receipts grant time limited scope and cancellation revokes entire group', async () => {
  const approved = exactRun(11, 'approve');
  const cancelled = exactRun(12, 'cancel', 1000);
  const receipt = record(approved, 'approve', [targetRecord(mdl), targetRecord(target)]);
  const fresh = await loadCloudApprovals(fixture([approved], new Map([[11, receipt]])), { now });
  assert.equal(fresh.active[0].id, '11-1');
  assert.deepEqual(fresh.active[0].targets.map(entry => entry.name), [mdl.name, target.name]);
  const after = await loadCloudApprovals(fixture([approved, cancelled], new Map([[11, receipt], [12, record(cancelled, 'cancel', [target])]])), { now });
  assert.deepEqual(after.active, []);
  assert.equal(after.history[0].status, 'cancelled');
  assert.equal(after.history[0].cancelRunId, 12);
  assert.deepEqual((await loadCloudApprovals(fixture([approved], new Map()), { now: now + 31 * day })).active, []);
});

test('missing, tampered, untrusted, pending or unverified owner evidence cannot authorize', async () => {
  const approved = exactRun(11, 'approve');
  const pending = exactRun(12, 'cancel', 1000, { status: 'queued', conclusion: null });
  const failed = { ...pending, status: 'completed', conclusion: 'failure' };
  const receipt = record(approved, 'approve', [targetRecord(target)]);
  await assert.rejects(loadCloudApprovals(fixture([approved], new Map()), { now }), /no immutable receipt/);
  await assert.rejects(loadCloudApprovals(fixture([approved], new Map([[11, { ...receipt, mainSha: 'b'.repeat(40) }]])), { now }), /does not match/);
  await assert.rejects(loadCloudApprovals(fixture([{ ...approved, head_branch: 'feature' }], new Map([[11, receipt]])), { now }), /workflow identity/);
  await assert.rejects(loadCloudApprovals(fixture([approved, pending], new Map([[11, receipt]])), { now }), /still being recorded/);
  const held = await loadCloudApprovals(fixture([approved, failed], new Map([[11, receipt]])), { now });
  assert.deepEqual(held.active, []);
  assert.equal(held.history[0].status, 'blocked');
});

test('a newly queued revocation during verification blocks all cloud mutations', async () => {
  const approved = exactRun(11, 'approve');
  const pending = exactRun(12, 'cancel', 1000, { status: 'queued', conclusion: null });
  const runs = [approved];
  const api = fixture(runs, new Map([[11, record(approved, 'approve', [targetRecord(target)])]]));
  const download = api.downloadArtifact;
  api.downloadArtifact = async artifact => { runs.push(pending); return download(artifact); };
  await assert.rejects(loadCloudApprovals(api, { now }), /history changed during verification/);
});

test('successful non-owner workflow metadata cannot grant or cancel owner permission', async () => {
  const approved = exactRun(11, 'approve');
  const member = { login: 'another-admin', type: 'User' };
  const unauthorized = exactRun(12, 'cancel', 1000, { actor: member, triggering_actor: member });
  const result = await loadCloudApprovals(fixture([approved, unauthorized], new Map([[11, record(approved, 'approve', [targetRecord(target)])],
    [12, { ...record(unauthorized, 'cancel', [target]), actor: member.login }]])), { now });
  assert.deepEqual(result.active.map(grant => grant.id), ['11-1']);
  const only = await loadCloudApprovals(fixture([unauthorized], new Map()), { now });
  assert.deepEqual(only.active, []);
});

function zipFixture(payload, filename = 'owner-cloud-approval-v1.json') {
  const contents = Buffer.from(JSON.stringify(payload));
  const name = Buffer.from(filename);
  const compressed = deflateRawSync(contents);
  const checksum = crc32(contents);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(checksum, 14);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(contents.length, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(checksum, 16);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(contents.length, 24);
  central.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12);
  end.writeUInt32LE(local.length + name.length + compressed.length, 16);
  return Buffer.concat([local, name, compressed, central, name, end]);
}

test('immutable zip uses bounded expected member and never forwards permission token to signed storage', async () => {
  const payload = { exact: true };
  const zip = zipFixture(payload);
  assert.deepEqual(readOwnerCloudArtifactZip(zip), payload);
  assert.throws(() => readOwnerCloudArtifactZip(zipFixture(payload, '../owner-cloud-approval-v1.json')), /invalid/);
  const metadata = { id: 7, expired: false, size_in_bytes: zip.length, digest: 'sha256:' + createHash('sha256').update(zip).digest('hex') };
  const requests = [];
  const api = createOwnerCloudApprovalApi('test-token', async (url, init) => {
    requests.push({ url, init });
    if (requests.length % 2) return new Response(null, { status: 302, headers: { location: 'https://productionresultssa1.blob.core.windows.net/actions-results/a?sig=fake' } });
    return new Response(zip);
  });
  assert.deepEqual(await api.downloadArtifact(metadata), payload);
  assert.equal(requests[0].init.headers.Authorization, 'Bearer test-token');
  assert.equal(requests[1].init.headers, undefined);
  assert.equal(requests[1].init.credentials, 'omit');
  await assert.rejects(api.downloadArtifact({ ...metadata, digest: 'sha256:' + '1'.repeat(64) }), /hash does not match/);
  const invalidRedirect = createOwnerCloudApprovalApi('test-token', async () => new Response(null, { status: 302, headers: { location: 'https://example.com/archive?sig=fake' } }));
  await assert.rejects(invalidRedirect.downloadArtifact(metadata), /archive location/);
});
