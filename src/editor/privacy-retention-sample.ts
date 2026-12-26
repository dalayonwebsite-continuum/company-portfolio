import { randomUUID } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { z } from 'astro/zod';
import type { RetentionSampleStatus } from '../lib/privacy-retention-automation-types';
import { contactReplySettings } from './contact-reply-settings';
import { bounded, enabledForHostedRun, sendRetentionSampleDigest, type MailDelivery } from './privacy-retention-automation';

const rateLimitMs = 24 * 60 * 60 * 1000;
const sendingTimeoutMs = 30_000;
const storeTimeoutMs = 2_000;
const deliveryTimeoutMs = 7_000;
const attemptSchema = z.strictObject({
  version: z.literal(1),
  id: z.uuid(),
  attemptedAt: z.iso.datetime(),
  state: z.enum(['sending', 'sent', 'failed', 'unknown']),
});
type Attempt = z.infer<typeof attemptSchema>;

export interface RetentionSampleDependencies {
  configured: boolean;
  clock(): Date;
  store: {
    read(): Promise<{ attempt: Attempt; etag: string } | undefined>;
    write(attempt: Attempt, etag?: string): Promise<{ modified: boolean; etag?: string }>;
  };
  send(id: string, now: Date, signal: AbortSignal): Promise<MailDelivery>;
}

function sampleStore(): RetentionSampleDependencies['store'] {
  // The sample journal is physically separate from the actual automation ledger and records.
  const store = getStore({ name: 'dalayon-privacy-retention-sample', consistency: 'strong' });
  // The branded template has its own sample journal. Preserve the completed plain-text test in v1.
  const key = 'one-sample-branded-v2';
  return {
    async read() {
      const entry = await store.getWithMetadata(key, { type: 'json' });
      if (!entry) return undefined;
      if (!entry.etag) throw new Error('Sample attempt version unavailable.');
      return { attempt: attemptSchema.parse(entry.data), etag: entry.etag };
    },
    async write(attempt, etag) {
      return store.setJSON(key, attemptSchema.parse(attempt), etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
    },
  };
}

function statusFor(attempt: Attempt | undefined, configured: boolean, now: Date): RetentionSampleStatus {
  const message = configured ? undefined : 'The DALAYON notification sender is not configured.';
  if (!attempt) return { available: configured, state: 'available', ...(message && { message }) };
  const age = now.valueOf() - Date.parse(attempt.attemptedAt);
  const limited = age < rateLimitMs;
  const state = !limited ? 'available' : attempt.state === 'sending' && age >= sendingTimeoutMs ? 'unknown' : attempt.state;
  return {
    available: configured && !limited,
    state,
    attemptedAt: attempt.attemptedAt,
    ...(limited && { nextAvailableAt: new Date(Date.parse(attempt.attemptedAt) + rateLimitMs).toISOString() }),
    ...(message && { message }),
  };
}

export async function getRetentionSampleStatusWithDependencies(deps: RetentionSampleDependencies) {
  const entry = await bounded(() => deps.store.read(), storeTimeoutMs);
  return statusFor(entry?.attempt, deps.configured, deps.clock());
}

export async function runRetentionSampleWithDependencies(deps: RetentionSampleDependencies): Promise<{
  outcome: 'claimed' | 'duplicate' | 'unavailable'; status: RetentionSampleStatus;
}> {
  const now = deps.clock();
  const entry = await bounded(() => deps.store.read(), storeTimeoutMs);
  const status = statusFor(entry?.attempt, deps.configured, now);
  if (!deps.configured) return { outcome: 'unavailable', status };
  if (!status.available) return { outcome: 'duplicate', status };

  // Commit a one-attempt-per-24-hours claim before contacting Gmail. A lost response
  // can never trigger another send for this sample, even if storage confirmation fails.
  const claim: Attempt = { version: 1, id: randomUUID(), attemptedAt: now.toISOString(), state: 'sending' };
  const claimed = await bounded(() => deps.store.write(claim, entry?.etag), storeTimeoutMs);
  if (!claimed.modified) {
    const current = await bounded(() => deps.store.read(), storeTimeoutMs);
    if (!current) throw new Error('Sample send claim unavailable.');
    return { outcome: 'duplicate', status: statusFor(current.attempt, deps.configured, deps.clock()) };
  }
  if (!claimed.etag) throw new Error('Sample send claim unconfirmed.');

  const delivery = await bounded(() => deps.send(claim.id, now, AbortSignal.timeout(deliveryTimeoutMs)), deliveryTimeoutMs)
    .catch(() => 'unknown' as const);
  const state = delivery === 'sent' ? 'sent' : delivery === 'rejected' ? 'failed' : 'unknown';
  const resolved: Attempt = { ...claim, state };
  const saved = await bounded(() => deps.store.write(resolved, claimed.etag), storeTimeoutMs).catch(() => undefined);
  // Preserve the claim and report uncertain delivery if its outcome could not be persisted.
  return { outcome: 'claimed', status: statusFor(saved?.modified ? resolved : { ...claim, state: 'unknown' }, deps.configured, deps.clock()) };
}

function hostedDependencies(origin: string): RetentionSampleDependencies {
  if (!enabledForHostedRun()) throw new Error('Sample notification unavailable outside hosted production context.');
  return {
    configured: Boolean(contactReplySettings()),
    clock: () => new Date(),
    store: sampleStore(),
    send: (id, now, signal) => sendRetentionSampleDigest(id, now, signal, origin),
  };
}

export function getRetentionSampleStatus(origin: string) {
  return getRetentionSampleStatusWithDependencies(hostedDependencies(origin));
}

export function runRetentionSample(origin: string) {
  return runRetentionSampleWithDependencies(hostedDependencies(origin));
}
