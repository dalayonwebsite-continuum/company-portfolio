import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { build } from 'esbuild';

async function bundle(entry, options = {}) {
  const result = await build({
    entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'esm', ...options,
  });
  return import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64'));
}

const {
  applyPrivacyUpdate,
  createPrivacyCase,
  isSyntheticReference,
  mutatePrivacyCase,
  privacyMutationSchema,
  privacySystems,
} = await bundle('src/lib/privacy-records.ts');

const at = '2026-12-25T08:00:00.000Z';
const actor = 'qa-owner';

function parse(input) {
  return privacyMutationSchema.parse(input);
}

function newCase(fields = {}) {
  return parse({
    action: 'create', id: randomUUID(), kind: 'erasure', reference: 'QA-test-001',
    receivedOn: '2026-12-24', reviewOn: '', ...fields,
  });
}

function update(record, fields = {}) {
  const { id, version, reviewOn, identity, holdReason, decision, decisionNote, tasks, status } = record;
  return parse({ action: 'update', id, version, reviewOn, identity, holdReason, decision, decisionNote, tasks, status, ...fields });
}

function resolvedTasks(status = 'completed') {
  return privacySystems.map(({ id }) => ({ system: id, status, evidence: 'QA-evidence-' + id }));
}

function store() {
  const entries = new Map();
  return {
    async read(id) {
      const record = entries.get(id);
      return record && { record: structuredClone(record), etag: String(record.version) };
    },
    async create(record) {
      if (entries.has(record.id)) return false;
      entries.set(record.id, structuredClone(record));
      return true;
    },
    async update(record, etag) {
      if (String(entries.get(record.id)?.version) !== etag) return false;
      entries.set(record.id, structuredClone(record));
      return true;
    },
  };
}

test('intake supports all rights and schedules optional valid operator review date', () => {
  for (const kind of ['access', 'correction', 'objection', 'withdrawal', 'erasure', 'portability', 'information', 'retention-review', 'other']) {
    const record = createPrivacyCase(newCase({ kind }), actor, at);
    assert.equal(record.kind, kind);
    assert.equal(record.identity, kind === 'retention-review' ? 'not-required' : 'pending');
    assert.equal(record.reviewOn, undefined);
    assert.equal(record.status, 'open');
    assert.equal(record.tasks.length, 6);
    assert.equal(record.version, 1);
  }
  assert.throws(() => createPrivacyCase(newCase({ reviewOn: '2026-12-23' }), actor, at), /review date/);
  assert.equal(privacyMutationSchema.safeParse({ ...newCase(), receivedOn: '2026-02-30' }).success, false);
  assert.equal(privacyMutationSchema.safeParse({ ...newCase(), reference: 'x'.repeat(181) }).success, false);
  assert.equal(privacyMutationSchema.safeParse({ ...newCase(), sensitiveData: 'not accepted' }).success, false);
  assert.equal(isSyntheticReference('QA-example-01'), true);
  assert.equal(isSyntheticReference('actual.person@example.com'), false);
});

test('identity, reviewed decision, legal hold and system evidence gate completion', () => {
  const record = createPrivacyCase(newCase(), actor, at);
  assert.throws(() => applyPrivacyUpdate(record, update(record, { identity: 'not-required' }), actor, at), /Identity verification/);
  assert.throws(() => applyPrivacyUpdate(record, update(record, { decision: 'approved', decisionNote: 'Reviewed' }), actor, at), /Verify identity/);
  assert.throws(() => applyPrivacyUpdate(record, update(record, { identity: 'verified', decision: 'approved' }), actor, at), /decision rationale/);
  const reviewed = applyPrivacyUpdate(record, update(record, { identity: 'verified', decision: 'approved', decisionNote: 'QA-approved' }), actor, at);
  assert.equal(reviewed.version, 2);
  assert.throws(() => applyPrivacyUpdate(reviewed, update(reviewed, { status: 'completed' }), actor, at), /Resolve every system/);
  const tasks = resolvedTasks();
  tasks[0].evidence = '';
  assert.throws(() => applyPrivacyUpdate(reviewed, update(reviewed, { tasks }), actor, at), /evidence or exception/);
  const held = applyPrivacyUpdate(reviewed, update(reviewed, { holdReason: 'QA-hold' }), actor, at);
  assert.throws(() => applyPrivacyUpdate(held, update(held, { tasks: resolvedTasks() }), actor, at), /clear any legal hold/);
  assert.throws(() => applyPrivacyUpdate(held, update(held, { tasks: resolvedTasks('exception'), status: 'completed' }), actor, at), /Clear the legal hold/);
  const completed = applyPrivacyUpdate(held, update(held, {
    holdReason: '', tasks: resolvedTasks(), status: 'completed',
  }), actor, at);
  assert.equal(completed.status, 'completed');
  assert.equal(completed.events.at(-1).action, 'completed');
  assert.equal(completed.events.at(-1).changes.includes('task:klaviyo'), true);
  assert.throws(() => applyPrivacyUpdate(completed, update(completed, { status: 'open' }), actor, at), /Completed records cannot/);
});

test('retention review can retain only after a documented review and justified task resolutions', () => {
  const record = createPrivacyCase(newCase({ kind: 'retention-review' }), actor, at);
  const tasks = resolvedTasks('not-applicable');
  tasks[0] = { ...tasks[0], status: 'exception', evidence: 'QA-legal-basis-reviewed' };
  const finished = applyPrivacyUpdate(record, update(record, {
    decision: 'retain', decisionNote: 'QA-retention-decision', tasks, status: 'completed',
  }), actor, at);
  assert.equal(finished.status, 'completed');
  assert.equal(finished.identity, 'not-required');
  assert.equal(finished.tasks[0].status, 'exception');
  const duplicate = [...tasks.slice(0, -1), tasks[0]];
  assert.equal(privacyMutationSchema.safeParse({ ...update(record), tasks: duplicate }).success, false);
});

test('duplicate intake and update retries are idempotent and concurrent distinct changes conflict', async () => {
  const database = store();
  const input = newCase();
  const [first, second] = await Promise.all([
    mutatePrivacyCase(database, input, actor, at),
    mutatePrivacyCase(database, input, actor, at),
  ]);
  assert.deepEqual(first, second);
  await assert.rejects(mutatePrivacyCase(database, { ...input, reference: 'QA-different' }, actor, at), /already exists/);
  const identity = update(first, { identity: 'verified' });
  const [one, two] = await Promise.all([
    mutatePrivacyCase(database, identity, actor, at),
    mutatePrivacyCase(database, identity, actor, at),
  ]);
  assert.deepEqual(one, two);
  assert.equal(one.version, 2);
  const results = await Promise.allSettled([
    mutatePrivacyCase(database, update(one, { reviewOn: '2026-12-26' }), actor, at),
    mutatePrivacyCase(database, update(one, { reviewOn: '2026-12-27' }), actor, at),
  ]);
  assert.equal(results.filter(({ status }) => status === 'fulfilled').length, 1);
  assert.equal(results.find(({ status }) => status === 'rejected').reason.status, 409);
  assert.equal((await database.read(first.id)).record.version, 3);
});

// Exercise the real endpoint handler with deterministic authentication and storage.
// Neither stub contacts DALAYON or any external system.
function mockEndpointModules() {
  return {
    name: 'mock-private-services',
    setup(build) {
      build.onResolve({ filter: /^\.\/(cloud-preview-auth|privacy-record-store)$/ }, ({ path }) => ({
        path, namespace: 'private-service-test',
      }));
      build.onLoad({ filter: /.*/, namespace: 'private-service-test' }, ({ path }) => {
        if (path.endsWith('cloud-preview-auth')) {
          return { contents: `
            export const previewCookie = '__Host-dalayon-editor';
            export async function getPreviewUser(token) {
              return token === 'Bearer owner' ? { id: 'test-owner', role: 'admin' }
                : token === 'Bearer member' ? { id: 'test-member', role: 'user' } : undefined;
            }
            export const isEditorProjectAdmin = user => user?.role === 'admin';
          ` };
        }
        return { contents: `
          function memory() {
            const entries = new Map();
            return {
              async read(id) {
                const record = entries.get(id);
                return record && { record: structuredClone(record), etag: String(record.version) };
              },
              async create(record) {
                if (entries.has(record.id)) return false;
                entries.set(record.id, record);
                return true;
              },
              async update(record, etag) {
                if (String(entries.get(record.id)?.version) !== etag) return false;
                entries.set(record.id, record);
                return true;
              },
              async list() { return { records: [...entries.values()] }; },
            };
          }
          const live = memory();
          const qa = memory();
          const fixture = memory();
          export const fixturePrivacyStore = () => fixture;
          export const hostedPrivacyStore = isQA => isQA ? qa : live;
        ` };
      });
    },
  };
}

async function endpoint({ dev = false, staging = false } = {}) {
  return bundle('src/editor/privacy-records.ts', {
    define: {
      'import.meta.env.DEV': String(dev),
      'import.meta.env.PUBLIC_DALAYON_UPDATE_PREVIEW': JSON.stringify(staging ? '1' : '0'),
    },
    plugins: [mockEndpointModules()],
  });
}

function context({ auth, qa = false, input, origin = 'https://private-editor.example.invalid' } = {}) {
  const url = new URL('https://private-editor.example.invalid/_cms/privacy-retention/records' + (qa ? '?qa=1' : ''));
  const request = new Request(url, input === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify(input),
  });
  return { request, url, cookies: { get: () => auth ? { value: auth } : undefined } };
}

test('hosted API authenticates owner, rejects cross-origin writes and isolates synthetic QA', async () => {
  const { GET, POST } = await endpoint();
  assert.equal((await GET(context())).status, 401);
  assert.equal((await GET(context({ auth: 'member' }))).status, 403);
  assert.equal((await POST(context({ auth: 'member', input: newCase() }))).status, 403);
  assert.equal((await POST(context({ auth: 'owner', input: newCase(), origin: 'https://cross.example.invalid' }))).status, 403);
  assert.equal((await POST(context({ auth: 'owner', qa: true, input: newCase({ reference: 'real-reference' }) }))).status, 400);
  assert.equal((await POST(context({ auth: 'owner', input: newCase() }))).status, 400);
  const input = newCase();
  const response = await POST(context({ auth: 'owner', qa: true, input }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control').includes('no-store'), true);
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.equal((await response.json()).mode, 'qa');
  assert.equal((await (await GET(context({ auth: 'owner' }))).json()).records.length, 0);
  const qa = await (await GET(context({ auth: 'owner', qa: true }))).json();
  assert.equal(qa.records.length, 1);
  assert.equal(qa.records[0].id, input.id);
  assert.equal((await POST(context({ auth: 'owner', qa: true, input: update(qa.records[0], {
    decisionNote: 'personal@example.com',
  }) }))).status, 400);
});

test('staging register is isolated and local fixture accepts synthetic only', async () => {
  const staging = await endpoint({ staging: true });
  const reader = await staging.GET(context({ auth: 'owner', qa: true }));
  assert.equal((await reader.json()).mode, 'isolated');
  assert.equal((await staging.POST(context({ auth: 'owner', qa: true, input: newCase() }))).status, 403);
  const local = await endpoint({ dev: true });
  const fixture = await local.POST(context({ input: newCase() }));
  assert.equal(fixture.status, 200);
  assert.equal((await fixture.json()).mode, 'fixture');
  assert.equal((await local.POST(context({ input: newCase({ reference: 'real-reference' }) }))).status, 400);
});

test('local fixture survives module reload within the same process without accepting actual references', async () => {
  const forbidHosted = {
    name: 'no-hosted-storage',
    setup(build) {
      build.onResolve({ filter: /^@netlify\/blobs$/ }, () => ({
        path: 'blobs', namespace: 'forbidden-storage',
      }));
      build.onLoad({ filter: /.*/, namespace: 'forbidden-storage' }, () => ({
        contents: 'export function getStore() { throw new Error("Hosted storage access forbidden in fixture tests."); }',
      }));
    },
  };
  const loadStore = (revision, dev) => bundle('src/editor/privacy-record-store.ts', {
    define: { 'import.meta.env.DEV': String(dev) },
    banner: { js: '// module revision ' + revision },
    plugins: [forbidHosted],
  });
  const first = await loadStore('first', true);
  const record = createPrivacyCase(newCase(), actor, at);
  const initial = first.fixturePrivacyStore();
  await initial.create(record);
  await assert.rejects(initial.create({ ...record, id: randomUUID(), reference: 'actual-ref' }), /synthetic/);
  const reloaded = (await loadStore('reloaded', true)).fixturePrivacyStore();
  assert.deepEqual((await reloaded.read(record.id)).record, record);
  assert.equal((await reloaded.list()).records.filter(({ id }) => id === record.id).length, 1);
  const hosted = await loadStore('hosted', false);
  assert.throws(() => hosted.fixturePrivacyStore(), /unavailable in hosted builds/);
});
