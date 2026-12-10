import { createHash } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import type { APIRoute } from 'astro';
import { z } from 'astro/zod';
import { getPreviewUser, isEditorProjectAdmin, previewCookie } from './cloud-preview-auth';
import { contactReplyEmail, contactReplyLimit, contactReplyMailbox, contactReplySettings, contactReplySubject } from './contact-reply-settings';
import { getContactActivity } from './website-activity';

export const prerender = false;

const gmailSendScope = 'https://www.googleapis.com/auth/gmail.send';
const replyRequest = z.object({
  inquiry: z.string().regex(/^[a-z\d_-]{1,128}$/i),
  page: z.string().nullable(),
  requestId: z.uuid(),
  message: z.string().trim().min(1).max(contactReplyLimit),
});
const accessTokenResponse = z.object({ access_token: z.string().min(1), scope: z.literal(gmailSendScope) });
const protectionHeaders = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };

function replyStatus(status: number, message: string, state: 'sent' | 'retry' | 'unknown' = 'retry') {
  return Response.json({ state, message }, { status, headers: protectionHeaders });
}

function digest(...values: string[]) {
  return createHash('sha256').update(JSON.stringify(values)).digest('hex');
}

function sent() {
  return replyStatus(200, 'Reply sent.', 'sent');
}

function uncertain() {
  return replyStatus(409, 'Gmail has not confirmed this reply. Check the DALAYON Sent folder before sending it again.', 'unknown');
}

async function gmailAccessToken({ clientId, clientSecret, refreshToken }: NonNullable<ReturnType<typeof contactReplySettings>>) {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'refresh_token', client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken,
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(7_000),
  });
  if (!response.ok) throw new Error('Gmail authorization failed.');
  return accessTokenResponse.parse(await response.json()).access_token;
}

async function deliverReply(accessToken: string, recipient: string, message: string) {
  const normalizedText = message.replace(/\r\n|\r|\n/g, '\r\n');
  const encodedText = Buffer.from(normalizedText, 'utf8').toString('base64').replace(/.{76}(?=.)/g, '$&\r\n');
  const raw = Buffer.from([
    `From: DALAYON <${contactReplyMailbox}>`,
    `To: ${recipient}`,
    `Subject: ${contactReplySubject}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    encodedText,
  ].join('\r\n')).toString('base64url');

  return fetch(`https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(contactReplyMailbox)}/messages/send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw }),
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
  const { inquiry, page, requestId, message } = parsed.data;

  const activity = await getContactActivity(page);
  if (activity.notice) return replyStatus(502, 'Could not load the inquiry from Netlify. Try again.');
  const record = activity.records.find(({ id }) => id === inquiry);
  if (!record) return replyStatus(404, 'This inquiry has moved or is no longer available. Reopen it from the inbox.');
  if (!contactReplyEmail.safeParse(record.email).success) return replyStatus(422, 'This inquiry has no valid reply address.');

  const key = digest(inquiry, requestId);
  const fingerprint = digest(record.email, message);
  const metadata = { fingerprint };

  try {
    const store = getStore({ name: 'contact-inquiry-replies', consistency: 'strong' });
    const recordedResult = async () => {
      const entry = await store.getWithMetadata(key);
      if (!entry) return;
      if (entry.metadata?.fingerprint !== fingerprint || entry.data !== 'sent') return uncertain();
      return sent();
    };

    const previous = await recordedResult();
    if (previous) return previous;

    const accessToken = await gmailAccessToken(settings).catch(() => undefined);
    if (!accessToken) return replyStatus(502, 'Could not authorize the DALAYON Gmail account. Check its connection and try again.');

    // Claim the attempt before delivery so repeat clicks and network retries cannot send it twice.
    const claim = await store.set(key, 'sending', { onlyIfNew: true, metadata });
    if (!claim.modified) return await recordedResult() ?? uncertain();

    const response = await deliverReply(accessToken, record.email, message).catch(() => undefined);
    if (response?.ok) {
      // Gmail has accepted the message. A failed receipt write must never trigger a resend.
      await store.set(key, 'sent', { metadata }).catch(() => undefined);
      return sent();
    }
    if (response && [400, 401, 403, 404, 422, 429].includes(response.status)) {
      await store.delete(key);
      return replyStatus(502, 'Gmail rejected the reply. Check the mailbox connection or try again.');
    }
    return uncertain();
  } catch {
    return replyStatus(503, 'Could not record this send attempt. Try again to check its status.');
  }
};
