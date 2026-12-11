import { convert } from 'html-to-text';
import { z } from 'astro/zod';
import { contactReplyEmail, contactReplyLimit, contactReplyMailbox, contactReplySettings, gmailAccessToken, gmailReadScope } from './contact-reply-settings';
import { contactConversation, contactConversationKeys, contactReplyKey, type ContactReply } from './contact-reply-thread';
import type { ContactRecord } from './website-activity';

type MimePart = {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string };
  parts?: MimePart[];
};

const mimePart: z.ZodType<MimePart> = z.lazy(() => z.object({
  mimeType: z.string().optional(),
  filename: z.string().optional(),
  headers: z.array(z.object({ name: z.string(), value: z.string() })).optional(),
  body: z.object({ data: z.string().optional() }).optional(),
  parts: z.array(mimePart).optional(),
}));
const gmailId = z.string().regex(/^[a-z\d_-]{1,128}$/i);
const gmailThread = z.object({ messages: z.array(z.object({
  id: gmailId,
  internalDate: z.string().regex(/^\d{1,15}$/).optional(),
  labelIds: z.array(z.string()).default([]),
  payload: mimePart.optional(),
  snippet: z.string().optional(),
})) });

type IncomingReply = { id: string; date?: string; message?: string };
type IncomingActivity = { replies: Map<string, IncomingReply[]>; unavailable: boolean };

function bodyPart(part: MimePart | undefined, type: string): string | undefined {
  if (!part || part.filename) return undefined;
  if (part.mimeType === type) return part.body?.data;
  if (!part.mimeType?.startsWith('multipart/')) return undefined;
  for (const child of part.parts ?? []) {
    const match = bodyPart(child, type);
    if (match) return match;
  }
}

function replyText(payload?: MimePart, snippet?: string) {
  const plain = bodyPart(payload, 'text/plain');
  const html = plain ? undefined : bodyPart(payload, 'text/html');
  const decode = (data: string) => Buffer.from(data, 'base64url').toString('utf8');
  const message = plain ? decode(plain) : html ? convert(decode(html), {
    wordwrap: false,
    limits: { maxInputLength: 250_000 },
    selectors: ['img', 'script', 'style', '.gmail_quote', '.yahoo_quoted', 'blockquote[type="cite"]']
      .map((selector) => ({ selector, format: 'skip' })),
  }) : snippet;
  const text = message?.replace(/\r\n?/g, '\n').split(/\n\s*(?:On [^\n]+ wrote:|-----Original Message-----|>[^\n]*)/i, 1)[0].trim();
  if (!text) return undefined;
  return text.length > contactReplyLimit ? `${text.slice(0, contactReplyLimit).trimEnd()}…` : text;
}

async function threadReplies(token: string, thread: string, email: string, full: boolean, signal: AbortSignal) {
  const url = new URL(`https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(contactReplyMailbox)}/threads/${thread}`);
  url.searchParams.set('format', full ? 'full' : 'metadata');
  if (!full) url.searchParams.set('metadataHeaders', 'From');
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal });
  if (response.status === 404) return [];
  if (!response.ok) throw new Error('Gmail could not load the inquiry thread.');
  const { messages } = gmailThread.parse(await response.json());
  return messages.flatMap(({ id, internalDate, labelIds, payload, snippet }) => {
    if (labelIds.some((label) => ['SENT', 'DRAFT', 'SPAM', 'TRASH'].includes(label))) return [];
    const from = payload?.headers?.find(({ name }) => name.toLowerCase() === 'from')?.value.trim();
    const address = from?.match(/<([^<>]+)>\s*$/)?.[1] ?? from;
    if (address?.trim().toLowerCase() !== email.toLowerCase()) return [];
    if (!full) return [{ id }];
    if (!internalDate) throw new Error('Gmail did not return the reply date.');
    return [{ id, date: new Date(Number(internalDate)).toISOString(), message: replyText(payload, snippet) }];
  });
}

export async function getContactIncoming(
  records: ContactRecord[], opened?: { record: ContactRecord; replies: ContactReply[] },
): Promise<IncomingActivity> {
  const settings = contactReplySettings(gmailReadScope);
  const result: IncomingActivity = { replies: new Map(), unavailable: false };
  if (!settings || (!records.length && !opened)) return result;

  const keys = await contactConversationKeys().catch(() => undefined);
  result.unavailable = !keys;
  const candidates = records.filter(({ id, email }) => id !== opened?.record.id && keys?.has(contactReplyKey(id, email)));
  if (opened) candidates.unshift(opened.record);
  if (!candidates.length) return result;

  const signal = AbortSignal.timeout(7_000);
  let accessToken: Promise<string> | undefined;
  for (let offset = 0; offset < candidates.length; offset += 8) {
    if (signal.aborted) { result.unavailable = true; break; }
    const batch = await Promise.allSettled(candidates.slice(offset, offset + 8).map(async (record) => {
      if (!contactReplyEmail.safeParse(record.email).success) return;
      const full = opened?.record.id === record.id;
      const history = full ? opened.replies : (await contactConversation(record.id, record.email).read()).replies;
      const threads = [...new Set(history.flatMap(({ state, threadId }) => state === 'sent' && threadId ? [threadId] : []))];
      if (!threads.length) return;
      const token = await (accessToken ??= gmailAccessToken(settings, signal));
      const replies = (await Promise.all(threads.map((thread) => threadReplies(token, thread, record.email, full, signal)))).flat();
      result.replies.set(record.id, [...new Map(replies.map((reply) => [reply.id, reply])).values()]);
    }));
    if (batch.some(({ status }) => status === 'rejected')) result.unavailable = true;
  }
  return result;
}
