import { getStore } from '@netlify/blobs';
import { dalayonEmailRaw } from '../../src/lib/dalayon-email-mime.mjs';
import { renderDalayonEmail } from '../../src/lib/dalayon-email.mjs';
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

const liveOrigin = 'https://dalayon-website-continuum.netlify.app';

export function isPrivateOwnerNotificationOrigin(origin) {
  return typeof origin === 'string' && /^https:\/\/[a-f0-9]{24}--dalayon-website-continuum\.netlify\.app$/.test(origin);
}

/** Keep actual and sample emails on the same template, with samples explicitly fictional. */
export function renderOwnerNotificationEmail(options, sampleOrigin) {
  if (sampleOrigin === undefined) return renderDalayonEmail(options);
  if (!isPrivateOwnerNotificationOrigin(sampleOrigin)) throw new Error('Invalid DALAYON private sample preview.');
  return renderDalayonEmail({
    ...options,
    eyebrow: options.eyebrow + ' · SAMPLE',
    intro: '[TEST] This is a fictional example for design and action-button testing. Example: ' + options.intro,
    actions: options.actions.map(action => {
      if (!action.url.startsWith(liveOrigin + '/admin/index.html#/~/_cms/apps/')) throw new Error('Invalid owner sample action.');
      return { ...action, url: sampleOrigin + action.url.slice(liveOrigin.length) };
    }),
    footer: 'Sample only. No customer details or real activity were used. ' + options.footer,
  });
}

export async function sendOwnerNotificationRaw(raw, token, signal = AbortSignal.timeout(4_000)) {
  const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(contactReplyMailbox)}/messages/send`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw }), signal, redirect: 'error',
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
    const result = await sendOwnerNotificationRaw(raw, token).catch(() => 'unknown');
    const checkpoint = await requests.set(key, result, { onlyIfMatch: claim.etag }).catch(() => undefined);
    return checkpoint?.modified ? result : 'unknown';
  } catch {
    return 'rejected';
  }
}
