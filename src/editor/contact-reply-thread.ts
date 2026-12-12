import { createHash } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { z } from 'astro/zod';
import { gmailId } from './contact-gmail-thread';

const reply = z.object({
  requestId: z.uuid(),
  message: z.string(),
  date: z.iso.datetime(),
  state: z.enum(['sending', 'sent']),
  messageId: z.string().regex(/^<[a-f\d]{64}@dalayon-website-continuum\.netlify\.app>$/).optional(),
  gmailMessageId: gmailId.optional(),
  threadId: gmailId.optional(),
});
const conversation = z.array(reply);
export type ContactReply = z.infer<typeof reply>;

export function linkedContactThread(replies: ContactReply[]) {
  return replies.find((reply): reply is ContactReply & { threadId: string } => reply.state === 'sent' && Boolean(reply.threadId));
}

export function linkedContactThreadIds(replies: ContactReply[]) {
  return [...new Set(replies.flatMap(({ state, threadId }) => state === 'sent' && threadId ? [threadId] : []))];
}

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

export async function getLinkedContactThreadIds() {
  const store = conversations();
  const keys = [...await contactConversationKeys()];
  const threads = new Set<string>();
  for (let offset = 0; offset < keys.length; offset += 12) {
    const histories = await Promise.all(keys.slice(offset, offset + 12).map((key) => store.get(key, { type: 'json' })));
    for (const history of histories) {
      if (history) for (const thread of linkedContactThreadIds(conversation.parse(history))) threads.add(thread);
    }
  }
  return threads;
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
