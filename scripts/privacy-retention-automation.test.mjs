import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

// Bundle without Astro environment substitutions, as the Netlify standalone worker is bundled.
const result = await build({ entryPoints: ['src/editor/privacy-retention-automation.ts'], bundle: true,
  write: false, platform: 'node', format: 'esm' });
const { formatRetentionDigest, renderRetentionEmail, runRetentionAutomation, runRetentionAutomationWithDependencies: run } =
  await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);

const start = new Date('2026-12-26T00:00:00Z');
const sourceIds = ['inquiries', 'bookings', 'newsletter'];
const keyPattern = /^(?:record|health):[0-9a-f]{64}$/;

function candidate(reference = 'private-record', reviewAt = '2026-12-25T00:00:00Z') {
  return { id: `inquiries:${reference}`, reference, source: 'inquiries', certainty: 'review',
    reviewAt, lastActivity: '2025-12-25T00:00:00Z', reason: 'Private provider reason' };
}

function scan(now, candidates = [], states = {}, mode = 'hosted') {
  return { mode, generatedAt: now.toISOString(), sources: sourceIds.map(id => ({ id, label: id,
    status: states[id] ?? 'available', scanned: 1, message: 'Private provider response',
    candidates: candidates.filter(record => record.source === id) })) };
}

function harness({ candidates = [], states = {}, records = [], outcome = 'sent' } = {}) {
  let ledger;
  let etag;
  let sequence = 0;
  let date = start;
  let deliveryOutcome = outcome;
  const attempts = [];
  const confirmed = new Set();
  const deps = {
    store: {
      async read() { return ledger ? { ledger: structuredClone(ledger), etag } : undefined; },
      async write(next, expected) {
        if (expected !== etag) return { modified: false };
        ledger = structuredClone(next);
        etag = String(++sequence);
        return { modified: true, etag };
      },
    },
    scan: async now => scan(now, candidates, states),
    register: async () => ({ records }),
    send: async (id, summary) => { attempts.push({ id, summary }); return deliveryOutcome; },
    reconcile: async ids => new Set(ids.filter(id => confirmed.has(id))),
    clock: () => date,
  };
  return { deps, attempts, confirmed, ledger: () => ledger,
    setDate: value => { date = new Date(value); }, setOutcome: value => { deliveryOutcome = value; },
    setCandidates: value => { candidates = value; }, setStates: value => { states = value; } };
}

test('disabled or isolated invocations never open the ledger, scan providers or send notifications', async () => {
  const unreachable = new Proxy({}, { get() { throw new Error('Disabled automation must not use dependencies.'); } });
  assert.equal((await run(false, unreachable)).outcome, 'disabled');
  const previous = Object.fromEntries(['DALAYON_RETENTION_AUTOMATION_ENABLED', 'CONTEXT', 'PUBLIC_DALAYON_UPDATE_PREVIEW', 'NETLIFY_DEV'].map(key => [key, process.env[key]]));
  try {
    process.env.DALAYON_RETENTION_AUTOMATION_ENABLED = '1';
    process.env.CONTEXT = 'branch-deploy';
    assert.equal((await runRetentionAutomation()).outcome, 'disabled');
    process.env.CONTEXT = 'production';
    process.env.PUBLIC_DALAYON_UPDATE_PREVIEW = '1';
    assert.equal((await runRetentionAutomation()).outcome, 'disabled');
    delete process.env.PUBLIC_DALAYON_UPDATE_PREVIEW;
    process.env.NETLIFY_DEV = 'true';
    assert.equal((await runRetentionAutomation()).outcome, 'disabled');
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test('no new due records records a completed scan without sending mail', async () => {
  const h = harness();
  assert.equal((await run(true, h.deps)).outcome, 'no-alerts');
  assert.equal(h.ledger().status.lastCheckedAt, start.toISOString());
  assert.equal(h.ledger().status.notification, 'not-needed');
  assert.equal(h.ledger().status.state, 'ok');
  assert.equal(h.attempts.length, 0);
  assert.equal(h.ledger().lease, undefined);
});

test('send claim is durable, successful new reminders deduplicate and new dates can re-alert', async () => {
  const h = harness({ candidates: [candidate()] });
  const send = h.deps.send;
  h.deps.send = async (id, summary) => {
    assert.equal(h.ledger().unconfirmed.at(-1).id, id);
    return send(id, summary);
  };
  assert.equal((await run(true, h.deps)).outcome, 'sent');
  assert.equal(h.attempts.length, 1);
  assert.equal(h.ledger().status.lastNotificationAt, start.toISOString());
  assert.equal(h.ledger().alertedKeys.length, 1);
  assert.ok(h.ledger().alertedKeys.every(key => keyPattern.test(key)));
  assert.equal(h.ledger().unconfirmed.length, 0);
  const email = formatRetentionDigest(h.attempts[0].summary);
  assert.match(email, /New records due for review: 1/);
  assert.match(email, /No records were changed or deleted/);
  const rendered = renderRetentionEmail(h.attempts[0].summary);
  const reviewUrl = 'https://dalayon-website-continuum.netlify.app/admin/index.html#/~/_cms/privacy-retention';
  assert.equal(rendered.text, email);
  assert.ok(email.includes(reviewUrl));
  assert.ok(rendered.html.includes(`href="${reviewUrl}"`));
  assert.match(rendered.html, /Review Records/);
  assert.match(rendered.html, /Your approval is required/);
  assert.doesNotMatch(email + rendered.html, /\?qa=1|\[TEST\]|<img\b|<script\b/);
  assert.doesNotMatch(email + rendered.html + JSON.stringify(h.ledger()), /private-record|Private provider/);
  assert.throws(() => renderRetentionEmail(h.attempts[0].summary, { reviewUrl: 'https://untrusted.example.invalid/' }), /Invalid DALAYON/);
  h.setDate('2026-12-27T00:00:00Z');
  assert.equal((await run(true, h.deps)).outcome, 'no-alerts');
  assert.equal(h.attempts.length, 1);
  h.setCandidates([candidate('private-record', '2026-12-26T00:00:00Z')]);
  assert.equal((await run(true, h.deps)).outcome, 'sent');
  assert.equal(h.attempts.length, 2);
  assert.equal(h.ledger().alertedKeys.length, 2);
});

test('concurrent runs cannot send the same digest', async () => {
  const h = harness({ candidates: [candidate()] });
  let release;
  let entered;
  const gated = new Promise(resolve => { release = resolve; });
  const scanning = new Promise(resolve => { entered = resolve; });
  const originalScan = h.deps.scan;
  h.deps.scan = async now => { entered(); await gated; return originalScan(now); };
  const first = run(true, h.deps);
  await scanning;
  assert.equal((await run(true, h.deps)).outcome, 'busy');
  release();
  assert.equal((await first).outcome, 'sent');
  assert.equal(h.attempts.length, 1);
});

test('a depleted send budget records the scan and defers unsent keys without a claim', async () => {
  const h = harness({ candidates: [candidate()] });
  assert.equal((await run(true, h.deps, 100)).outcome, 'failed');
  assert.equal(h.ledger().status.lastCheckedAt, start.toISOString());
  assert.equal(h.ledger().status.summary.newCandidates, 1);
  assert.equal(h.ledger().unconfirmed.length, 0);
  assert.equal(h.ledger().alertedKeys.length, 0);
  assert.equal(h.attempts.length, 0);
  assert.equal((await run(true, h.deps)).outcome, 'sent');
  assert.equal(h.attempts.length, 1);
});

test('an explicit rejection leaves keys eligible for retry and reports the failed notification', async () => {
  const h = harness({ candidates: [candidate()], outcome: 'rejected' });
  assert.equal((await run(true, h.deps)).outcome, 'failed');
  assert.equal(h.ledger().status.notification, 'failed');
  assert.equal(h.ledger().alertedKeys.length, 0);
  assert.equal(h.ledger().unconfirmed.length, 0);
  assert.equal(h.ledger().status.lastNotificationAt, undefined);
  h.setOutcome('sent');
  h.setDate('2026-12-27T00:00:00Z');
  assert.equal((await run(true, h.deps)).outcome, 'sent');
  assert.equal(h.attempts.length, 2);
  assert.equal(h.ledger().alertedKeys.length, 1);
});

test('ambiguous sends remain visible and are not repeated; distinct due items are still notified', async () => {
  const h = harness({ candidates: [candidate()], outcome: 'unknown' });
  assert.equal((await run(true, h.deps)).outcome, 'delivery-unknown');
  const deliveryId = h.attempts[0].id;
  assert.equal(h.ledger().unconfirmed.length, 1);
  assert.equal(h.ledger().status.notification, 'unknown');
  assert.equal(h.ledger().status.lastNotificationAt, undefined);
  h.setDate('2026-12-27T00:00:00Z');
  assert.equal((await run(true, h.deps)).outcome, 'delivery-unknown');
  assert.equal(h.attempts.length, 1);
  h.setCandidates([candidate(), candidate('private-second-record')]);
  h.setOutcome('sent');
  assert.equal((await run(true, h.deps)).outcome, 'delivery-unknown');
  assert.equal(h.attempts.length, 2);
  assert.equal(h.attempts[1].summary.newCandidates, 1);
  assert.equal(h.ledger().alertedKeys.length, 1);
  h.confirmed.add(deliveryId);
  h.setDate('2026-12-28T00:00:00Z');
  assert.equal((await run(true, h.deps)).outcome, 'no-alerts');
  assert.equal(h.attempts.length, 2);
  assert.equal(h.ledger().unconfirmed.length, 0);
  assert.equal(h.ledger().alertedKeys.length, 2);
  assert.equal(h.ledger().status.lastNotificationAt, '2026-12-27T00:00:00.000Z');
});

test('reconciliation rotates batches of unknown deliveries so new attempts are not starved', async () => {
  const h = harness({ outcome: 'unknown' });
  for (let index = 1; index <= 6; index++) {
    h.setCandidates([candidate('private-record-' + index)]);
    assert.equal((await run(true, h.deps)).outcome, 'delivery-unknown');
  }
  const newest = h.attempts.at(-1).id;
  h.confirmed.add(newest);
  h.setCandidates([]);
  await run(true, h.deps);
  await run(true, h.deps);
  assert.ok(!h.ledger().unconfirmed.some(delivery => delivery.id === newest));
  assert.equal(h.ledger().alertedKeys.length, 1);
  assert.equal(h.attempts.length, 6);
});

test('a confirmation write failure recovers the existing send claim only after positive reconciliation', async () => {
  const h = harness({ candidates: [candidate()] });
  const write = h.deps.store.write;
  h.deps.store.write = async (ledger, etag) => ledger.status.notification === 'sent' ? { modified: false } : write(ledger, etag);
  assert.equal((await run(true, h.deps)).outcome, 'delivery-unknown');
  assert.equal(h.attempts.length, 1);
  assert.equal(h.ledger().unconfirmed.length, 1);
  assert.equal((await run(true, h.deps)).outcome, 'busy');
  h.deps.store.write = write;
  h.setDate('2026-12-27T00:00:00Z');
  h.confirmed.add(h.attempts[0].id);
  assert.equal((await run(true, h.deps)).outcome, 'no-alerts');
  assert.equal(h.ledger().alertedKeys.length, 1);
  assert.equal(h.attempts.length, 1);
});

test('state read failure and an unexpected synthetic inventory fail safely without sending', async () => {
  const h = harness({ candidates: [candidate()] });
  const read = h.deps.store.read;
  h.deps.store.read = async () => { throw new Error('Unavailable ledger.'); };
  assert.equal((await run(true, h.deps)).outcome, 'failed');
  assert.equal(h.ledger(), undefined);
  assert.equal(h.attempts.length, 0);
  h.deps.store.read = read;
  h.deps.scan = async now => scan(now, [candidate()], {}, 'qa');
  assert.equal((await run(true, h.deps)).outcome, 'failed');
  assert.equal(h.ledger().status.state, 'failed');
  assert.equal(h.attempts.length, 0);
});

test('unavailable provider and register reads produce one coverage warning episode, without record details', async () => {
  const h = harness();
  h.deps.scan = async () => { throw new Error('Provider token or private detail'); };
  h.deps.register = async () => { throw new Error('Private case detail'); };
  assert.equal((await run(true, h.deps)).outcome, 'sent');
  assert.equal(h.ledger().status.state, 'partial');
  assert.equal(h.attempts[0].summary.newWarnings, 4);
  assert.equal(h.attempts[0].summary.registerIncomplete, true);
  assert.doesNotMatch(JSON.stringify(h.ledger()), /Provider token|Private case detail/);
  h.setDate('2026-12-27T00:00:00Z');
  assert.equal((await run(true, h.deps)).outcome, 'no-alerts');
  assert.equal(h.attempts.length, 1);
  h.deps.scan = async now => scan(now);
  h.deps.register = async () => ({ records: [] });
  assert.equal((await run(true, h.deps)).outcome, 'no-alerts');
  assert.equal(h.ledger().alertedKeys.length, 0);
});
