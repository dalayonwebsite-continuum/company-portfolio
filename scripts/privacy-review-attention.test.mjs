import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { build } from 'esbuild';

async function bundle(entry, options = {}) {
  const result = await build({ entryPoints: [entry], bundle: true, write: false,
    platform: 'node', format: 'esm', ...options });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
}

const { getPrivacyReviewAttention, isUntrackedRetentionCandidate, isPrivacyCaseDue, privacyCandidateReference } =
  await bundle('src/lib/privacy-review-attention.ts');
const { fixtureRetentionInventory } = await bundle('src/lib/privacy-retention.ts');
const now = new Date('2026-12-25T17:00:00.000Z'); // December 26 in Manila.

function privacyCase(overrides = {}) {
  return { id: randomUUID(), kind: 'retention-review', reference: 'QA-test-01', status: 'open', ...overrides };
}

test('attention workload counts untracked candidates and open cases, with due and hold subsets', () => {
  const inventory = fixtureRetentionInventory('qa', now);
  const candidate = inventory.sources[0].candidates[0];
  const tracked = privacyCase({ reference: privacyCandidateReference(candidate, 'qa'), reviewOn: '2026-12-26', holdReason: 'QA hold' });
  const open = privacyCase({ kind: 'access', reviewOn: '2026-12-27' });
  const completed = privacyCase({ reference: 'QA-bookings-example-booking-01', status: 'completed' });
  const attention = getPrivacyReviewAttention({ mode: 'qa', inventory, records: [tracked, open, completed], now });
  assert.equal(attention.count, 4);
  assert.equal(attention.candidateCount, 2);
  assert.equal(attention.reviewCount, 1);
  assert.equal(attention.verificationCount, 1);
  assert.equal(attention.openCaseCount, 2);
  assert.equal(attention.dueCaseCount, 1);
  assert.equal(attention.holdCaseCount, 1);
  assert.equal(attention.sources.inquiries.count, 0);
  assert.equal(attention.sources.bookings.count, 1);
  assert.equal(attention.sources.newsletter.count, 1);
  assert.equal(attention.warningCount, 1);
  assert.equal(attention.incomplete, true);
  assert.equal(isUntrackedRetentionCandidate(candidate, inventory, [tracked], now), false);
  assert.equal(isPrivacyCaseDue(tracked, now), true);
  assert.equal(isPrivacyCaseDue(open, now), false);
  assert.equal(isPrivacyCaseDue({ ...tracked, status: 'completed' }, now), false);
});

test('duplicate provider and case records count once, and uncertain verification takes precedence', () => {
  const inventory = { ...fixtureRetentionInventory('qa', now), mode: 'hosted' };
  const source = inventory.sources[2];
  const candidate = source.candidates[0];
  source.candidates.push({ ...candidate, certainty: 'verify' });
  source.candidates.push({ ...candidate, reference: 'future', reviewAt: '2027-01-01T00:00:00.000Z' });
  source.candidates.push({ ...candidate, source: 'bookings' });
  source.candidates.push({ ...candidate, reference: 'invalid@example.invalid' });
  const open = privacyCase();
  const attention = getPrivacyReviewAttention({ mode: 'hosted', inventory, records: [open, open], now });
  assert.equal(attention.count, 4);
  assert.equal(attention.verificationCount, 3);
  assert.equal(attention.reviewCount, 0);
  assert.equal(attention.openCaseCount, 1);
  assert.equal(privacyCandidateReference(candidate, 'hosted'), 'newsletter:example-signup-01');
});

test('incomplete or missing scans cannot report an all-clear zero', () => {
  const inventory = fixtureRetentionInventory('qa', now);
  const unknown = getPrivacyReviewAttention({ mode: 'qa', now });
  assert.equal(unknown.count, null);
  assert.equal(unknown.incomplete, true);
  assert.equal(unknown.warningCount, 4);
  const casesOnly = getPrivacyReviewAttention({ mode: 'qa', records: [], now });
  assert.equal(casesOnly.count, 0);
  assert.equal(casesOnly.incomplete, true);
  assert.equal(casesOnly.inventoryIncomplete, true);
  const candidatesOnly = getPrivacyReviewAttention({ mode: 'qa', inventory, now });
  assert.equal(candidatesOnly.count, 3);
  assert.equal(candidatesOnly.registerIncomplete, true);
  assert.equal(candidatesOnly.warningCount, 2);
  for (const source of inventory.sources) {
    source.status = 'available';
    source.candidates = [];
  }
  const ready = getPrivacyReviewAttention({ mode: 'qa', inventory, records: [], now });
  assert.equal(ready.count, 0);
  assert.equal(ready.incomplete, false);
  const truncated = getPrivacyReviewAttention({ mode: 'qa', inventory, records: [], registerNotice: 'QA truncated register', now });
  assert.equal(truncated.count, 0);
  assert.equal(truncated.incomplete, true);
  assert.equal(truncated.warningCount, 1);
  const foreign = getPrivacyReviewAttention({ mode: 'hosted', inventory, records: [], now });
  assert.equal(foreign.count, 0);
  assert.equal(foreign.incomplete, true);
});

async function mockedEndpoint({ dev = false, staging = false, inventoryFailure = false, registerFailure = false } = {}) {
  const key = `__attentionTest${randomUUID()}`;
  const calls = { inventory: 0, hosted: 0, qa: 0, fixture: 0 };
  globalThis[key] = calls;
  const inventory = { ...fixtureRetentionInventory('qa'), mode: 'hosted' };
  const loaded = await bundle('src/editor/privacy-review-attention-api.ts', {
    define: { 'import.meta.env.DEV': String(dev), 'import.meta.env.PUBLIC_DALAYON_UPDATE_PREVIEW': staging ? '"1"' : 'undefined' },
    plugins: [{
      name: 'mock-attention-services',
      setup(build) {
        build.onResolve({ filter: /^\.\/(cloud-preview-auth|privacy-retention-inventory|privacy-record-store)$/ },
          ({ path }) => ({ path, namespace: 'attention-test' }));
        build.onLoad({ filter: /.*/, namespace: 'attention-test' }, ({ path }) => {
          if (path.endsWith('cloud-preview-auth')) return { contents: `
            export const previewCookie = '__Host-dalayon-editor';
            export async function getPreviewUser(token) { return token === 'Bearer owner' ? { role: 'admin' } : token === 'Bearer member' ? { role: 'user' } : undefined; }
            export const isEditorProjectAdmin = user => user?.role === 'admin';
          ` };
          if (path.endsWith('privacy-retention-inventory')) return { contents: `
            export async function getRetentionInventory() {
              globalThis[${JSON.stringify(key)}].inventory++;
              await Promise.resolve();
              ${inventoryFailure ? 'throw new Error("private inventory failure");' : `return ${JSON.stringify(inventory)};`}
            }
          ` };
          return { contents: `
            function store(mode) { return { async list() {
              globalThis[${JSON.stringify(key)}][mode]++;
              ${registerFailure ? 'throw new Error("private register failure");' : `return { records: [{ id: 'QA-opaque-id', kind: 'access', status: 'open', reference: 'private@example.invalid' }] };`}
            } }; }
            export const hostedPrivacyStore = qa => store(qa ? 'qa' : 'hosted');
            export const fixturePrivacyStore = () => store('fixture');
          ` };
        });
      },
    }],
  });
  return { handler: loaded.GET, loaded, calls, clean: () => { delete globalThis[key]; } };
}

function context({ auth, qa = false, crossSite = false } = {}) {
  const url = new URL('https://private-editor.example.invalid/_cms/privacy-retention/review-attention' + (qa ? '?qa=1' : ''));
  return { url, request: new Request(url, { headers: crossSite ? { 'Sec-Fetch-Site': 'cross-site' } : {} }),
    cookies: { get: () => auth ? { value: auth } : undefined } };
}

test('review count is administrator-only, count-only and coalesces simultaneous hosted scans', async () => {
  const endpoint = await mockedEndpoint();
  try {
    assert.equal((await endpoint.handler(context())).status, 401);
    assert.equal((await endpoint.handler(context({ auth: 'member' }))).status, 403);
    assert.equal((await endpoint.handler(context({ auth: 'owner', crossSite: true }))).status, 403);
    assert.deepEqual(endpoint.calls, { inventory: 0, hosted: 0, qa: 0, fixture: 0 });
    const [first, second] = await Promise.all([endpoint.handler(context({ auth: 'owner' })), endpoint.handler(context({ auth: 'owner' }))]);
    assert.equal(first.status, 200);
    assert.match(first.headers.get('cache-control'), /private, no-store/);
    const data = await first.json();
    assert.deepEqual(data, await second.json());
    assert.deepEqual(data, await (await endpoint.handler(context({ auth: 'owner' }))).json());
    assert.equal(data.mode, 'hosted');
    assert.equal(data.count, 4);
    assert.equal(data.incomplete, true);
    assert.equal(data.warningCount, 1);
    assert.deepEqual(Object.keys(data).sort(), ['checkedAt', 'computedAt', 'count', 'incomplete', 'mode', 'warningCount']);
    assert.doesNotMatch(JSON.stringify(data), /example-|opaque-id|@/);
    assert.deepEqual(endpoint.calls, { inventory: 1, hosted: 1, qa: 0, fixture: 0 });
    assert.equal(endpoint.loaded.POST, undefined);
  } finally { endpoint.clean(); }
});

test('synthetic, local and update-preview review counts never touch the live inventory or register', async () => {
  for (const [options, ctx, mode, storage] of [
    [{}, { auth: 'owner', qa: true }, 'qa', 'qa'],
    [{ dev: true }, {}, 'fixture', 'fixture'],
    [{ staging: true }, { auth: 'owner' }, 'isolated', undefined],
  ]) {
    const endpoint = await mockedEndpoint(options);
    try {
      const data = await (await endpoint.handler(context(ctx))).json();
      assert.equal(data.mode, mode);
      assert.equal(data.count, storage ? 4 : 3);
      assert.equal(endpoint.calls.inventory, 0);
      assert.equal(endpoint.calls.hosted, 0);
      assert.equal(endpoint.calls.qa, storage === 'qa' ? 1 : 0);
      assert.equal(endpoint.calls.fixture, storage === 'fixture' ? 1 : 0);
    } finally { endpoint.clean(); }
  }
});

test('provider and register read failures produce independent incomplete coverage and preserve known work', async () => {
  for (const [options, count, warningCount] of [
    [{ inventoryFailure: true }, 1, 3],
    [{ registerFailure: true }, 3, 2],
    [{ inventoryFailure: true, registerFailure: true }, null, 4],
  ]) {
    const endpoint = await mockedEndpoint(options);
    try {
      const response = await endpoint.handler(context({ auth: 'owner' }));
      assert.equal(response.status, 200);
      const data = await response.json();
      assert.equal(data.count, count);
      assert.equal(data.incomplete, true);
      assert.equal(data.warningCount, warningCount);
      assert.doesNotMatch(JSON.stringify(data), /private inventory|private register/);
    } finally { endpoint.clean(); }
  }
});
