import { getStore } from '@netlify/blobs';
import { contactReplyKey } from './contact-reply-thread';
import { contactSiteId } from './website-activity';

function folderStore() {
  return getStore({ name: 'contact-inquiry-archive', consistency: 'strong' });
}

function sitePrefix() {
  return `${contactReplyKey(contactSiteId())}/`;
}

export async function getContactFolders() {
  const prefix = sitePrefix();
  const { blobs } = await folderStore().list({ prefix });
  const archived = new Set<string>();
  const trashed = new Set<string>();
  for (const { key } of blobs) {
    const path = key.slice(prefix.length);
    if (path.startsWith('trash/')) trashed.add(path.slice('trash/'.length));
    else if (!path.includes('/')) archived.add(path);
  }
  return { archived, trashed };
}

export function contactFolderEntry(inquiry: string) {
  const store = folderStore();
  const key = sitePrefix() + contactReplyKey(inquiry);
  const trash = sitePrefix() + 'trash/' + contactReplyKey(inquiry);
  const lock = sitePrefix() + 'action/' + contactReplyKey(inquiry);
  return {
    isTrashed: async () => Boolean(await store.get(trash)),
    archive: () => store.set(key, 'archived', { onlyIfNew: true }),
    moveToInbox: () => store.delete(key),
    trash: () => store.set(trash, 'trashed', { onlyIfNew: true }),
    restore: () => store.delete(trash),
    async claimAction() {
      const current = await store.getWithMetadata(lock, { type: 'text' });
      if (current && (!current.etag || Number(current.data) > Date.now())) return;
      const claim = await store.set(lock, String(Date.now() + 30_000),
        current?.etag ? { onlyIfMatch: current.etag } : { onlyIfNew: true });
      if (!claim.modified || !claim.etag) return;
      return () => store.set(lock, '0', { onlyIfMatch: claim.etag });
    },
  };
}
