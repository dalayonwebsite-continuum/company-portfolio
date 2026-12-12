import { getStore } from '@netlify/blobs';
import { z } from 'astro/zod';
import { gmailHistoryId, gmailThreadPreview } from './contact-gmail-thread';

const snapshot = gmailThreadPreview.extend({ checkedAt: z.number(), syncedThrough: gmailHistoryId });
type GmailThreadSnapshot = z.infer<typeof snapshot>;
const threadPrefix = 'thread/';

function gmailCache() {
  return getStore({ name: 'contact-gmail-previews', consistency: 'strong' });
}

export async function getGmailThreadSnapshot(thread: string) {
  const value = await gmailCache().get(threadPrefix + thread, { type: 'json' });
  return snapshot.safeParse(value).data;
}

export async function getGmailSnapshotThreadIds() {
  const { blobs } = await gmailCache().list({ prefix: threadPrefix });
  return new Set(blobs.map(({ key }) => key.slice(threadPrefix.length)));
}

export async function saveGmailThreadSnapshot(thread: string, value: GmailThreadSnapshot) {
  const cache = gmailCache();
  const key = threadPrefix + thread;
  const existing = await cache.getWithMetadata(key, { type: 'json' });
  const previous = snapshot.safeParse(existing?.data).data;
  if (previous && BigInt(previous.syncedThrough) >= BigInt(value.syncedThrough)) return;
  if (existing && !existing.etag) throw new Error('Gmail snapshot version is unavailable.');
  const result = await cache.setJSON(key, value, existing?.etag ? { onlyIfMatch: existing.etag } : { onlyIfNew: true });
  if (!result.modified) throw new Error('Another Gmail sync updated this snapshot.');
}

export function getGmailSyncCursor() {
  return gmailCache().getWithMetadata('history', { type: 'text' });
}

export async function saveGmailSyncCursor(historyId: string, etag?: string) {
  const result = await gmailCache().set('history', historyId, etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
  if (!result.modified) throw new Error('Another Gmail sync advanced the cursor.');
}
