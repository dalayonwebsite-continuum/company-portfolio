import { z } from 'astro/zod';
import { convert } from 'html-to-text';
import { gmailHeader, gmailId, gmailMailboxUrl, isGmailCustomerMessage, isGmailSentMessage, readGmailThread, readGmailThreadPreview, type MimePart } from './contact-gmail-thread';
import { getGmailThreadSnapshot } from './contact-gmail-cache';
import { contactReplyEmail, contactReplyLimit, contactReplySettings, gmailAccessToken, gmailReadScope } from './contact-reply-settings';
import { contactConversation, contactConversationKeys, contactReplyKey, linkedContactThreadIds, type ContactReply } from './contact-reply-thread';
import type { ContactRecord } from './website-activity';

type GmailReply = { id: string; date?: string; message?: string; outgoing: boolean; messageId?: string };
export type InquiryReply = Omit<GmailReply, 'messageId'> & { requestId?: string; state?: ContactReply['state'] };
type MailActivity = { replies: Map<string, InquiryReply[]>; unavailable: boolean };
const gmailSearchPage = z.object({
  messages: z.array(z.object({ id: gmailId })).default([]),
  nextPageToken: z.string().optional(),
});

export async function searchContactMail(query: string, candidates: Set<string>, includeTrash: boolean) {
  const matches = new Set<string>();
  const settings = contactReplySettings(gmailReadScope);
  const phrase = query.replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!settings || !phrase || !candidates.size) return matches;

  const signal = AbortSignal.timeout(5_000);
  const token = await gmailAccessToken(settings, signal);
  const url = gmailMailboxUrl('messages');
  url.searchParams.set('q', `"${phrase}"`);
  url.searchParams.set('fields', 'messages(id),nextPageToken');
  url.searchParams.set('maxResults', '500');
  if (includeTrash) url.searchParams.set('includeSpamTrash', 'true');

  const pages = new Set<string>();
  for (;;) {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal });
    if (!response.ok) throw new Error('Gmail search is unavailable.');
    const { messages, nextPageToken } = gmailSearchPage.parse(await response.json());
    for (const { id } of messages) if (candidates.has(id)) matches.add(id);
    if (!nextPageToken || matches.size === candidates.size) return matches;
    if (pages.has(nextPageToken)) throw new Error('Gmail repeated a search results page.');
    pages.add(nextPageToken);
    url.searchParams.set('pageToken', nextPageToken);
  }
}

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

function threadReplies(messages: Awaited<ReturnType<typeof readGmailThread>>, email: string, full: boolean, includeTrash: boolean): GmailReply[] {
  return messages.flatMap((message) => {
    const outgoing = isGmailSentMessage(message, email, includeTrash);
    if (!outgoing && !isGmailCustomerMessage(message, email, includeTrash)) return [];
    const { id, internalDate, payload, snippet } = message;
    return [{
      id, outgoing,
      date: internalDate ? new Date(Number(internalDate)).toISOString() : undefined,
      message: replyText(full ? payload : undefined, snippet),
      messageId: gmailHeader(payload, 'Message-ID'),
    }];
  });
}

function mergeReplies(local: ContactReply[], gmail: GmailReply[]): InquiryReply[] {
  const replies: InquiryReply[] = [];
  const matched = new Set<string>();
  for (const reply of local) {
    const related = gmail.find((mail) => mail.outgoing && !matched.has(mail.id) && (reply.gmailMessageId
      ? mail.id === reply.gmailMessageId
      : (reply.messageId && mail.messageId === reply.messageId) || (mail.date && reply.state === 'sent'
        && Math.abs(Date.parse(mail.date) - Date.parse(reply.date)) < 60_000
        && mail.message?.replace(/\s+/g, ' ').trim() === reply.message.replace(/\s+/g, ' ').trim())));
    if (related) matched.add(related.id);
    replies.push({ id: related?.id ?? reply.requestId, date: related?.date ?? reply.date,
      outgoing: true, message: reply.message, requestId: reply.requestId, state: reply.state });
  }
  for (const { id, date, message, outgoing } of gmail) {
    if (!matched.has(id)) replies.push({ id, date, message, outgoing });
  }
  return replies.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
}

export async function getContactMail(
  records: ContactRecord[], opened?: { record: ContactRecord; replies?: ContactReply[]; inTrash: boolean }, trashIds?: Set<string>,
): Promise<MailActivity> {
  const settings = contactReplySettings(gmailReadScope);
  const result: MailActivity = { replies: new Map(), unavailable: false };
  if (!records.length && !opened) return result;

  const keys = await contactConversationKeys().catch(() => undefined);
  result.unavailable = !keys;
  const candidates = records.filter(({ id, email }) => id !== opened?.record.id && keys?.has(contactReplyKey(id, email)));
  if (opened) candidates.unshift(opened.record);
  if (!candidates.length) return result;

  const signal = AbortSignal.timeout(7_000);
  let accessToken: Promise<string> | undefined;
  function token() {
    if (!settings) throw new Error('Gmail read access is unavailable.');
    return accessToken ??= gmailAccessToken(settings, signal);
  }
  for (let offset = 0; offset < candidates.length; offset += 8) {
    if (signal.aborted) { result.unavailable = true; break; }
    const batch = await Promise.allSettled(candidates.slice(offset, offset + 8).map(async (record) => {
      if (!contactReplyEmail.safeParse(record.email).success) return;
      const full = opened?.record.id === record.id;
      const history = (full ? opened.replies : undefined) ?? (await contactConversation(record.id, record.email).read()).replies;
      const threads = linkedContactThreadIds(history);
      const includeTrash = full ? opened.inTrash : Boolean(trashIds?.has(contactReplyKey(record.id)));
      const fetched = settings ? await Promise.allSettled(threads.map(async (thread) => {
        const cached = full ? undefined : await getGmailThreadSnapshot(thread).catch(() => undefined);
        if (cached && Date.now() - cached.checkedAt < 15_000) return threadReplies(cached.messages, record.email, false, includeTrash);
        try {
          const messages = full ? await readGmailThread(await token(), thread, undefined, signal)
            : (await readGmailThreadPreview(await token(), thread, signal)).messages;
          return threadReplies(messages, record.email, full, includeTrash);
        } catch (error) {
          if (!cached) throw error;
          result.unavailable = true;
          return threadReplies(cached.messages, record.email, false, includeTrash);
        }
      })) : [];
      if (fetched.some(({ status }) => status === 'rejected')) result.unavailable = true;
      const replies = fetched.flatMap((thread) => thread.status === 'fulfilled' ? thread.value : []);
      const unique = [...new Map(replies.map((reply) => [reply.id, reply])).values()];
      result.replies.set(record.id, mergeReplies(history, unique));
    }));
    if (batch.some(({ status }) => status === 'rejected')) result.unavailable = true;
  }
  return result;
}
