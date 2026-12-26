import type { APIRoute } from 'astro';
import type { PrivacyMode } from '../lib/privacy-records';
import { getPrivacyReviewAttention, type PrivacyReviewAttention } from '../lib/privacy-review-attention';
import { fixtureRetentionInventory } from '../lib/privacy-retention';
import { isUpdatePreview } from '../lib/update-preview';
import { getPreviewUser, isEditorProjectAdmin, previewCookie } from './cloud-preview-auth';
import { getRetentionInventory } from './privacy-retention-inventory';
import { fixturePrivacyStore, hostedPrivacyStore } from './privacy-record-store';

export const prerender = false;

const headers = {
  'Cache-Control': 'private, no-store, no-transform',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

type ReviewAttentionCount = Pick<PrivacyReviewAttention,
  'mode' | 'count' | 'incomplete' | 'warningCount' | 'checkedAt' | 'computedAt'>;
const cacheDuration = 5 * 60_000;
let cachedHosted: { expiresAt: number; value: ReviewAttentionCount } | undefined;
let pendingHosted: Promise<ReviewAttentionCount> | undefined;

function modeFor(url: URL): PrivacyMode {
  if (isUpdatePreview) return 'isolated';
  if (import.meta.env.DEV) return 'fixture';
  return url.searchParams.get('qa') === '1' ? 'qa' : 'hosted';
}

async function boundedRead<T>(read: (signal: AbortSignal) => Promise<T>, timeout: number): Promise<T | undefined> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<undefined>(resolve => {
      timer = setTimeout(() => {
        controller.abort();
        resolve(undefined);
      }, timeout);
    });
    return await Promise.race([Promise.resolve().then(() => read(controller.signal)).catch(() => undefined), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

async function readAttention(mode: PrivacyMode): Promise<ReviewAttentionCount> {
  const now = new Date();
  // Real inventory scans are read-only and are already bounded at the provider level.
  // Never use hosted reads from a fixture, synthetic mode or an update preview.
  const [inventory, register] = await Promise.all([
    mode === 'hosted' ? boundedRead(() => getRetentionInventory(), 14_000) : fixtureRetentionInventory(mode, now),
    mode === 'isolated'
      ? { records: [], notice: 'System Updates staging is isolated from privacy records.' }
      : boundedRead(signal => (mode === 'fixture' ? fixturePrivacyStore() : hostedPrivacyStore(mode === 'qa')).list(signal), 7_000),
  ]);
  const { count, incomplete, warningCount, checkedAt, computedAt } = getPrivacyReviewAttention({
    mode, inventory, records: register?.records, registerNotice: register?.notice, now,
  });
  // The cache and endpoint retain only counts, coverage and scan times. No customer or case references.
  return { mode, count, incomplete, warningCount, checkedAt, computedAt };
}

function getAttention(mode: PrivacyMode) {
  if (mode !== 'hosted') return readAttention(mode);
  if (cachedHosted && cachedHosted.expiresAt > Date.now()) return Promise.resolve(cachedHosted.value);
  // Coalesce simultaneous sidebar refreshes and avoid scanning all providers on every poll.
  pendingHosted ??= readAttention(mode).then(value => {
    cachedHosted = { expiresAt: Date.parse(value.computedAt) + cacheDuration, value };
    return value;
  }).finally(() => { pendingHosted = undefined; });
  return pendingHosted;
}

export const GET: APIRoute = async ({ cookies, url, request }) => {
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    return Response.json({ message: 'Open Privacy & retention from TinaCMS.' }, { status: 403, headers });
  }
  if (!import.meta.env.DEV) {
    const token = cookies.get(previewCookie)?.value;
    const user = token ? await getPreviewUser('Bearer ' + token) : undefined;
    if (!user) return Response.json({ message: 'Sign in to TinaCMS.' }, { status: 401, headers });
    if (!isEditorProjectAdmin(user)) return Response.json({ message: 'Privacy & retention is available to project administrators.' }, { status: 403, headers });
  }
  try {
    return Response.json(await getAttention(modeFor(url)), { headers });
  } catch {
    return Response.json({ message: 'The privacy review count could not load. Refresh to try again.' }, { status: 503, headers });
  }
};
