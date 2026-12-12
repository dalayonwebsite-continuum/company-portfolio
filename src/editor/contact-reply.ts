import { getStore } from '@netlify/blobs';
import type { APIRoute } from 'astro';
import { z } from 'astro/zod';
import { getPreviewUser, isEditorProjectAdmin, previewCookie } from './cloud-preview-auth';
import { findGmailReplyParent, gmailId, type GmailReplyParent } from './contact-gmail-thread';
import { contactReplyEmail, contactReplyLimit, contactReplyMailbox, contactReplySettings, contactReplySubject, gmailAccessToken, gmailReadScope } from './contact-reply-settings';
import { contactConversation, contactReplyKey, linkedContactThread, type ContactReply } from './contact-reply-thread';
import { getVerifiedContact } from './website-activity';
import { contactFolderEntry } from './contact-folders';

export const prerender = false;

const replyRequest = z.object({
  inquiry: z.string().regex(/^[a-z\d_-]{1,128}$/i),
  requestId: z.uuid(),
  message: z.string().trim().min(1).max(contactReplyLimit),
});
const gmailReceipt = z.object({ id: gmailId.optional(), threadId: gmailId });
const protectionHeaders = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };

function replyStatus(status: number, message: string, state: 'sent' | 'accepted' | 'retry' | 'unknown' = 'retry') {
  return Response.json({ state, message }, { status, headers: protectionHeaders });
}

function sent() {
  return replyStatus(200, 'Reply sent.', 'sent');
}

function uncertain() {
  return replyStatus(409, 'Gmail has not confirmed this reply. Check the DALAYON Sent folder before sending it again.', 'unknown');
}

async function deliverReply(accessToken: string, recipient: string, subject: string, reply: ContactReply, threadId?: string, parent?: GmailReplyParent) {
  const normalizedText = reply.message.replace(/\r\n|\r|\n/g, '\r\n');
  const encodedText = Buffer.from(normalizedText, 'utf8').toString('base64').replace(/.{76}(?=.)/g, '$&\r\n');
  const raw = Buffer.from([
    `From: DALAYON <${contactReplyMailbox}>`,
    `To: ${recipient}`,
    `Subject: ${subject}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    ...(parent ? [`In-Reply-To: ${parent.messageId}`, `References: ${[...parent.references, parent.messageId].join('\r\n ')}`] : []),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    encodedText,
  ].join('\r\n')).toString('base64url');

  return fetch(`https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(contactReplyMailbox)}/messages/send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw, threadId }),
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
}

export const POST: APIRoute = async ({ request, url, cookies }) => {
  if (import.meta.env.DEV || request.headers.get('origin') !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site') {
    return replyStatus(403, 'Open the hosted TinaCMS editor to send a reply.');
  }

  const token = cookies.get(previewCookie)?.value;
  const user = token ? await getPreviewUser(`Bearer ${token}`) : undefined;
  if (!user) return replyStatus(401, 'Sign in to TinaCMS again before sending your reply.');
  if (!isEditorProjectAdmin(user)) return replyStatus(403, 'Only the TinaCloud project owner and admins can send replies.');

  const settings = contactReplySettings();
  if (!settings) return replyStatus(503, 'Connect the DALAYON Gmail account to send replies here.');

  const contentType = request.headers.get('content-type')?.split(';', 1)[0].toLowerCase();
  if (contentType !== 'application/json') return replyStatus(415, 'Open the inquiry in TinaCMS to send a reply.');
  if (Number(request.headers.get('content-length')) > 64_000) return replyStatus(413, 'This reply is too long.');
  const parsed = replyRequest.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) return replyStatus(400, `Write a reply of up to ${contactReplyLimit.toLocaleString('en-US')} characters.`);
  const { inquiry, requestId, message } = parsed.data;

  const { record, notice } = await getVerifiedContact(inquiry);
  if (notice) return replyStatus(502, 'Could not load the inquiry from Netlify. Try again.');
  if (!record) return replyStatus(404, 'This inquiry has moved or is no longer available. Reopen it from the inbox.');
  if (!contactReplyEmail.safeParse(record.email).success) return replyStatus(422, 'This inquiry has no valid reply address.');

  try {
    const conversation = contactConversation(inquiry, record.email);
    const { replies, etag } = await conversation.read();
    const recorded = replies.find((reply) => reply.requestId === requestId);
    if (recorded) return recorded.state === 'sent' && recorded.message === message ? sent() : uncertain();
    if (await contactFolderEntry(inquiry).isTrashed()) return replyStatus(409, 'Restore this inquiry from Trash before replying.');
    if (replies.some((reply) => reply.state === 'sending' && Date.now() - Date.parse(reply.date) < 60_000)) {
      return replyStatus(409, 'Another reply is being sent in this conversation. Wait a moment and try again.');
    }

    // Keep retries from the previous, send-only implementation from sending again.
    const legacy = getStore({ name: 'contact-inquiry-replies', consistency: 'strong' });
    const key = contactReplyKey(inquiry, requestId);
    const earlier = await legacy.getWithMetadata(key);
    if (earlier) return earlier.data === 'sent' && earlier.metadata?.fingerprint === contactReplyKey(record.email, message)
      ? replyStatus(200, 'This reply was already sent.', 'accepted') : uncertain();

    const subject = contactReplySubject(inquiry);
    const thread = linkedContactThread(replies);
    const readSettings = thread && contactReplySettings(gmailReadScope);
    if (replies.some(({ state }) => state === 'sent') && !thread) {
      return replyStatus(503, 'TinaCMS has no Gmail thread for this conversation. Continue it in Gmail.');
    }
    if (thread && !readSettings) return replyStatus(503, 'Connect Gmail read access to send a follow-up in this conversation.');

    const [accessToken, parent] = await Promise.all([
      gmailAccessToken(settings).catch(() => undefined),
      thread && readSettings ? gmailAccessToken(readSettings)
        .then((token) => findGmailReplyParent(token, thread.threadId, record.email, subject, thread.gmailMessageId,
          replies.flatMap(({ messageId }) => messageId ? [messageId] : [])))
        .catch(() => undefined) : undefined,
    ]);
    if (!accessToken) return replyStatus(502, 'Could not authorize the DALAYON Gmail account. Check its connection and try again.');
    if (thread && !parent) return replyStatus(502, 'Could not verify the Gmail thread. Try again or continue the conversation in Gmail.');

    const reply: ContactReply = {
      requestId, message, date: new Date().toISOString(), state: 'sending',
    };
    const claim = await conversation.write([...replies, reply], etag);
    if (!claim.modified || !claim.etag) return replyStatus(409, 'The conversation changed. Try sending again.');

    const response = await deliverReply(accessToken, record.email, subject, reply, thread?.threadId, parent).catch(() => undefined);
    if (response?.ok) {
      const receipt = gmailReceipt.safeParse(await response.json().catch(() => undefined));
      const updated = await conversation.write([...replies, {
        ...reply, state: 'sent', threadId: receipt.data?.threadId ?? thread?.threadId, gmailMessageId: receipt.data?.id,
      }], claim.etag).catch(() => undefined);
      if (!updated?.modified) return replyStatus(200, 'Gmail accepted the reply. TinaCMS could not update the conversation.', 'accepted');
      if (thread && receipt.data && receipt.data.threadId !== thread.threadId) {
        return replyStatus(200, 'Gmail accepted the reply in a different conversation. Check Gmail for the message.', 'accepted');
      }
      return sent();
    }
    if (response && [400, 401, 403, 404, 422, 429].includes(response.status)) {
      if (!(await conversation.write(replies, claim.etag)).modified) return uncertain();
      return replyStatus(502, 'Gmail rejected the reply. Check the mailbox connection or try again.');
    }
    return uncertain();
  } catch {
    return replyStatus(503, 'Could not record this send attempt. Try again to check its status.');
  }
};
