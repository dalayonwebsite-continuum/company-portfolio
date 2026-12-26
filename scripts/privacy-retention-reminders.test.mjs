import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const result = await build({ entryPoints: ['src/lib/privacy-retention-reminders.ts'], bundle: true,
  write: false, platform: 'node', format: 'esm' });
const { planRetentionReminders } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);

const now = new Date('2026-12-25T16:05:00Z'); // 26 December in Manila.
const knownReview = '2026-12-25T16:00:00Z';
const sourceIds = ['inquiries', 'bookings', 'newsletter'];
const keyPattern = /^(?:record|health):[a-f0-9]{64}$/;

function candidate(source, reference, reviewAt = knownReview, certainty = 'review') {
  return { id: `${source}:${reference}`, source, reference, lastActivity: '2025-12-25T16:00:00Z',
    reviewAt, certainty, reason: 'Internal provider details must not enter the digest.' };
}

function inventory(candidates = [], statuses = {}, mode = 'hosted', checkedAt = now) {
  return { mode, generatedAt: checkedAt.toISOString(), sources: sourceIds.map(id => ({ id, label: id,
    status: statuses[id] ?? 'available', scanned: 5, message: 'Internal source details must not enter the digest.',
    candidates: candidates.filter(item => item.source === id) })) };
}

function record(id, reviewOn, options = {}) {
  return { id, kind: 'retention-review', reference: 'private-case-reference', status: 'open', reviewOn,
    decision: 'pending', holdReason: '', ...options };
}

function plan(scan, records = [], alertedKeys = [], checkedAt = now, registerNotice) {
  return planRetentionReminders({ inventory: scan, records, alertedKeys, now: checkedAt, registerNotice });
}

test('due dates, uncertain signals, future dates and Manila case dates are distinguished', () => {
  const missingDate = { ...candidate('bookings', 'private-booking'), reviewAt: undefined };
  const scan = inventory([
    candidate('newsletter', 'private-newsletter'),
    candidate('inquiries', 'private-inquiry', knownReview, 'verify'),
    missingDate,
    candidate('newsletter', 'future-newsletter', '2026-12-25T16:06:00Z'),
  ]);
  const records = [record('private-held-case', '2026-12-26', { holdReason: 'Preserve client information' }),
    record('private-future-case', '2026-12-27'), record('private-closed-case', '2026-12-25', { status: 'completed' }),
    record('private-undated-case', undefined)];
  const report = plan(scan, records);
  assert.equal(report.summary.newCandidates, 1);
  assert.equal(report.summary.totalCandidates, 1);
  assert.equal(report.summary.newVerification, 2);
  assert.equal(report.summary.totalVerification, 2);
  assert.equal(report.summary.newCases, 1);
  assert.equal(report.summary.totalCases, 1);
  assert.equal(report.summary.newWarnings, 0);
  assert.equal(report.keys.length, 4);
  assert.equal(report.hasAlerts, true);
  assert.ok(report.keys.every(key => keyPattern.test(key)));
  assert.deepEqual(report.keys, report.nextAlertedKeys);
  assert.doesNotMatch(JSON.stringify(report), /private-|Preserve client|Internal provider|Internal source/);
  assert.equal(records[0].holdReason, 'Preserve client information');
  assert.equal(records[0].decision, 'pending');
});

test('a delivered reminder is not repeated after certainty changes or incomplete scans', () => {
  const original = candidate('inquiries', 'private-inquiry', knownReview, 'verify');
  const first = plan(inventory([original]));
  const partial = plan(inventory([], { inquiries: 'unavailable' }), [], first.nextAlertedKeys);
  assert.equal(partial.summary.newWarnings, 1);
  assert.equal(partial.summary.newCandidates + partial.summary.newVerification, 0);
  assert.ok(partial.nextAlertedKeys.includes(first.keys[0]));
  const restored = { ...original, reviewAt: '2026-12-26T00:00:00+08:00', certainty: 'review' };
  const repeated = plan(inventory([restored]), [], partial.nextAlertedKeys);
  assert.equal(repeated.summary.totalCandidates, 1);
  assert.equal(repeated.summary.newCandidates, 0);
  assert.equal(repeated.hasAlerts, false);
  assert.deepEqual(repeated.nextAlertedKeys, first.nextAlertedKeys);
});

test('a genuinely changed review date alerts again only after the new date becomes due', () => {
  const first = plan(inventory([candidate('newsletter', 'private-signup')]));
  const laterDate = '2027-01-25T16:00:00Z';
  const updated = candidate('newsletter', 'private-signup', laterDate);
  const early = plan(inventory([updated]), [], first.nextAlertedKeys);
  assert.equal(early.hasAlerts, false);
  assert.equal(early.summary.totalCandidates, 0);
  const later = new Date(laterDate);
  const due = plan(inventory([updated], {}, 'hosted', later), [], first.nextAlertedKeys, later);
  assert.equal(due.summary.newCandidates, 1);
  assert.equal(due.keys.length, 1);
  assert.notEqual(due.keys[0], first.keys[0]);
  assert.equal(due.nextAlertedKeys.length, 2);
});

test('an open retention review suppresses the same provider candidate and uses the case review date', () => {
  const scan = inventory([candidate('inquiries', 'same-record')]);
  const openFuture = record('review-case', '2026-12-27', { reference: 'inquiries:same-record' });
  const planned = plan(scan, [openFuture]);
  assert.equal(planned.hasAlerts, false);
  assert.equal(planned.summary.totalCandidates + planned.summary.totalVerification, 0);
  const openDue = { ...openFuture, reviewOn: '2026-12-26' };
  const due = plan(scan, [openDue]);
  assert.equal(due.summary.newCases, 1);
  assert.equal(due.summary.newCandidates, 0);
  assert.equal(plan(scan, [openDue], due.nextAlertedKeys).hasAlerts, false);
  const followUp = new Date('2026-12-27T00:00:00Z');
  assert.equal(plan(scan, [{ ...openDue, reviewOn: '2026-12-27' }], due.nextAlertedKeys, followUp).summary.newCases, 1);
  const completed = plan(scan, [{ ...openDue, status: 'completed' }]);
  assert.equal(completed.summary.newCandidates, 1);
  assert.equal(completed.summary.totalCases, 0);
  const otherKind = plan(scan, [{ ...openDue, kind: 'access', reviewOn: undefined }]);
  assert.equal(otherKind.summary.newCandidates, 1);
  const synthetic = plan(inventory([candidate('inquiries', 'same-record')], {}, 'fixture'),
    [{ ...openFuture, reference: 'QA-inquiries-same-record' }]);
  assert.equal(synthetic.hasAlerts, false);
});

test('repeat provider/register health warnings are suppressed until a healthy check clears the episode', () => {
  const original = plan(inventory([], { bookings: 'partial' }), [], [], now, 'Private register notice');
  assert.equal(original.summary.newWarnings, 2);
  assert.equal(original.summary.registerIncomplete, true);
  assert.equal(original.summary.sources.find(source => source.id === 'bookings').status, 'partial');
  assert.doesNotMatch(JSON.stringify(original), /Private register notice/);
  const persistent = plan(inventory([], { bookings: 'unavailable' }), [], original.nextAlertedKeys, now, 'Another private notice');
  assert.equal(persistent.hasAlerts, false);
  assert.equal(persistent.summary.newWarnings, 0);
  assert.deepEqual(persistent.nextAlertedKeys, original.nextAlertedKeys);
  const healthy = plan(inventory(), [], persistent.nextAlertedKeys);
  assert.equal(healthy.hasAlerts, false);
  assert.deepEqual(healthy.nextAlertedKeys, []);
  const recurrence = plan(inventory([], { bookings: 'unavailable' }), [], healthy.nextAlertedKeys, now, 'New register issue');
  assert.equal(recurrence.summary.newWarnings, 2);
});

test('duplicate observations and alerts are counted once, while an unknown-date record can later be due by date', () => {
  const unknown = { ...candidate('newsletter', 'private-signup'), reviewAt: undefined, lastActivity: undefined };
  const first = plan(inventory([unknown, unknown]), [record('same-case', '2026-12-26'), record('same-case', '2026-12-26')]);
  assert.equal(first.summary.totalCases, 1);
  assert.equal(first.summary.totalVerification, 1);
  assert.equal(first.keys.length, 2);
  const later = plan(inventory([candidate('newsletter', 'private-signup')]), [], first.nextAlertedKeys);
  assert.equal(later.summary.newCandidates, 1);
  assert.equal(later.summary.newVerification, 0);
  assert.equal(later.nextAlertedKeys.length, 3);
});
