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

function newAutoCase(fields = {}) {
  return parse({ action: 'create', id: randomUUID(), kind: 'erasure', receivedOn: '2026-12-24', reviewOn: '', ...fields });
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
  const reservations = new Map();
  return {
    async read(id) {
      const record = entries.get(id);
      return record && { record: structuredClone(record), etag: String(record.version) };
    },
    async reserveReference(id) {
      if (!reservations.has(id)) reservations.set(id, reservations.size + 1);
      return 'QA-PRIV-' + String(reservations.get(id)).padStart(3, '0');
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
  const input = newAutoCase();
  const [first, second] = await Promise.all([
    mutatePrivacyCase(database, input, actor, at),
    mutatePrivacyCase(database, input, actor, at),
  ]);
  assert.deepEqual(first, second);
  assert.equal(first.reference, 'QA-PRIV-001');
  await assert.rejects(mutatePrivacyCase(database, { ...input, reference: 'QA-different' }, actor, at), /already exists/);
  const identity = update(first, { identity: 'verified' });
  const [one, two] = await Promise.all([
    mutatePrivacyCase(database, identity, actor, at),
    mutatePrivacyCase(database, identity, actor, at),
  ]);
  assert.deepEqual(one, two);
  assert.equal(one.version, 2);
  assert.deepEqual(await mutatePrivacyCase(database, input, actor, at), one);
  const results = await Promise.allSettled([
    mutatePrivacyCase(database, update(one, { reviewOn: '2026-12-26' }), actor, at),
    mutatePrivacyCase(database, update(one, { reviewOn: '2026-12-27' }), actor, at),
  ]);
  assert.equal(results.filter(({ status }) => status === 'fulfilled').length, 1);
  assert.equal(results.find(({ status }) => status === 'rejected').reason.status, 409);
  assert.equal((await database.read(first.id)).record.version, 3);
});

test('legacy references remain readable and retryable, while new requests reserve their own references', async () => {
  const database = store();
  const legacy = newCase({ reference: 'QA-legacy-provider-request' });
  const original = createPrivacyCase(legacy, actor, at);
  await database.create(original);
  assert.deepEqual(await mutatePrivacyCase(database, legacy, actor, at), original);
  await assert.rejects(mutatePrivacyCase(database, newCase({ reference: 'QA-PRIV-999' }), actor, at), /assigned automatically/);
  assert.equal(privacyMutationSchema.safeParse({ ...newAutoCase(), kind: 'retention-review' }).success, false);
  const retention = await mutatePrivacyCase(database, newCase({ kind: 'retention-review', reference: 'QA-provider-003' }), actor, at);
  assert.equal(retention.reference, 'QA-provider-003');
  await assert.rejects(mutatePrivacyCase(database, newCase({ kind: 'retention-review', reference: 'QA-PRIV-001' }), actor, at), /provider record reference/);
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
          function memory(qa) {
            const entries = new Map();
            const reservations = new Map();
            return {
              async read(id) {
                const record = entries.get(id);
                return record && { record: structuredClone(record), etag: String(record.version) };
              },
              async reserveReference(id) {
                if (!reservations.has(id)) reservations.set(id, reservations.size + 1);
                return (qa ? 'QA-PRIV-' : 'PRIV-') + String(reservations.get(id)).padStart(3, '0');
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
          const live = memory(false);
          const qa = memory(true);
          const fixture = memory(true);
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
  assert.equal((await POST(context({ auth: 'owner', qa: true, input: newCase() }))).status, 400);
  const input = newAutoCase();
  const response = await POST(context({ auth: 'owner', qa: true, input }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control').includes('no-store'), true);
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  const created = await response.json();
  assert.equal(created.mode, 'qa');
  assert.equal(created.record.reference, 'QA-PRIV-001');
  assert.equal((await (await GET(context({ auth: 'owner' }))).json()).records.length, 0);
  const qa = await (await GET(context({ auth: 'owner', qa: true }))).json();
  assert.equal(qa.records.length, 1);
  assert.equal(qa.records[0].id, input.id);
  assert.equal((await POST(context({ auth: 'owner', qa: true, input: update(qa.records[0], {
    decisionNote: 'personal@example.com',
  }) }))).status, 400);
  const live = await (await POST(context({ auth: 'owner', input: newAutoCase() }))).json();
  assert.equal(live.record.reference, 'PRIV-001');
  assert.equal((await (await GET(context({ auth: 'owner', qa: true }))).json()).records.length, 1);
});

test('staging register is isolated and local fixture accepts synthetic only', async () => {
  const staging = await endpoint({ staging: true });
  const reader = await staging.GET(context({ auth: 'owner', qa: true }));
  assert.equal((await reader.json()).mode, 'isolated');
  assert.equal((await staging.POST(context({ auth: 'owner', qa: true, input: newCase() }))).status, 403);
  const local = await endpoint({ dev: true });
  const fixture = await local.POST(context({ input: newAutoCase() }));
  assert.equal(fixture.status, 200);
  assert.equal((await fixture.json()).mode, 'fixture');
  assert.equal((await local.POST(context({ input: newCase({ reference: 'real-reference' }) }))).status, 400);
});

function mockBlobStorage() {
  return {
    name: 'mock-strong-blob-storage',
    setup(build) {
      build.onResolve({ filter: /^@netlify\/blobs$/ }, () => ({ path: 'blobs', namespace: 'mock-blob-storage' }));
      build.onLoad({ filter: /.*/, namespace: 'mock-blob-storage' }, () => ({ contents: `
        const stores = new Map();
        let version = 0;
        export function getStore({ name, consistency }) {
          if (consistency !== 'strong') throw new Error('Reference allocation requires strong consistency.');
          if (!stores.has(name)) stores.set(name, new Map());
          const data = stores.get(name);
          return {
            async getWithMetadata(key) { return data.has(key) ? structuredClone(data.get(key)) : null; },
            async setJSON(key, value, condition) {
              const previous = data.get(key);
              if (condition.onlyIfNew && previous) return { modified: false };
              if (condition.onlyIfMatch && previous?.etag !== condition.onlyIfMatch) return { modified: false };
              data.set(key, { data: structuredClone(value), etag: String(++version) });
              return { modified: true };
            },
            async *list({ prefix, paginate }) {
              if (!paginate) throw new Error('Expected paginated record scan.');
              const keys = [...data.keys()].filter(key => key.startsWith(prefix));
              for (let offset = 0; offset < keys.length; offset += 200) {
                yield { blobs: keys.slice(offset, offset + 200).map(key => ({ key })) };
              }
            },
          };
        }
      ` }));
    },
  };
}

test('hosted reference sequence initializes past every legacy case and allocates atomically across concurrent stores', async () => {
  const { hostedPrivacyStore } = await bundle('src/editor/privacy-record-store.ts', {
    plugins: [mockBlobStorage()], define: { 'import.meta.env.DEV': 'false' },
  });
  const initial = hostedPrivacyStore(false);
  const legacy = createPrivacyCase(newCase({ reference: 'PRIV-001' }), actor, at);
  await initial.create(legacy);
  for (let index = 1; index <= 1000; index++) {
    const reference = index === 1000 ? 'PRIV-1250' : 'older-' + index;
    await initial.create(createPrivacyCase(newCase({ reference }), actor, at));
  }
  assert.equal((await initial.list()).records.length, 1000);
  assert.match((await initial.list()).notice, /display limit/);
  const first = newAutoCase();
  const [one, repeat, ...others] = await Promise.all([
    mutatePrivacyCase(hostedPrivacyStore(false), first, actor, at),
    mutatePrivacyCase(hostedPrivacyStore(false), first, actor, at),
    ...Array.from({ length: 9 }, () => mutatePrivacyCase(hostedPrivacyStore(false), newAutoCase(), actor, at)),
  ]);
  assert.deepEqual(one, repeat);
  const assigned = [one, ...others].map(({ reference }) => reference).sort();
  assert.deepEqual(assigned, Array.from({ length: 10 }, (_, index) => 'PRIV-' + (1251 + index)));
  assert.equal((await initial.read(legacy.id)).record.reference, 'PRIV-001');
  assert.deepEqual(await mutatePrivacyCase(hostedPrivacyStore(false), first, actor, at), one);

  const qa = hostedPrivacyStore(true);
  const qaLegacy = createPrivacyCase(newCase({ reference: 'QA-PRIV-004' }), actor, at);
  await qa.create(qaLegacy);
  const qaNext = await mutatePrivacyCase(hostedPrivacyStore(true), newAutoCase(), actor, at);
  assert.equal(qaNext.reference, 'QA-PRIV-005');
  assert.equal((await qa.read(one.id)), undefined);
  assert.equal((await initial.read(qaNext.id)), undefined);
  assert.equal((await mutatePrivacyCase(hostedPrivacyStore(false), newAutoCase(), actor, at)).reference, 'PRIV-1261');

  // An earlier immutable editor may still write a new legacy reference.
  const laterLegacy = createPrivacyCase(newCase({ reference: 'PRIV-1500' }), actor, at);
  await initial.create(laterLegacy);
  assert.equal((await mutatePrivacyCase(hostedPrivacyStore(false), newAutoCase(), actor, at)).reference, 'PRIV-1501');
  assert.equal((await initial.read(laterLegacy.id)).record.reference, 'PRIV-1500');
  // An already conflicting write through a legacy endpoint fails closed.
  await initial.create(createPrivacyCase(newCase({ reference: 'PRIV-1501' }), actor, at));
  await assert.rejects(mutatePrivacyCase(hostedPrivacyStore(false), newAutoCase(), actor, at), /legacy case conflicts/);
});

test('an interrupted hosted case creation reuses the same reference when retried', async () => {
  const { hostedPrivacyStore } = await bundle('src/editor/privacy-record-store.ts', {
    plugins: [mockBlobStorage()], define: { 'import.meta.env.DEV': 'false' },
    banner: { js: '// interrupted-create' },
  });
  const input = newAutoCase();
  const interrupted = hostedPrivacyStore(false);
  await assert.rejects(mutatePrivacyCase({ ...interrupted, async create() { throw new Error('Interrupted'); } }, input, actor, at), /Interrupted/);
  assert.equal((await mutatePrivacyCase(hostedPrivacyStore(false), newAutoCase(), actor, at)).reference, 'PRIV-002');
  const resumed = await mutatePrivacyCase(hostedPrivacyStore(false), input, actor, at);
  assert.equal(resumed.reference, 'PRIV-001');
  const updated = await mutatePrivacyCase(hostedPrivacyStore(false), update(resumed, { identity: 'verified' }), actor, at);
  assert.deepEqual(await mutatePrivacyCase(hostedPrivacyStore(false), input, actor, at), updated);
  assert.equal((await mutatePrivacyCase(hostedPrivacyStore(false), newAutoCase(), actor, at)).reference, 'PRIV-003');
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
  await initial.create(createPrivacyCase(newCase({ reference: 'QA-PRIV-004' }), actor, at));
  const generated = newAutoCase();
  const firstGenerated = await mutatePrivacyCase(reloaded, generated, actor, at);
  const afterReload = (await loadStore('reloaded-again', true)).fixturePrivacyStore();
  assert.equal(firstGenerated.reference, 'QA-PRIV-005');
  assert.deepEqual(await mutatePrivacyCase(afterReload, generated, actor, at), firstGenerated);
  assert.equal((await mutatePrivacyCase(afterReload, newAutoCase(), actor, at)).reference, 'QA-PRIV-006');
  const hosted = await loadStore('hosted', false);
  assert.throws(() => hosted.fixturePrivacyStore(), /unavailable in hosted builds/);
});
