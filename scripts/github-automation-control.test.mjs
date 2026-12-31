import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAutomationSchedule, latestScheduledOccurrence, nextScheduledOccurrence } from './automation-schedule.mjs';
import { applyAutomationRequest, automationGate, authorizedManagedDispatch, cloudCompletionEmailEnabled, managedAutomationRunTitle, parseStoredAutomationState, runDueAutomations, pendingOccurrence } from './github-automation-control.mjs';

const at = value => new Date(value).getTime();
const revision = '02fee4da-8d49-43bb-b624-264dea80d38f';
const dispatchId = '11fee4da-8d49-43bb-b624-264dea80d38f';
const manualId = '22fee4da-8d49-43bb-b624-264dea80d38f';
const schedule = { enabled: true, startAt: '2027-01-02T00:00:00.000Z', frequency: 'once' };
const fresh = () => ({ head: null, blob: null, data: { version: 1, settings: {}, requests: [] } });
const input = { automation: 'cloud-updates', operation: 'save', requestId: revision, expectedRevision: 'default', settings: schedule };
const bot = { GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_ACTOR: 'github-actions[bot]', GITHUB_TRIGGERING_ACTOR: 'github-actions[bot]' };
const persist = async () => {};

test('normalizes safe schedules and rejects malformed dates and custom intervals', () => {
  assert.deepEqual(parseAutomationSchedule({ ...schedule, startAt: '2027-01-02T00:00:00Z' }), schedule);
  assert.equal(parseAutomationSchedule({ ...schedule, startAt: '2027-02-31T00:00:00Z' }), null);
  assert.equal(parseAutomationSchedule({ ...schedule, frequency: 'custom', intervalMinutes: 1 }), null);
  assert.equal(parseAutomationSchedule({ ...schedule, frequency: 'custom', intervalMinutes: 1 }, 1)?.intervalMinutes, 1);
  assert.equal(parseAutomationSchedule({ ...schedule, arbitrary: true }), null);
});

test('monthly schedule preserves the local Philippine day and time across short months', () => {
  const monthly = { ...schedule, startAt: '2027-01-30T18:30:00.000Z', frequency: 'monthly' };
  assert.equal(latestScheduledOccurrence(monthly, at('2027-02-27T19:00:00Z')), '2027-02-27T18:30:00.000Z');
  assert.equal(nextScheduledOccurrence(monthly, at('2027-02-27T19:00:00Z'), '2027-02-27T18:30:00.000Z'), '2027-03-30T18:30:00.000Z');
});

test('one-time occurrence is due once and an elapsed recurring window is not backfilled', () => {
  assert.equal(nextScheduledOccurrence(schedule, at('2027-01-03T00:00:00Z')), schedule.startAt);
  assert.equal(nextScheduledOccurrence(schedule, at('2027-01-03T00:00:00Z'), schedule.startAt), null);
  const custom = { ...schedule, frequency: 'custom', intervalMinutes: 30 };
  assert.equal(latestScheduledOccurrence(custom, at('2027-01-03T06:37:00Z')), '2027-01-03T06:30:00.000Z');
  assert.equal(nextScheduledOccurrence(custom, at('2027-01-03T06:37:00Z'), '2027-01-03T06:30:00.000Z'), '2027-01-03T07:00:00.000Z');
  const newlySaved = { ...custom, updatedAt: '2027-01-03T06:37:00.000Z' };
  assert.equal(pendingOccurrence(newlySaved, at('2027-01-03T06:40:00Z')), null);
  assert.equal(pendingOccurrence(newlySaved, at('2027-01-03T07:01:00Z')), '2027-01-03T07:00:00.000Z');
});

test('inherited native schedule and manual actions stay available; explicit date suppresses native wake-ups', () => {
  assert.equal(automationGate(undefined, 'schedule', null), true);
  assert.equal(automationGate({ ...schedule, enabled: false }, 'workflow_dispatch', null), true);
  assert.equal(automationGate({ ...schedule, enabled: false }, 'workflow_run', null), false);
  assert.equal(automationGate(schedule, 'schedule', null, at('2027-01-03T00:00:00Z')), false);
  assert.equal(automationGate(schedule, 'push', null, at('2027-01-03T00:00:00Z')), true);
  assert.equal(automationGate({ ...schedule, startAt: null }, 'schedule', null), true);
});

test('settings save requires exact revision, future one-time date and canonical state', async () => {
  const state = fresh();
  await assert.rejects(applyAutomationRequest({}, state, input, 'main', at('2027-01-03T00:00:00Z'), persist), /future date/);
  assert.equal(await applyAutomationRequest({}, state, input, 'main', at('2027-01-01T00:00:00Z'), persist), 'saved');
  assert.equal(state.data.settings['cloud-updates'].revision, revision);
  assert.equal(await applyAutomationRequest({}, state, input, 'main', at('2027-01-03T00:00:00Z'), persist), 'saved');
  assert.ok(parseStoredAutomationState(state.data));
  await assert.rejects(applyAutomationRequest({}, state, { ...input, requestId: manualId }, 'main', at('2027-01-01T00:00:00Z'), persist), /changed/);
  assert.equal(parseStoredAutomationState({ ...state.data, settings: { 'security-audit': state.data.settings['cloud-updates'] } }), null);
});

test('scheduled occurrence is durably claimed before dispatch, even if provider acceptance is uncertain', async () => {
  const state = fresh();
  await applyAutomationRequest({}, state, input, 'main', at('2027-01-01T00:00:00Z'), persist);
  let saved = false, dispatches = 0;
  const api = { async request(path, { body }) {
    dispatches++;
    assert.equal(path, '/actions/workflows/owner-cloud-updates.yml/dispatches');
    assert.equal(body.inputs.automation_run, dispatchId);
    assert.equal(saved, true);
    assert.equal(authorizedManagedDispatch(state.data, 'cloud-updates', dispatchId, bot, at('2027-01-02T00:01:00Z')), true);
    throw Error('connection lost');
  } };
  const save = async () => { saved = !!state.data.settings['cloud-updates'].lastScheduledAt; };
  const now = at('2027-01-02T00:01:00Z');
  assert.deepEqual(await runDueAutomations(api, state, 'main', now, save, () => dispatchId), [
    { automation: 'cloud-updates', due: schedule.startAt, status: 'unknown' },
  ]);
  assert.deepEqual(await runDueAutomations(api, state, 'main', now + 600_000, save, () => manualId), []);
  assert.equal(dispatches, 1);
  assert.equal(authorizedManagedDispatch(state.data, 'cloud-updates', dispatchId, { ...bot, GITHUB_ACTOR: 'owner' }, now), false);
});

test('owner can deliberately run while automatic execution is paused and request retries are deduplicated', async () => {
  const state = fresh();
  await applyAutomationRequest({}, state, { ...input, settings: { ...schedule, enabled: false } }, 'main', at('2027-01-01T00:00:00Z'), persist);
  let count = 0;
  const api = { async request(path, { body }) {
    count++;
    assert.equal(path, '/actions/workflows/owner-cloud-updates.yml/dispatches');
    assert.equal(body.inputs.automation_run, manualId);
    assert.equal(authorizedManagedDispatch(state.data, 'cloud-updates', manualId, bot), true);
  } };
  const manual = { ...input, operation: 'run-now', expectedRevision: revision, requestId: manualId };
  assert.equal(await applyAutomationRequest(api, state, manual, 'main', at('2027-01-01T00:00:00Z'), persist), 'dispatched');
  assert.equal(await applyAutomationRequest(api, state, manual, 'main', at('2027-01-01T00:00:00Z'), persist), 'dispatched');
  assert.equal(count, 1);
  assert.equal(authorizedManagedDispatch(state.data, 'technology-review', manualId, bot), false);
});

test('only the exact managed run title is accepted as a renamed workflow dispatch', () => {
  const title = 'Automation run ' + revision;
  assert.equal(managedAutomationRunTitle({ event: 'workflow_dispatch', name: title, display_title: title }), true);
  assert.equal(managedAutomationRunTitle({ event: 'workflow_dispatch', name: title }), true);
  assert.equal(managedAutomationRunTitle({ event: 'workflow_dispatch', name: title, display_title: 'another run' }), false);
  assert.equal(managedAutomationRunTitle({ event: 'schedule', name: title }), false);
  assert.equal(managedAutomationRunTitle({ event: 'workflow_dispatch', name: title + ' extra' }), false);
});

test('completion-email toggle is independently saved, never scheduled or manually dispatched', async () => {
  const state = fresh(), now = at('2027-01-01T00:00:00Z');
  const toggle = { ...input, automation: 'cloud-completion-email', settings: { enabled: false, startAt: null, frequency: 'once' } };
  assert.equal(cloudCompletionEmailEnabled(state.data, { GITHUB_EVENT_NAME: 'schedule' }), true);
  await assert.rejects(applyAutomationRequest({}, state, { ...toggle, settings: { ...schedule } }, 'main', now, persist), /event-driven/);
  await assert.rejects(applyAutomationRequest({}, state, { ...toggle, operation: 'run-now' }, 'main', now, persist), /enabled or paused/);
  assert.equal(await applyAutomationRequest({}, state, toggle, 'main', now, persist), 'saved');
  assert.ok(parseStoredAutomationState(state.data));
  assert.deepEqual(await runDueAutomations({}, state, 'main', now, persist), []);
  assert.equal(cloudCompletionEmailEnabled(state.data, { GITHUB_EVENT_NAME: 'schedule' }), false);
  assert.equal(cloudCompletionEmailEnabled(state.data, { GITHUB_EVENT_NAME: 'workflow_dispatch' }), false);
  assert.equal(cloudCompletionEmailEnabled(state.data, { ...bot, AUTOMATION_RUN: dispatchId, AUTOMATION_SEND_SAMPLE: 'true' }), false);
  assert.equal(cloudCompletionEmailEnabled(state.data, { GITHUB_EVENT_NAME: 'workflow_dispatch', AUTOMATION_VERIFY_SETUP: 'true' }), true);
  assert.equal(cloudCompletionEmailEnabled(state.data, { GITHUB_EVENT_NAME: 'workflow_dispatch', AUTOMATION_SEND_SAMPLE: 'true' }), true);
  assert.equal(cloudCompletionEmailEnabled(undefined, { GITHUB_EVENT_NAME: 'workflow_dispatch' }), false);
  assert.equal(cloudCompletionEmailEnabled(undefined, { GITHUB_EVENT_NAME: 'workflow_dispatch', AUTOMATION_VERIFY_SETUP: 'true' }), true);
  assert.equal(parseStoredAutomationState({ ...state.data, settings: { 'cloud-completion-email': { ...state.data.settings['cloud-completion-email'], startAt: schedule.startAt } } }), null);
  assert.equal(await applyAutomationRequest({}, state, { ...toggle, expectedRevision: revision, requestId: manualId, settings: { ...toggle.settings, enabled: true } }, 'main', now, persist), 'saved');
  assert.equal(cloudCompletionEmailEnabled(state.data, { GITHUB_EVENT_NAME: 'schedule' }), true);
});
