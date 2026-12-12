import { z } from 'astro/zod';
import { contactReplyMailbox } from './contact-reply-settings';

export type MimePart = {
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
export const gmailId = z.string().regex(/^[a-z\d_-]{1,128}$/i);
const messageHeaders = z.array(z.object({ name: z.string(), value: z.string() }));
const gmailMessage = z.object({
  id: gmailId,
  internalDate: z.string().regex(/^\d{1,15}$/).optional(),
  labelIds: z.array(z.string()).default([]),
  payload: mimePart.optional(),
  snippet: z.string().optional(),
});
const gmailThread = z.object({ messages: z.array(gmailMessage).default([]) });
export const gmailHistoryId = z.string().regex(/^\d{1,24}$/);
export const gmailThreadPreview = z.object({
  historyId: gmailHistoryId.optional(),
  messages: z.array(gmailMessage.extend({
    payload: z.object({ headers: messageHeaders.optional() }).optional(),
  })).default([]),
});

const messageId = z.string().max(254).regex(/^<[^<>\s@]+@[^<>\s@]+>$/).regex(/^[\x21-\x7e]+$/);
const headersForReply = ['Subject', 'From', 'To', 'Message-ID', 'References', 'In-Reply-To'];
const headersForPreview = new Set(['from', 'to', 'message-id']);
export type GmailReplyParent = { messageId: string; references: string[] };

export function gmailHeader(payload: MimePart | undefined, name: string) {
  return payload?.headers?.find((header) => header.name.toLowerCase() === name.toLowerCase())?.value.trim();
}

export function gmailAddress(value?: string) {
  return (value?.match(/<([^<>]+)>\s*$/)?.[1] ?? value)?.trim().toLowerCase();
}

export function isGmailCustomerMessage(message: { labelIds: string[]; payload?: MimePart }, email: string, includeTrash = false) {
  const { labelIds, payload } = message;
  return !labelIds.some((label) => ['SENT', 'DRAFT', 'SPAM'].includes(label) || (!includeTrash && label === 'TRASH'))
    && gmailAddress(gmailHeader(payload, 'From')) === email.toLowerCase();
}

export function isGmailSentMessage(message: { labelIds: string[]; payload?: MimePart }, email: string, includeTrash = false) {
  const { labelIds, payload } = message;
  if (!labelIds.includes('SENT') || labelIds.some((label) => ['DRAFT', 'SPAM'].includes(label) || (!includeTrash && label === 'TRASH'))) return false;
  if (gmailAddress(gmailHeader(payload, 'From')) !== contactReplyMailbox) return false;
  const recipients = gmailHeader(payload, 'To')?.match(/(?:[^,"]|"[^"]*")+/g) ?? [];
  return recipients.some((recipient) => gmailAddress(recipient) === email.toLowerCase());
}

export function gmailMailboxUrl(path: string) {
  return new URL(`https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(contactReplyMailbox)}/${path}`);
}

export async function readGmailThreadPreview(token: string, thread: string, signal: AbortSignal) {
  const url = gmailMailboxUrl(`threads/${thread}`);
  url.searchParams.set('format', 'full');
  url.searchParams.set('fields', 'historyId,messages(id,internalDate,labelIds,snippet,payload(headers))');
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal });
  if (response.status === 404) return { messages: [] };
  if (!response.ok) throw new Error('Gmail could not load the inquiry preview.');
  const threadPreview = gmailThreadPreview.parse(await response.json());
  return {
    historyId: threadPreview.historyId,
    messages: threadPreview.messages.map(({ payload, snippet, ...message }) => ({
      ...message, snippet: snippet?.slice(0, 500),
      payload: payload ? { headers: payload.headers?.filter(({ name }) => headersForPreview.has(name.toLowerCase())) } : undefined,
    })),
  };
}

export async function readGmailThread(token: string, thread: string, headers: string[] | undefined, signal: AbortSignal) {
  const url = gmailMailboxUrl(`threads/${thread}`);
  url.searchParams.set('format', headers ? 'metadata' : 'full');
  for (const header of headers ?? []) url.searchParams.append('metadataHeaders', header);
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal });
  if (response.status === 404) return [];
  if (!response.ok) throw new Error('Gmail could not load the inquiry thread.');
  return gmailThread.parse(await response.json()).messages;
}

function messageIds(value?: string) {
  return (value?.match(/<[^<>]+>/g) ?? []).filter((id) => messageId.safeParse(id).success);
}

function bareSubject(value?: string) {
  return value?.replace(/^(?:re:\s*)+/i, '').trim();
}

export async function findGmailReplyParent(token: string, thread: string, recipient: string, subject: string, originalGmailId?: string, oldMessageIds: string[] = []) {
  const messages = await readGmailThread(token, thread, headersForReply, AbortSignal.timeout(6_000));
  const excludedIds = new Set(oldMessageIds);
  const members = messages.flatMap((message) => {
    const { id, payload } = message;
    if (bareSubject(gmailHeader(payload, 'Subject')) !== bareSubject(subject)) return [];
    const outgoing = isGmailSentMessage(message, recipient);
    if (!outgoing && !isGmailCustomerMessage(message, recipient)) return [];
    const headerId = messageId.safeParse(gmailHeader(payload, 'Message-ID')).data;
    if (!headerId) return [];
    const references = messageIds(gmailHeader(payload, 'References'));
    const inReplyTo = messageIds(gmailHeader(payload, 'In-Reply-To'));
    return [{ id, outgoing, headerId, references, inReplyTo }];
  });

  const start = members.findIndex(({ id, outgoing }) => outgoing && (!originalGmailId || id === originalGmailId));
  if (start === -1) return undefined;
  const connected = new Set<string>();
  let parent: GmailReplyParent | undefined;
  for (const [index, { headerId, references, inReplyTo }] of members.slice(start).entries()) {
    if (excludedIds.has(headerId)) continue;
    const directParent = inReplyTo.at(-1) ?? references.at(-1);
    // Gmail can group both sides of a split conversation in the sender's mailbox.
    if (index > 0 && (!directParent || !connected.has(directParent))) continue;
    const ancestry = [...references, ...inReplyTo].filter((id) => id !== headerId && connected.has(id));
    connected.add(headerId);
    parent = { messageId: headerId, references: [...new Set(ancestry)] };
  }
  return parent;
}
