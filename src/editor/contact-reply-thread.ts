import { createHash } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { z } from 'astro/zod';

const reply = z.object({
  requestId: z.uuid(),
  message: z.string(),
  date: z.iso.datetime(),
  state: z.enum(['sending', 'sent']),
  messageId: z.string().regex(/^<[a-f\d]{64}@dalayon-website-continuum\.netlify\.app>$/),
  threadId: z.string().regex(/^[a-z\d_-]{1,128}$/i).optional(),
});
const conversation = z.array(reply);
export type ContactReply = z.infer<typeof reply>;

export function contactReplyKey(...values: string[]) {
  return createHash('sha256').update(JSON.stringify(values)).digest('hex');
}

function conversations() {
  return getStore({ name: 'contact-inquiry-conversations', consistency: 'strong' });
}

export async function contactConversationKeys() {
  const { blobs } = await conversations().list();
  return new Set(blobs.map(({ key }) => key));
}

export function contactConversation(inquiry: string, email: string) {
  const store = conversations();
  const key = contactReplyKey(inquiry, email);
  return {
    async read() {
      const entry = await store.getWithMetadata(key, { type: 'json' });
      if (!entry) return { replies: [] as ContactReply[], etag: undefined };
      if (!entry.etag) throw new Error('Conversation version unavailable.');
      return { replies: conversation.parse(entry.data), etag: entry.etag };
    },
    write(replies: ContactReply[], etag?: string) {
      return store.setJSON(key, replies, etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
    },
  };
}
