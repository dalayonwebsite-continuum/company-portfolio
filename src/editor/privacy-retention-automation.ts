import { randomUUID } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { z } from 'astro/zod';
import { makeRetentionCandidate, retentionSourceLabels, type RetentionInventory, type RetentionSourceId } from '../lib/privacy-retention';
import type { PrivacyCase } from '../lib/privacy-records';
import type { RetentionAutomationStatus, RetentionReminderSummary } from '../lib/privacy-retention-automation-types';
import { planRetentionReminders } from '../lib/privacy-retention-reminders';
import { isUpdatePreview } from '../lib/update-preview';
import { contactReplyMailbox, contactReplySettings, gmailAccessToken, gmailReadScope } from './contact-reply-settings';
import { gmailMailboxUrl } from './contact-gmail-thread';
import { hostedPrivacyStore } from './privacy-record-store';
import { scanHostedRetentionInventory } from './privacy-retention-inventory';

export type { RetentionAutomationStatus } from '../lib/privacy-retention-automation-types';

const maxAlertKeys = 20_000;
const maxUnconfirmedDeliveries = 200;
const leaseDuration = 120_000;
const storeTimeout = 2_000;
const scanTimeout = 13_000;
const sendTimeout = 7_000;
const key = z.string().regex(/^(?:record|health):[a-f0-9]{64}$/);
const keys = z.array(key).max(maxAlertKeys);
const count = z.number().int().nonnegative();
const timestamp = z.iso.datetime();
const summarySchema = z.strictObject({
  checkedAt: timestamp,
  totalCandidates: count,
  totalVerification: count,
  totalCases: count,
  newCandidates: count,
  newVerification: count,
  newCases: count,
  newWarnings: count,
  registerIncomplete: z.boolean(),
  sources: z.array(z.strictObject({
    id: z.enum(['inquiries', 'bookings', 'newsletter']),
    status: z.enum(['available', 'partial', 'unavailable']),
    scanned: count,
    candidates: count,
    verification: count,
  })).max(3),
});
const statusSchema = z.strictObject({
  state: z.enum(['not-run', 'checking', 'ok', 'partial', 'failed', 'delivery-unknown']),
  notification: z.enum(['not-run', 'not-needed', 'sent', 'failed', 'unknown']),
  lastCheckedAt: timestamp.optional(),
  lastNotificationAt: timestamp.optional(),
  summary: summarySchema.optional(),
});
const deliverySchema = z.strictObject({ id: z.uuid(), attemptedAt: timestamp, keys });
const ledgerSchema = z.strictObject({
  version: z.literal(1),
  alertedKeys: keys,
  unconfirmed: z.array(deliverySchema).max(maxUnconfirmedDeliveries),
  lease: z.strictObject({ id: z.uuid(), until: timestamp }).optional(),
  status: statusSchema,
});
type Ledger = z.infer<typeof ledgerSchema>;
type StoredStatus = z.infer<typeof statusSchema>;
type PendingDelivery = z.infer<typeof deliverySchema>;
export type RetentionAutomationLedger = Ledger;
export type RetentionAutomationOutcome = 'disabled' | 'busy' | 'sent' | 'no-alerts' | 'failed' | 'delivery-unknown';
export type MailDelivery = 'sent' | 'rejected' | 'unknown';

export interface RetentionAutomationStore {
  read(): Promise<{ ledger: Ledger; etag: string } | undefined>;
  write(ledger: Ledger, etag?: string): Promise<{ modified: boolean; etag?: string }>;
}

export interface RetentionAutomationDependencies {
  store: RetentionAutomationStore;
  scan(now: Date): Promise<RetentionInventory>;
  register(): Promise<{ records: PrivacyCase[]; notice?: string }>;
  send(deliveryId: string, summary: RetentionReminderSummary, signal: AbortSignal): Promise<MailDelivery>;
  reconcile(deliveryIds: readonly string[]): Promise<Set<string>>;
  clock(): Date;
}

function initialLedger(): Ledger {
  return { version: 1, alertedKeys: [], unconfirmed: [], status: { state: 'not-run', notification: 'not-run' } };
}

function hostedAutomationStore(): RetentionAutomationStore {
  const store = getStore({ name: 'dalayon-privacy-retention-automation', consistency: 'strong' });
  const stateKey = 'ledger-v1';
  return {
    async read() {
      const entry = await store.getWithMetadata(stateKey, { type: 'json' });
      if (!entry) return undefined;
      if (!entry.etag) throw new Error('Automation state version is unavailable.');
      return { ledger: ledgerSchema.parse(entry.data), etag: entry.etag };
    },
    async write(ledger, etag) {
      return store.setJSON(stateKey, ledgerSchema.parse(ledger), etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
    },
  };
}

export function enabledForHostedRun() {
  const context = process.env.CONTEXT;
  return process.env.DALAYON_RETENTION_AUTOMATION_ENABLED === '1'
    && !import.meta.env?.DEV && !isUpdatePreview && process.env.PUBLIC_DALAYON_UPDATE_PREVIEW !== '1'
    && process.env.NETLIFY_DEV !== 'true' && (!context || context === 'production');
}

export async function bounded<T>(operation: () => Promise<T>, ms: number): Promise<T> {
  if (ms <= 0) throw new Error('Automation operation deadline exceeded.');
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation(), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Automation operation deadline exceeded.')), ms);
    })]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function unavailableInventory(now: Date): RetentionInventory {
  return {
    generatedAt: now.toISOString(), mode: 'hosted',
    sources: (Object.keys(retentionSourceLabels) as RetentionSourceId[]).map(id => ({
      id, label: retentionSourceLabels[id], status: 'unavailable', scanned: 0, candidates: [], message: 'Scan unavailable.',
    })),
  };
}

function latestTimestamp(left: string | undefined, right: string) {
  return !left || Date.parse(right) > Date.parse(left) ? right : left;
}

function messageId(deliveryId: string) {
  return `dalayon-retention-${deliveryId}@dalayon-website-continuum.netlify.app`;
}

export function formatRetentionDigest(summary: RetentionReminderSummary) {
  const lines = [
    'DALAYON retention review reminder',
    '',
    `New records due for review: ${summary.newCandidates}`,
    `New records requiring date or activity verification: ${summary.newVerification}`,
    `Newly due privacy cases: ${summary.newCases}`,
    `New incomplete-source warnings: ${summary.newWarnings}`,
    '',
    'Review the latest queue and case records in the authenticated DALAYON editor:',
    'https://dalayon-website-continuum.netlify.app/admin/index.html#/~/_cms/privacy-retention',
    '',
    'Coverage of this check:',
    ...summary.sources.map(source => `${retentionSourceLabels[source.id]}: ${source.status}. ${source.scanned} scanned; ${source.candidates} due; ${source.verification} requiring verification.`),
    ...(summary.registerIncomplete ? ['Privacy request register: incomplete. Verify the remaining records manually.'] : []),
    '',
    'These are review signals. Records, permission, activity, client obligations and holds must be checked before the owner approves any action. No records were changed or deleted by this check.',
  ];
  return lines.join('\r\n');
}

async function sendRetentionMail(deliveryId: string, subject: string, body: string, signal: AbortSignal): Promise<MailDelivery> {
  const settings = contactReplySettings();
  if (!settings || signal.aborted) return 'rejected';
  const token = await gmailAccessToken(settings, AbortSignal.any([signal, AbortSignal.timeout(3_000)])).catch(() => undefined);
  if (!token || signal.aborted) return 'rejected';
  const encodedText = Buffer.from(body, 'utf8').toString('base64').replace(/.{76}(?=.)/g, '$&\r\n');
  const raw = Buffer.from([
    `From: DALAYON <${contactReplyMailbox}>`,
    `To: ${contactReplyMailbox}`,
    `Subject: ${subject}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${messageId(deliveryId)}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '', encodedText,
  ].join('\r\n')).toString('base64url');
  const response = await fetch(gmailMailboxUrl('messages/send'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(4_000)]), redirect: 'error',
  }).catch(() => undefined);
  if (response?.ok) return 'sent';
  return response && [400, 401, 403, 404, 422, 429].includes(response.status) ? 'rejected' : 'unknown';
}

function sendDigest(deliveryId: string, summary: RetentionReminderSummary, signal: AbortSignal) {
  return sendRetentionMail(deliveryId, 'DALAYON retention records need review', formatRetentionDigest(summary), signal);
}

/** Exactly one fictional due record. Never use a live provider or the real privacy register. */
export function sampleRetentionReminder(now: Date) {
  const activity = new Date(now);
  activity.setUTCHours(0, 0, 0, 0);
  activity.setUTCDate(activity.getUTCDate() - 91);
  const candidate = makeRetentionCandidate('newsletter', 'QA-newsletter-sample-01', activity.toISOString(), now,
    'Fictional unconfirmed signup with a 90-day review period.', 'review');
  if (!candidate?.lastActivity || !candidate.reviewAt) throw new Error('Synthetic retention review date unavailable.');
  const inventory: RetentionInventory = {
    generatedAt: now.toISOString(),
    mode: 'qa',
    sources: (Object.keys(retentionSourceLabels) as RetentionSourceId[]).map(id => ({
      id, label: retentionSourceLabels[id], status: 'available', scanned: id === candidate.source ? 1 : 0,
      message: 'Fictional sample coverage only.', candidates: id === candidate.source ? [candidate] : [],
    })),
  };
  const plan = planRetentionReminders({ inventory, records: [], alertedKeys: [], now });
  return { candidate, summary: plan.summary };
}

export function formatRetentionSampleDigest(now: Date) {
  const { candidate, summary } = sampleRetentionReminder(now);
  return [
    '[TEST] Fictional retention example. No live DALAYON customer or privacy record was scanned.',
    'This is a one-time sample reminder sent to the DALAYON mailbox from the private test workspace.',
    '',
    `Sample reference: ${candidate.reference}`,
    `Sample record: Unconfirmed newsletter signup (90-day review period).`,
    `Last activity: ${candidate.lastActivity!.slice(0, 10)}`,
    `Review date: ${candidate.reviewAt!.slice(0, 10)}`,
    'Use the private editor test workspace to review the fictional example. The production link below shows the standard reminder format for launch.',
    '',
    formatRetentionDigest(summary),
  ].join('\r\n');
}

export function sendRetentionSampleDigest(deliveryId: string, now: Date, signal: AbortSignal) {
  if (!enabledForHostedRun()) return Promise.resolve('rejected' as const);
  return sendRetentionMail(deliveryId, '[TEST] DALAYON retention records need review', formatRetentionSampleDigest(now), signal);
}

// Gmail send has no idempotency key. A durable Message-ID claim is made before every send.
// When a response is lost, only a positive match in the authenticated Sent mailbox confirms it.
async function reconcileDigest(deliveryIds: readonly string[]): Promise<Set<string>> {
  const found = new Set<string>();
  if (!deliveryIds.length) return found;
  const settings = contactReplySettings(gmailReadScope);
  if (!settings) return found;
  const signal = AbortSignal.timeout(5_000);
  const token = await gmailAccessToken(settings, signal).catch(() => undefined);
  if (!token) return found;
  await Promise.all(deliveryIds.map(async id => {
    const url = gmailMailboxUrl('messages');
    url.searchParams.set('q', `rfc822msgid:${messageId(id)}`);
    url.searchParams.set('labelIds', 'SENT');
    url.searchParams.set('maxResults', '1');
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal }).catch(() => undefined);
    if (!response?.ok) return;
    const result = z.object({ messages: z.array(z.object({ id: z.string().min(1) })).optional() }).safeParse(await response.json().catch(() => undefined));
    if (result.success && result.data.messages?.length) found.add(id);
  }));
  return found;
}

function stateAndNotification(summary: RetentionReminderSummary, unconfirmed: PendingDelivery[], result: MailDelivery | 'not-needed'): Pick<StoredStatus, 'state' | 'notification'> {
  if (unconfirmed.length) return { state: 'delivery-unknown', notification: 'unknown' };
  if (result === 'rejected') return { state: 'failed', notification: 'failed' };
  const partial = summary.registerIncomplete || summary.sources.some(source => source.status !== 'available');
  return { state: partial ? 'partial' : 'ok', notification: result === 'sent' ? 'sent' : 'not-needed' };
}

/** Shared implementation for the scheduled handler and isolated tests. No provider or case write API is used. */
export async function runRetentionAutomationWithDependencies(enabled: boolean, deps: RetentionAutomationDependencies, budgetMs = 27_000): Promise<{ outcome: RetentionAutomationOutcome }> {
  if (!enabled) return { outcome: 'disabled' };
  // The scheduled function has a 30-second limit. Every network/storage call is bounded,
  // and the send leaves time to persist its final result before the worker's own deadline.
  const deadline = performance.now() + budgetMs;
  const remaining = () => Math.max(0, Math.floor(deadline - performance.now()));
  const allowance = (limit: number, reserve = 0) => Math.max(0, Math.min(limit, remaining() - reserve));
  const now = deps.clock();
  let entry: Awaited<ReturnType<RetentionAutomationStore['read']>>;
  try {
    entry = await bounded(() => deps.store.read(), allowance(storeTimeout));
  } catch {
    // A failed state read must never be mistaken for an empty notification history.
    return { outcome: 'failed' };
  }
  let ledger = entry?.ledger ?? initialLedger();
  if (ledger.lease && Date.parse(ledger.lease.until) > now.valueOf()) return { outcome: 'busy' };
  let etag = entry?.etag;
  async function checkpoint(next: Ledger) {
    const result = await bounded(() => deps.store.write(next, etag), allowance(storeTimeout));
    if (!result.modified || !result.etag) return false;
    ledger = next;
    etag = result.etag;
    return true;
  }
  try {
    if (!await checkpoint({ ...ledger, lease: { id: randomUUID(), until: new Date(now.valueOf() + leaseDuration).toISOString() },
      status: { ...ledger.status, state: 'checking' } })) return { outcome: 'busy' };
  } catch {
    return { outcome: 'failed' };
  }

  try {
    // The provider scan, register read and recovery check all run concurrently. Pending provider
    // reads may finish after their deadlines, but they never receive access to mutation APIs.
    const checking = ledger.unconfirmed.slice(0, 4);
    const [inventory, register, confirmed] = await Promise.all([
      bounded(() => deps.scan(now), allowance(scanTimeout)).catch(() => unavailableInventory(now)),
      bounded(() => deps.register(), allowance(scanTimeout)).catch(() => ({ records: [], notice: 'Privacy register unavailable.' })),
      bounded(() => deps.reconcile(checking.map(delivery => delivery.id)), allowance(6_000)).catch(() => new Set<string>()),
    ]);
    if (inventory.mode !== 'hosted') throw new Error('Production scan did not return hosted records.');
    const acknowledged = new Set(ledger.alertedKeys);
    let lastNotificationAt = ledger.status.lastNotificationAt;
    for (const delivery of ledger.unconfirmed) {
      if (!confirmed.has(delivery.id)) continue;
      delivery.keys.forEach(alertKey => acknowledged.add(alertKey));
      lastNotificationAt = latestTimestamp(lastNotificationAt, delivery.attemptedAt);
    }
    // Rotate the checked group to the back. Even if an older Message-ID remains unknown,
    // later attempts will get an opportunity to reconcile on subsequent runs.
    let unconfirmed = [...ledger.unconfirmed.slice(checking.length), ...checking].filter(delivery => !confirmed.has(delivery.id));
    const previousKeys = new Set([...acknowledged, ...unconfirmed.flatMap(delivery => delivery.keys)]);
    const plan = planRetentionReminders({ inventory, records: register.records, alertedKeys: [...previousKeys], now, registerNotice: register.notice });
    if (plan.nextAlertedKeys.length > maxAlertKeys) throw new Error('Automation alert ledger capacity reached.');
    const activeKeys = new Set(plan.nextAlertedKeys);
    // A clearly recovered source closes its previous health episode. Record keys are retained
    // even when a later scan is unavailable or incomplete, so unchanged dates never re-alert.
    let alertedKeys = [...acknowledged].filter(alertKey => activeKeys.has(alertKey));
    unconfirmed = unconfirmed.map(delivery => ({ ...delivery, keys: delivery.keys.filter(alertKey => activeKeys.has(alertKey)) })).filter(delivery => delivery.keys.length);
    let status: StoredStatus = { ...ledger.status, lastCheckedAt: plan.summary.checkedAt, lastNotificationAt, summary: plan.summary };

    if (!plan.hasAlerts) {
      status = { ...status, ...stateAndNotification(plan.summary, unconfirmed, 'not-needed') };
      if (!await checkpoint({ ...ledger, alertedKeys, unconfirmed, status, lease: undefined })) return { outcome: 'failed' };
      return { outcome: unconfirmed.length ? 'delivery-unknown' : 'no-alerts' };
    }
    if (unconfirmed.length >= maxUnconfirmedDeliveries) throw new Error('Too many unconfirmed notifications.');
    if (remaining() < 5_000 + 2 * storeTimeout) {
      // A scan near its deadline can still report a status without claiming or sending a
      // digest. The unalerted keys remain eligible for the next scheduled check.
      status = { ...status, ...stateAndNotification(plan.summary, unconfirmed, 'rejected') };
      await checkpoint({ ...ledger, alertedKeys, unconfirmed, status, lease: undefined });
      return { outcome: unconfirmed.length ? 'delivery-unknown' : 'failed' };
    }

    const delivery = { id: randomUUID(), attemptedAt: deps.clock().toISOString(), keys: plan.keys };
    unconfirmed = [...unconfirmed, delivery];
    // Commit the send claim before calling Gmail. If the process exits, the next run uses the
    // Message-ID to reconcile the attempted send, and never resends the possible-delivered keys.
    if (!await checkpoint({ ...ledger, alertedKeys, unconfirmed, status: { ...status, state: 'checking', notification: 'unknown' } })) {
      return { outcome: 'failed' };
    }
    const deliveryBudget = allowance(sendTimeout, storeTimeout);
    const result = deliveryBudget < 3_000 ? 'rejected' : await bounded(
      () => deps.send(delivery.id, plan.summary, AbortSignal.timeout(deliveryBudget)), deliveryBudget,
    ).catch(() => 'unknown' as const);
    if (result === 'sent') {
      alertedKeys = [...new Set([...alertedKeys, ...delivery.keys])];
      lastNotificationAt = deps.clock().toISOString();
    }
    if (result !== 'unknown') unconfirmed = unconfirmed.filter(item => item.id !== delivery.id);
    status = { ...status, lastNotificationAt, ...stateAndNotification(plan.summary, unconfirmed, result) };
    if (!await checkpoint({ ...ledger, alertedKeys, unconfirmed, status, lease: undefined })) return { outcome: 'delivery-unknown' };
    return { outcome: unconfirmed.length ? 'delivery-unknown' : result === 'sent' ? 'sent' : 'failed' };
  } catch {
    const unknown = ledger.unconfirmed.length > 0;
    await checkpoint({ ...ledger, lease: undefined, status: { ...ledger.status,
      state: unknown ? 'delivery-unknown' : 'failed', notification: unknown ? 'unknown' : 'failed' } }).catch(() => false);
    return { outcome: unknown ? 'delivery-unknown' : 'failed' };
  }
}

/** The production scheduler alone invokes the read-only automation and count-only mailbox notification. */
export async function runRetentionAutomation(): Promise<{ outcome: RetentionAutomationOutcome }> {
  if (!enabledForHostedRun()) return { outcome: 'disabled' };
  try {
    return await runRetentionAutomationWithDependencies(true, {
      store: hostedAutomationStore(),
      scan: scanHostedRetentionInventory,
      register: () => hostedPrivacyStore(false).list(),
      send: sendDigest,
      reconcile: reconcileDigest,
      clock: () => new Date(),
    });
  } catch {
    return { outcome: 'failed' };
  }
}

export async function getRetentionAutomationStatus(): Promise<RetentionAutomationStatus> {
  const enabled = enabledForHostedRun();
  const senderConfigured = Boolean(contactReplySettings());
  // A disabled preview never opens the production notification ledger.
  if (!enabled) return { enabled, senderConfigured, configured: false, ...initialLedger().status };
  const entry = await bounded(() => hostedAutomationStore().read(), storeTimeout);
  const ledger = entry?.ledger ?? initialLedger();
  let status = ledger.status;
  if (ledger.lease && Date.parse(ledger.lease.until) <= Date.now()) {
    status = ledger.unconfirmed.length ? { ...status, state: 'delivery-unknown', notification: 'unknown' }
      : { ...status, state: 'failed', notification: 'failed' };
  }
  return { enabled, senderConfigured, configured: enabled && senderConfigured, ...status };
}
