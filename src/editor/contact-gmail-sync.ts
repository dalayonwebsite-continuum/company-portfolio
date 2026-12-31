import { z } from 'astro/zod';
import { getGmailSnapshotThreadIds, getGmailSyncCursor, saveGmailSyncCursor, saveGmailThreadSnapshot } from './contact-gmail-cache';
import { gmailHistoryId, gmailId, gmailMailboxUrl, readGmailThreadPreview } from './contact-gmail-thread';
import { contactReplySettings, gmailAccessToken, gmailReadScope } from './contact-reply-settings';
import { getLinkedContactThreadIds } from './contact-reply-thread';

const change = z.array(z.object({ message: z.object({ threadId: gmailId }) })).default([]);
const changes = ['messagesAdded', 'messagesDeleted', 'labelsAdded', 'labelsRemoved'] as const;
const historyPage = z.object({
  historyId: gmailHistoryId,
  nextPageToken: z.string().optional(),
  history: z.array(z.object({ messagesAdded: change, messagesDeleted: change, labelsAdded: change, labelsRemoved: change })).default([]),
});

async function gmailChanges(token: string, start: string, signal: AbortSignal) {
  const url = gmailMailboxUrl('history');
  url.searchParams.set('startHistoryId', start);
  url.searchParams.set('fields', 'historyId,nextPageToken,history(' + changes.map((kind) => `${kind}(message(threadId))`).join(',') + ')');
  const threads = new Set<string>();
  const pages = new Set<string>();
  for (;;) {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal });
    if (response.status === 404) return;
    if (!response.ok) throw new Error('Gmail history is unavailable.');
    const page = historyPage.parse(await response.json());
    for (const entry of page.history) {
      for (const kind of changes) for (const { message } of entry[kind]) threads.add(message.threadId);
    }
    if (!page.nextPageToken) return { threads, historyId: page.historyId };
    if (pages.has(page.nextPageToken)) throw new Error('Gmail repeated a history page.');
    pages.add(page.nextPageToken);
    url.searchParams.set('pageToken', page.nextPageToken);
  }
}

async function currentGmailHistory(token: string, signal: AbortSignal) {
  const url = gmailMailboxUrl('profile');
  url.searchParams.set('fields', 'historyId');
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal });
  if (!response.ok) throw new Error('Gmail could not provide a new history cursor.');
  return z.object({ historyId: gmailHistoryId }).parse(await response.json()).historyId;
}

export async function syncContactGmail(notificationHistoryId?: string, budgetMs = 20_000) {
  const settings = contactReplySettings(gmailReadScope);
  if (!settings) return { outcome: 'unavailable' as const };

  const signal = AbortSignal.timeout(Math.min(20_000, budgetMs));
  const saved = await getGmailSyncCursor();
  if (saved && !saved.etag) throw new Error('Gmail sync cursor version is unavailable.');
  const cursor = gmailHistoryId.safeParse(saved?.data).data;
  if (notificationHistoryId && cursor && BigInt(cursor) >= BigInt(notificationHistoryId)) return { outcome: 'no-changes' as const, count: 0 };
  const [linked, cached] = await Promise.all([getLinkedContactThreadIds(), getGmailSnapshotThreadIds()]);
  if (!linked.size) return { outcome: 'no-changes' as const, count: 0 };
  const token = await gmailAccessToken(settings, signal);
  const update = cursor ? await gmailChanges(token, cursor, signal) : undefined;
  // Record the baseline before rebuilding so mail that arrives during the rebuild is picked up next time.
  const historyId = update?.historyId ?? await currentGmailHistory(token, signal);
  if (notificationHistoryId && BigInt(historyId) < BigInt(notificationHistoryId)) {
    throw new Error('Gmail history has not reached the notification yet.');
  }
  if (cursor && BigInt(historyId) < BigInt(cursor)) throw new Error('Gmail returned an older history cursor.');
  const threads = [...linked].filter((thread) => !update || update.threads.has(thread) || !cached.has(thread));
  for (let offset = 0; offset < threads.length; offset += 8) {
    const results = await Promise.allSettled(threads.slice(offset, offset + 8).map(async (thread) => {
      const preview = await readGmailThreadPreview(token, thread, signal);
      await saveGmailThreadSnapshot(thread, { ...preview, syncedThrough: historyId, checkedAt: Date.now() });
    }));
    if (results.some(({ status }) => status === 'rejected')) throw new Error('Some Gmail inquiry previews could not be synchronized.');
  }
  if (saved?.data !== historyId) await saveGmailSyncCursor(historyId, saved?.etag);
  return { outcome: threads.length ? 'synced' as const : 'no-changes' as const, count: threads.length };
}
