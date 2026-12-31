import { randomUUID } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { latestScheduledOccurrence, nextScheduledOccurrence, parseAutomationSchedule } from '../../scripts/automation-schedule.mjs';

const minute = 60_000;
const day = 24 * 60 * minute;
const epoch = '2026-01-01T';
const scheduled = (time, frequency, intervalMinutes) => ({ enabled: true, startAt: `${epoch}${time}:00.000Z`, frequency, ...(intervalMinutes ? { intervalMinutes } : {}) });
const event = { enabled: true, startAt: null, frequency: 'once' };
const definitions = {
  'privacy-retention': { settings: scheduled('00:00', 'daily'), flag: 'DALAYON_RETENTION_AUTOMATION_ENABLED', metric: { label: 'Retention reminders sent', source: 'Verified retention notification result' } },
  'system-update-reminders': { settings: scheduled('01:30', 'daily'), flag: 'DALAYON_SYSTEM_UPDATE_NOTIFICATIONS_ENABLED', metric: { label: 'System review reminders sent', source: 'Verified owner notification result' } },
  'gmail-sync': { settings: scheduled('00:00', 'custom', 1), gmail: 'read', metric: { label: 'Inquiry conversation previews synchronized', source: 'Completed linked Gmail thread snapshot writes' } },
  'inquiry-notifications': { settings: event, flag: 'DALAYON_BRANDED_INQUIRY_NOTIFICATIONS_ENABLED', metric: { label: 'Inquiry alerts sent', source: 'Verified owner notification result' } },
  'booking-notifications': { settings: event, flag: 'DALAYON_BRANDED_BOOKING_NOTIFICATIONS_ENABLED', metric: { label: 'Booking alerts sent', source: 'Verified owner notification result' } },
  'newsletter-notifications': { settings: event, flag: 'DALAYON_BRANDED_NEWSLETTER_NOTIFICATIONS_ENABLED', metric: { label: 'Subscriber alerts sent', source: 'Verified owner notification result' } },
  'newsletter-forwarding': { settings: event, protected: true, metric: { label: 'Subscription confirmation requests accepted', source: 'Verified accepted Klaviyo subscription request; confirmation remains separate' } },
};

export const runtimeAutomationIds = Object.freeze(Object.keys(definitions));
const outcomes = ['success', 'failed', 'skipped', 'waiting', 'unknown'];
const reasons = {
  sent: 'Owner notification sent.', duplicate: 'Previously processed delivery; duplicate suppressed.',
  'not-needed': 'Check completed; no notification needed.', 'no-alerts': 'Check completed; no new alerts found.',
  busy: 'Another execution is already processing.', disabled: 'Automation activation is unavailable.',
  paused: 'Paused by owner.', failed: 'Execution failed; review the provider or application status.',
  rejected: 'Delivery was rejected; review the application connection.', unknown: 'Delivery outcome could not be verified.',
  'delivery-unknown': 'Delivery outcome could not be verified.', ignored: 'Event did not require an action.',
  synced: 'Gmail synchronization completed.', 'no-changes': 'Gmail checked; no linked changes required synchronization.',
  unavailable: 'Required connection settings are unavailable.', requested: 'Subscription confirmation request accepted by Klaviyo.',
  pending: 'Subscription confirmation is pending.', subscribed: 'Contact already has confirmed list membership.',
  registered: 'Contact is already registered; confirmed consent has not been established.',
  processing: 'The subscription request is already processing.',
};

function definition(id) {
  if (!Object.hasOwn(definitions, id)) throw new Error('Unknown runtime automation.');
  return definitions[id];
}

export function validateRuntimeAutomationSettings(id, value) {
  const feature = definition(id);
  if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.enabled !== 'boolean'
    || Object.keys(value).some(key => !['enabled', 'startAt', 'frequency', 'intervalMinutes'].includes(key))) throw new Error('Invalid automation settings.');
  if (feature.protected && value.enabled === false) throw new Error('This submission forwarding action is required.');
  if (!feature.settings.startAt) {
    if (value.startAt !== null || value.frequency !== 'once' || value.intervalMinutes !== undefined) throw new Error('This automation is triggered by verified events.');
    return { enabled: value.enabled, startAt: null, frequency: 'once' };
  }
  const schedule = parseAutomationSchedule(value, 1);
  if (!schedule?.startAt || !/:00\.000Z$/.test(schedule.startAt)) throw new Error('Invalid automation schedule.');
  const year = new Date(schedule.startAt).getUTCFullYear();
  if (year < 2020 || year > 2100) throw new Error('Invalid automation start date.');
  return schedule;
}

function canAccessRuntimeStorage(trustedProduction = false) {
  // Netlify's build-only CONTEXT variable may be absent in Functions.
  // Require an explicit production context or trusted deploy/build evidence.
  const context = process.env.CONTEXT;
  return (context === 'production' || !context && trustedProduction) && process.env.NETLIFY_DEV !== 'true'
    && process.env.PUBLIC_DALAYON_UPDATE_PREVIEW !== '1';
}

export function runtimePublishedProduction(context) {
  return context?.deploy?.context === 'production' && context.deploy.published === true && canAccessRuntimeStorage(true);
}

function activation(id) {
  const feature = definition(id);
  if (feature.flag && process.env[feature.flag] !== '1') return 'Production activation flag is disabled.';
  if (id === 'gmail-sync') {
    if (!process.env.GMAIL_CONTACT_CLIENT_ID || !(process.env.GMAIL_CONTACT_READ_CLIENT_SECRET || process.env.GMAIL_CONTACT_CLIENT_SECRET)
      || !process.env.GMAIL_CONTACT_READ_REFRESH_TOKEN) return 'Gmail read connection is unavailable.';
  }
  if (id === 'booking-notifications' && (!process.env.CALCOM_EVENT_TYPE_ID || !process.env.CALCOM_BOOKING_WEBHOOK_SECRET)) return 'Cal.com notification configuration is unavailable.';
  if (['newsletter-notifications', 'newsletter-forwarding'].includes(id) && (!process.env.KLAVIYO_LIST_ID || !process.env.KLAVIYO_PRIVATE_API_KEY)) return 'Klaviyo connection is unavailable.';
  if (id === 'newsletter-notifications' && !process.env.DALAYON_KLAVIYO_WEBHOOK_SECRET) return 'Klaviyo webhook configuration is unavailable.';
  if (feature.flag && (!process.env.GMAIL_CONTACT_CLIENT_ID || !process.env.GMAIL_CONTACT_CLIENT_SECRET || !process.env.GMAIL_CONTACT_REFRESH_TOKEN)) return 'Gmail send connection is unavailable.';
}

function store() {
  return getStore({ name: 'dalayon-automation-runtime', consistency: 'strong' });
}

async function bounded(operation, milliseconds = 2_500) {
  let timer;
  try {
    return await Promise.race([operation(), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Automation storage is unavailable.')), milliseconds);
    })]);
  } finally { clearTimeout(timer); }
}

async function read(storage, key) {
  const entry = await bounded(() => storage.getWithMetadata(key, { type: 'json' }));
  if (!entry) return undefined;
  if (!entry.etag || !entry.data || typeof entry.data !== 'object') throw new Error('Automation storage version is unavailable.');
  return entry;
}

function write(storage, key, value, etag) {
  return bounded(() => storage.setJSON(key, value, etag ? { onlyIfMatch: etag } : { onlyIfNew: true }));
}

async function readConfig(storage, id) {
  const entry = await read(storage, `settings/${id}`);
  const data = entry?.data;
  if (!data) return { settings: { ...definition(id).settings }, revision: null, changes: [] };
  if (data.version !== 1 || typeof data.revision !== 'string' || !Number.isFinite(Date.parse(data.updatedAt)) || !Array.isArray(data.changes)) throw new Error('Stored automation configuration is invalid.');
  return { ...data, settings: validateRuntimeAutomationSettings(id, data.settings), etag: entry.etag };
}

function blankActivity() { return { version: 1, days: [], runs: [] }; }

async function readActivity(storage, id) {
  const value = (await read(storage, `activity/${id}`))?.data;
  if (!value) return blankActivity();
  if (value.version !== 1 || !Array.isArray(value.days) || !Array.isArray(value.runs)) throw new Error('Stored automation activity is invalid.');
  return value;
}

function nextRun(settings, configuredAt, claim, now) {
  const latest = latestScheduledOccurrence(settings, now);
  const hasPending = latest && Date.parse(latest) >= (configuredAt ? Math.floor(Date.parse(configuredAt) / minute) * minute : now - 2 * minute)
    && claim?.slot !== latest;
  return hasPending ? latest : nextScheduledOccurrence(settings, now, latest ?? null);
}

function describe(id, config, activity, claim, available, historyAvailable = available, claimAvailable = available) {
  const activationNotice = available ? activation(id) : 'Live execution settings and history are unavailable in this environment.';
  const scheduleComplete = Boolean(claimAvailable && config.settings.frequency === 'once' && config.settings.startAt && claim?.slot === config.settings.startAt);
  const notice = activationNotice ?? (!claimAvailable ? 'The latest schedule checkpoint is unavailable.' :
    !historyAvailable ? 'Some execution history is unavailable.' : scheduleComplete ? 'The one-time occurrence was claimed. Review its recorded outcome.' : undefined);
  return {
    id, settings: config.settings, revision: config.revision, changes: config.changes,
    updatedAt: config.updatedAt ?? null, updatedBy: config.updatedBy ?? null,
    nextRun: claimAvailable ? nextRun(config.settings, config.updatedAt, claim, Date.now()) : null,
    lastRun: activity.runs[0] ?? null, runs: activity.runs, days: activity.days,
    historyAvailable, claimAvailable, scheduleComplete, workMetric: definition(id).metric,
    effective: !available ? 'unavailable' : !config.settings.enabled ? 'off' : activationNotice ? 'unavailable' : 'on', notice,
    canEdit: available && !definition(id).protected, canRun: false,
  };
}

export async function getRuntimeAutomationStatus(id, { readStorage = true, trustedProduction = false } = {}) {
  const initial = { settings: { ...definition(id).settings }, revision: null, changes: [] };
  if (!readStorage || !canAccessRuntimeStorage(trustedProduction)) return describe(id, initial, blankActivity(), undefined, false);
  try {
    const storage = store();
    const [config, activity, claim] = await Promise.allSettled([readConfig(storage, id), readActivity(storage, id), read(storage, `claim/${id}`)]);
    if (config.status !== 'fulfilled') return describe(id, initial, activity.status === 'fulfilled' ? activity.value : blankActivity(), undefined, false,
      activity.status === 'fulfilled', false);
    return describe(id, config.value, activity.status === 'fulfilled' ? activity.value : blankActivity(),
      claim.status === 'fulfilled' ? claim.value?.data : undefined, true, activity.status === 'fulfilled', claim.status === 'fulfilled');
  } catch {
    return describe(id, initial, blankActivity(), undefined, false);
  }
}

export async function saveRuntimeAutomationSettings(id, value, expectedRevision, actor, { trustedProduction = false } = {}) {
  if (!canAccessRuntimeStorage(trustedProduction) || definition(id).protected) throw new Error('Automation settings are unavailable in this environment.');
  if (typeof actor !== 'string' || !actor.trim() || actor.length > 160) throw new Error('Verified automation owner is required.');
  const settings = validateRuntimeAutomationSettings(id, value);
  const storage = store();
  const current = await readConfig(storage, id);
  if (expectedRevision !== current.revision) throw new Error('Automation settings changed; refresh before saving.');
  const timestamp = new Date().toISOString();
  if (settings.enabled && settings.frequency === 'once' && settings.startAt && Date.parse(settings.startAt) < Math.floor(Date.now() / minute) * minute) {
    throw new Error('Choose a future date for a one-time automation.');
  }
  const updated = { version: 1, revision: randomUUID(), updatedAt: timestamp, updatedBy: actor, settings,
    changes: [{ at: timestamp, actor, previous: current.settings, settings }, ...current.changes].slice(0, 30) };
  const saved = await write(storage, `settings/${id}`, updated, current.etag);
  if (!saved.modified) throw new Error('Automation settings changed; refresh before saving.');
  const verified = await getRuntimeAutomationStatus(id, { trustedProduction });
  if (!verified.revision || verified.revision !== updated.revision) throw new Error('Automation settings changed or could not be verified; refresh before saving.');
  return verified;
}

function result(id, code) {
  if (id === 'newsletter-forwarding' && code === 'unavailable') return { outcome: 'skipped', reason: 'The existing subscriber consent or suppression status prevents a new confirmation request.' };
  let outcome = 'failed';
  if (['sent', 'not-needed', 'no-alerts', 'synced', 'no-changes', 'requested', 'subscribed', 'registered'].includes(code)) outcome = 'success';
  if (['ignored', 'duplicate', 'disabled', 'paused'].includes(code)) outcome = 'skipped';
  if (['busy', 'pending', 'processing'].includes(code)) outcome = 'waiting';
  if (['unknown', 'delivery-unknown'].includes(code)) outcome = 'unknown';
  return { outcome, reason: reasons[code] ?? reasons.failed };
}

function measuredEffect(id, code, suppliedCount) {
  if (id === 'gmail-sync') {
    if (code === 'synced' && Number.isSafeInteger(suppliedCount) && suppliedCount >= 0) return suppliedCount;
    if (code === 'no-changes' || code === 'paused') return 0;
    return undefined;
  }
  if (id === 'newsletter-forwarding') {
    if (code === 'requested') return 1;
    if (['pending', 'subscribed', 'registered', 'processing', 'ignored', 'unavailable'].includes(code)) return 0;
    return undefined;
  }
  if (code === 'sent') return 1;
  if (['not-needed', 'no-alerts', 'duplicate', 'ignored', 'paused', 'rejected'].includes(code)) return 0;
}

async function record(storage, id, code, startedAt, trigger, suppliedCount) {
  const finishedAt = Date.now();
  const { outcome, reason } = result(id, code);
  const count = measuredEffect(id, code, suppliedCount);
  const run = { id: randomUUID(), featureId: id, trigger, outcome, reason, startedAt: new Date(startedAt).toISOString(),
    finishedAt: new Date(finishedAt).toISOString(), durationMs: Math.max(0, finishedAt - startedAt), ...(count !== undefined ? { count } : {}) };
  const date = new Date(startedAt + 8 * 60 * minute).toISOString().slice(0, 10);
  const earliest = new Date(finishedAt + 8 * 60 * minute - 89 * day).toISOString().slice(0, 10);
  // Update only sanitized counts and a bounded history. No event identifiers,
  // addresses, message content, provider payloads or credentials are stored.
  for (let attempt = 0; attempt < 6; attempt++) {
    const entry = await read(storage, `activity/${id}`);
    const state = entry?.data ?? blankActivity();
    if (state.version !== 1 || !Array.isArray(state.days) || !Array.isArray(state.runs)) throw new Error('Stored automation activity is invalid.');
    const days = state.days.filter(item => item.day >= earliest);
    let today = days.find(item => item.day === date);
    if (!today) {
      today = { day: date, runs: 0, durationMs: 0, ...Object.fromEntries(outcomes.map(key => [key, 0])) };
      days.push(today);
    }
    today[outcome]++;
    today.runs++;
    today.durationMs += run.durationMs;
    if (count !== undefined) {
      today.workCount = (today.workCount ?? 0) + count;
      today.workCountRuns = (today.workCountRuns ?? 0) + 1;
    }
    const runs = [run, ...state.runs].filter(item => Date.parse(item.startedAt) > finishedAt - 90 * day)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 100);
    const saved = await write(storage, `activity/${id}`, { version: 1, days: days.sort((a, b) => a.day.localeCompare(b.day)), runs }, entry?.etag);
    if (saved.modified) return;
  }
  throw new Error('Automation activity could not be recorded.');
}

async function recordSafely(storage, id, code, startedAt, trigger, count) {
  try { await bounded(() => record(storage, id, code, startedAt, trigger, count), 2_500); }
  catch { console.warn('Automation activity could not be recorded.'); }
}

/** Scheduled functions poll at minute resolution and claim the due occurrence before any provider access. */
export async function runScheduledAutomation(id, context, execute) {
  const deadline = performance.now() + 25_000;
  if (!runtimePublishedProduction(context)) return 'disabled';
  const feature = definition(id);
  if (!feature.settings.startAt) throw new Error('Event-triggered automation cannot be polled.');
  if (feature.flag && process.env[feature.flag] !== '1' || id === 'gmail-sync' && activation(id)) return 'disabled';
  const storage = store();
  const config = await readConfig(storage, id);
  if (!config.settings.enabled) return 'disabled';
  const now = Date.now();
  const slot = latestScheduledOccurrence(config.settings, now);
  if (!slot || Date.parse(slot) < (config.updatedAt ? Math.floor(Date.parse(config.updatedAt) / minute) * minute : now - 2 * minute)) return 'not-due';
  const current = await read(storage, `claim/${id}`);
  if (current?.data.slot === slot || (current?.data.until && Date.parse(current.data.until) > now)) return 'not-due';
  const claim = await write(storage, `claim/${id}`, { slot, until: new Date(now + 2 * minute).toISOString(), revision: config.revision }, current?.etag);
  if (!claim.modified || !claim.etag) return 'not-due';
  const startedAt = Date.now();
  let code = 'failed';
  let count;
  try {
    const fresh = await readConfig(storage, id);
    if (fresh.revision !== config.revision || !fresh.settings.enabled) code = 'paused';
    else if (deadline > performance.now()) {
      const executed = await execute(Math.floor(deadline - performance.now()));
      if (typeof executed === 'string') code = executed;
      else ({ outcome: code, count } = executed);
    }
    return code;
  } finally {
    await recordSafely(storage, id, code, startedAt, 'schedule', count);
    // Keep the occurrence claim even after failure to avoid a duplicate send.
    await write(storage, `claim/${id}`, { slot, revision: config.revision }, claim.etag).catch(() => undefined);
  }
}

/** Call only after the provider event has been authenticated and scoped. */
export async function runRuntimeEvent(id, context, execute, pausedResult = 'ignored') {
  const feature = definition(id);
  if (!runtimePublishedProduction(context)) return pausedResult;
  let storage;
  try { storage = store(); }
  catch (error) {
    if (feature.protected) return execute();
    throw error;
  }
  const startedAt = Date.now();
  let code = 'failed';
  try {
    if (!feature.protected && !(await readConfig(storage, id)).settings.enabled) {
      code = 'paused';
      return pausedResult;
    }
    code = await execute();
    return code;
  } finally {
    await recordSafely(storage, id, code, startedAt, 'event');
  }
}
