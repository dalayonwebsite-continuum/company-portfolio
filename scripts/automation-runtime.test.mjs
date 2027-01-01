import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { getRuntimeAutomationStatus, runRuntimeEvent, runScheduledAutomation, runtimePublishedProduction,
  saveRuntimeAutomationSettings, validateRuntimeAutomationSettings } from '../netlify/lib/automation-runtime.mjs';

async function withStorage(work) {
  const previousFetch = globalThis.fetch;
  const previousEnvironment = { ...process.env };
  const entries = new Map();
  let reads = 0;
  const fixture = { entries, get reads() { return reads; }, unavailable: false, unavailableKeys: new Set() };
  Object.assign(process.env, { CONTEXT: 'production', NETLIFY_DEV: 'false', PUBLIC_DALAYON_UPDATE_PREVIEW: '0',
    DALAYON_RETENTION_AUTOMATION_ENABLED: '1', DALAYON_BRANDED_INQUIRY_NOTIFICATIONS_ENABLED: '1',
    GMAIL_CONTACT_CLIENT_ID: 'fixture.apps.googleusercontent.com', GMAIL_CONTACT_CLIENT_SECRET: 'fixture-secret',
    GMAIL_CONTACT_REFRESH_TOKEN: 'fixture-send', NETLIFY_BLOBS_CONTEXT: Buffer.from(JSON.stringify({ siteID: 'fixture', token: 'fixture',
      edgeURL: 'https://fixture-automation.invalid', uncachedEdgeURL: 'https://fixture-automation.invalid' })).toString('base64') });
  try {
    globalThis.fetch = async (input, init = {}) => {
      const url = new URL(input instanceof Request ? input.url : input);
      assert.equal(url.hostname, 'fixture-automation.invalid');
      const path = decodeURIComponent(url.pathname);
      assert.match(path, /dalayon-automation-runtime\//);
      const key = path.split('dalayon-automation-runtime/')[1];
      const entry = entries.get(key);
      const headers = new Headers(init.headers);
      if ((init.method ?? 'GET').toUpperCase() === 'GET') {
        reads++;
        if (fixture.unavailable || fixture.unavailableKeys.has(key)) return new Response(null, { status: 403 });
        return entry ? new Response(entry.body, { headers: { ETag: entry.etag } }) : new Response(null, { status: 404 });
      }
      assert.equal(init.method.toUpperCase(), 'PUT');
      if ((headers.get('if-none-match') === '*' && entry) || (headers.has('if-match') && entry?.etag !== headers.get('if-match'))) return new Response(null, { status: 412 });
      const etag = `"${randomUUID()}"`;
      entries.set(key, { body: init.body, etag });
      return new Response(null, { status: 200, headers: { ETag: etag } });
    };
    return await work(fixture);
  } finally {
    globalThis.fetch = previousFetch;
    for (const key of Object.keys(process.env)) if (!(key in previousEnvironment)) delete process.env[key];
    Object.assign(process.env, previousEnvironment);
  }
}

const owner = 'verified-fixture-owner';
const event = { enabled: true, startAt: null, frequency: 'once' };
const published = { deploy: { context: 'production', published: true } };
const ready = { deploy: { context: 'production', published: false } };

test('runtime settings are isolated from previews and the protected forwarder cannot be disabled', async () => {
  await withStorage(async fixture => {
    assert.equal(runtimePublishedProduction({ deploy: { context: 'production', published: false } }), false);
    assert.equal(runtimePublishedProduction({ deploy: { context: 'production', published: true } }), true);
    assert.throws(() => validateRuntimeAutomationSettings('newsletter-forwarding', { ...event, enabled: false }));
    assert.throws(() => validateRuntimeAutomationSettings('privacy-retention', { ...event, startAt: '2027-02-30T00:00:00.000Z' }));
    assert.throws(() => validateRuntimeAutomationSettings('inquiry-notifications', { ...event, startAt: '2027-03-02T00:00:00.000Z' }));
    process.env.CONTEXT = 'deploy-preview';
    assert.equal((await getRuntimeAutomationStatus('privacy-retention')).effective, 'unavailable');
    assert.equal(await runScheduledAutomation('privacy-retention', published, async () => assert.fail()), 'disabled');
    await assert.rejects(saveRuntimeAutomationSettings('inquiry-notifications', event, null, owner));
    assert.equal(fixture.reads, 0);
  });
});

test('Functions can omit build-only CONTEXT, with trusted main editor and published deploy evidence required', async () => {
  await withStorage(async fixture => {
    delete process.env.CONTEXT;
    assert.equal(runtimePublishedProduction(ready), false);
    assert.equal(runtimePublishedProduction(published), true);
    assert.equal((await getRuntimeAutomationStatus('inquiry-notifications')).effective, 'unavailable');
    await assert.rejects(saveRuntimeAutomationSettings('inquiry-notifications', event, null, owner));
    assert.equal(await runRuntimeEvent('inquiry-notifications', ready, async () => assert.fail()), 'ignored');
    assert.equal(await runScheduledAutomation('privacy-retention', ready, async () => assert.fail()), 'disabled');
    assert.equal(fixture.reads, 0);
    const trusted = { trustedProduction: true };
    const paused = await saveRuntimeAutomationSettings('inquiry-notifications', { ...event, enabled: false }, null, owner, trusted);
    assert.equal(paused.effective, 'off');
    assert.equal(await runRuntimeEvent('inquiry-notifications', published, async () => assert.fail()), 'ignored');
    const resumed = await saveRuntimeAutomationSettings('inquiry-notifications', event, paused.revision, owner, trusted);
    assert.equal(resumed.effective, 'on');
    assert.equal(await runRuntimeEvent('inquiry-notifications', published, async () => 'sent'), 'sent');
    assert.equal((await getRuntimeAutomationStatus('inquiry-notifications', trusted)).lastRun.outcome, 'success');
    const before = fixture.reads;
    process.env.CONTEXT = 'branch-deploy';
    assert.equal((await getRuntimeAutomationStatus('inquiry-notifications', trusted)).effective, 'unavailable');
    await assert.rejects(saveRuntimeAutomationSettings('inquiry-notifications', event, resumed.revision, owner, trusted));
    assert.equal(runtimePublishedProduction(published), false);
    assert.equal(fixture.reads, before);
  });
});

test('saving a switch changes the event execution path, requires the current revision, and records aggregate outcomes', async () => {
  await withStorage(async fixture => {
    assert.equal((await getRuntimeAutomationStatus('inquiry-notifications')).revision, null);
    const paused = await saveRuntimeAutomationSettings('inquiry-notifications', { ...event, enabled: false }, null, owner);
    assert.equal(paused.effective, 'off');
    assert.equal(paused.changes[0].actor, owner);
    assert.equal(await runRuntimeEvent('inquiry-notifications', published, async () => assert.fail()), 'ignored');
    await assert.rejects(saveRuntimeAutomationSettings('inquiry-notifications', event, null, owner), /refresh/);
    const resumed = await saveRuntimeAutomationSettings('inquiry-notifications', event, paused.revision, owner);
    assert.equal(resumed.effective, 'on');
    assert.equal(await runRuntimeEvent('inquiry-notifications', published, async () => 'sent'), 'sent');
    assert.equal(await runRuntimeEvent('inquiry-notifications', published, async () => 'unknown'), 'unknown');
    const status = await getRuntimeAutomationStatus('inquiry-notifications');
    assert.equal(status.days.length, 1);
    assert.equal(status.days[0].success, 1);
    assert.equal(status.days[0].skipped, 1);
    assert.equal(status.days[0].unknown, 1);
    assert.equal(status.days[0].workCount, 1);
    assert.equal(status.days[0].workCountRuns, 2);
    assert.equal(status.runs.find(run => run.outcome === 'unknown').count, undefined);
    assert.equal(status.runs.length, 3);
    assert.equal(status.changes.length, 2);
    fixture.unavailable = true;
    await assert.rejects(runRuntimeEvent('inquiry-notifications', published, async () => assert.fail()));
    assert.equal((await getRuntimeAutomationStatus('inquiry-notifications')).effective, 'unavailable');
  });
});

test('scheduled execution uses the owner-selected minute, prevents duplicate claims and respects later pauses', async context => {
  context.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-03T00:45:00.000Z') });
  await withStorage(async () => {
    const initial = await getRuntimeAutomationStatus('privacy-retention');
    assert.equal(initial.nextRun, '2027-01-04T00:00:00.000Z');
    const settings = { enabled: true, startAt: '2027-01-03T00:46:00.000Z', frequency: 'daily' };
    const changed = await saveRuntimeAutomationSettings('privacy-retention', settings, null, owner);
    assert.equal(changed.nextRun, settings.startAt);
    assert.equal(await runScheduledAutomation('privacy-retention', published, async () => assert.fail()), 'not-due');
    context.mock.timers.setTime(new Date(settings.startAt).getTime());
    let executed = 0;
    const perform = () => runScheduledAutomation('privacy-retention', published, async () => { executed++; return 'no-alerts'; });
    const results = await Promise.all([perform(), perform(), perform()]);
    assert.equal(executed, 1);
    assert.equal(results.filter(outcome => outcome === 'no-alerts').length, 1);
    const status = await getRuntimeAutomationStatus('privacy-retention');
    assert.equal(status.nextRun, '2027-01-04T00:46:00.000Z');
    assert.equal(status.days[0].success, 1);
    await saveRuntimeAutomationSettings('privacy-retention', { ...settings, enabled: false }, status.revision, owner);
    context.mock.timers.setTime(new Date('2027-01-04T00:46:00.000Z').getTime());
    assert.equal(await perform(), 'disabled');
    assert.equal(executed, 1);
  });
});

test('activation flags remain authoritative even when saved settings enable the feature', async () => {
  await withStorage(async fixture => {
    process.env.DALAYON_RETENTION_AUTOMATION_ENABLED = '0';
    const status = await getRuntimeAutomationStatus('privacy-retention');
    assert.equal(status.effective, 'unavailable');
    const result = await saveRuntimeAutomationSettings('privacy-retention', status.settings, status.revision, owner);
    assert.equal(result.effective, 'unavailable');
    assert.equal(result.canEdit, true);
    const before = fixture.reads;
    assert.equal(await runScheduledAutomation('privacy-retention', published, async () => assert.fail()), 'disabled');
    assert.equal(fixture.reads, before);
  });
});

test('one-time claims have no future occurrence, and missing telemetry does not prevent a verified settings save', async context => {
  context.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-03T01:00:00.000Z') });
  await withStorage(async fixture => {
    const settings = { enabled: true, startAt: '2027-01-03T01:01:00.000Z', frequency: 'once' };
    const initial = await saveRuntimeAutomationSettings('privacy-retention', settings, null, owner);
    assert.equal(initial.scheduleComplete, false);
    delete process.env.CONTEXT;
    const trusted = { trustedProduction: true };
    context.mock.timers.setTime(Date.parse(settings.startAt));
    assert.equal(await runScheduledAutomation('privacy-retention', published, async () => 'sent'), 'sent');
    const completed = await getRuntimeAutomationStatus('privacy-retention', trusted);
    assert.equal(completed.scheduleComplete, true);
    assert.equal(completed.nextRun, null);
    assert.equal(completed.lastRun.count, 1);
    assert.equal(completed.workMetric.label, 'Retention reminders sent');
    fixture.unavailableKeys.add('activity/privacy-retention');
    const paused = await saveRuntimeAutomationSettings('privacy-retention', { ...settings, enabled: false }, completed.revision, owner, trusted);
    assert.equal(paused.effective, 'off');
    assert.equal(paused.historyAvailable, false);
    assert.equal(paused.canEdit, true);
    assert.notEqual(paused.revision, completed.revision);
  });
});

test('effect totals count measured Gmail writes and accepted Klaviyo requests, including compatibility with previous count-free history', async context => {
  context.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-03T01:00:00.000Z') });
  await withStorage(async fixture => {
    process.env.GMAIL_CONTACT_READ_REFRESH_TOKEN = 'fixture-read';
    fixture.entries.set('activity/gmail-sync', { etag: '"old"', body: JSON.stringify({ version: 1, runs: [], days: [
      { day: '2027-01-02', runs: 1, success: 1, failed: 0, skipped: 0, waiting: 0, unknown: 0, durationMs: 10 },
      { day: '2027-01-03', runs: 1, success: 1, failed: 0, skipped: 0, waiting: 0, unknown: 0, durationMs: 10 },
    ] }) });
    assert.equal(await runScheduledAutomation('gmail-sync', published, async () => ({ outcome: 'synced', count: 3 })), 'synced');
    const gmail = await getRuntimeAutomationStatus('gmail-sync');
    assert.equal(gmail.lastRun.count, 3);
    assert.equal(gmail.days[0].workCount, undefined);
    assert.equal(gmail.days[1].runs, 2);
    assert.equal(gmail.days[1].workCount, 3);
    assert.equal(gmail.days[1].workCountRuns, 1);
    assert.equal(await runRuntimeEvent('newsletter-forwarding', published, async () => 'requested'), 'requested');
    assert.equal(await runRuntimeEvent('newsletter-forwarding', published, async () => 'pending'), 'pending');
    const newsletter = await getRuntimeAutomationStatus('newsletter-forwarding');
    assert.equal(newsletter.days[0].workCount, 1);
    assert.equal(newsletter.days[0].workCountRuns, 2);
    assert.match(newsletter.workMetric.label, /confirmation requests accepted/);
  });
});
