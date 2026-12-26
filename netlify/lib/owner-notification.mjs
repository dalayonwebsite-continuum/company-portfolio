import { getStore } from '@netlify/blobs';
import { dalayonEmailRaw } from '../../src/lib/dalayon-email-mime.mjs';
import { contactReplyMailbox, contactReplySettings, gmailAccessToken } from '../../src/editor/contact-reply-settings.ts';

/** A staged production candidate shares configuration but must never send a real notification. */
export function publishedProduction(context, flagName) {
  return process.env[flagName] === '1'
    && process.env.NETLIFY_DEV !== 'true' && process.env.PUBLIC_DALAYON_UPDATE_PREVIEW !== '1'
    && (!process.env.CONTEXT || process.env.CONTEXT === 'production')
    && context?.deploy?.context === 'production' && context.deploy.published === true;
}

export function ownerNotificationReference(key) {
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Invalid owner notification reference.');
  return key.slice(0, 12).toUpperCase();
}

export function philippineTimeLabel(value) {
  const timestamp = typeof value === 'string' ? Date.parse(value) : NaN;
  if (!Number.isFinite(timestamp)) return undefined;
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
  }).format(new Date(timestamp)) + ' PHT';
}

async function sendRaw(raw, token) {
  const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(contactReplyMailbox)}/messages/send`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw }), signal: AbortSignal.timeout(4_000), redirect: 'error',
  }).catch(() => undefined);
  if (response?.ok) return 'sent';
  return response && [400, 401, 403, 404, 422, 429].includes(response.status) ? 'rejected' : 'unknown';
}

/** Deliver one authenticated provider event to the fixed owner mailbox. Callers must validate and scope the event first. */
export async function sendOwnerNotification({ storeName, key, kind, subject, body }) {
  try {
    ownerNotificationReference(key);
    if (!/^[a-z]{1,16}$/.test(kind) || storeName !== `dalayon-branded-${kind}-notifications`) return 'rejected';
    const requests = getStore({ name: storeName, consistency: 'strong' });
    const entry = await requests.getWithMetadata(key);
    if (entry?.data === 'sent') return 'duplicate';
    if (entry && (entry.data !== 'rejected' || !entry.etag)) return 'unknown';

    // Preflight failures may be retried safely if the verified event is replayed.
    const settings = contactReplySettings();
    if (!settings) return 'rejected';
    const token = await gmailAccessToken(settings, AbortSignal.timeout(3_000));
    const raw = dalayonEmailRaw({
      from: `DALAYON <${contactReplyMailbox}>`, to: contactReplyMailbox, subject, date: new Date(),
      messageId: `<dalayon-${kind}-${key}@dalayon-website-continuum.netlify.app>`, body,
    });
    const condition = entry ? { onlyIfMatch: entry.etag } : { onlyIfNew: true };
    const claim = await requests.set(key, 'processing', condition);
    if (!claim.modified) return 'duplicate';
    if (!claim.etag) return 'unknown';

    // Gmail does not offer a send idempotency key. Persist the claim before the
    // send, and never retry a possibly accepted message, even after a timeout.
    const result = await sendRaw(raw, token).catch(() => 'unknown');
    const checkpoint = await requests.set(key, result, { onlyIfMatch: claim.etag }).catch(() => undefined);
    return checkpoint?.modified ? result : 'unknown';
  } catch {
    return 'rejected';
  }
}
