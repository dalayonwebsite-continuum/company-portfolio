import { createHash, timingSafeEqual } from 'node:crypto';
import { klaviyoEditorRoute } from '../../src/lib/editor-pages.ts';
import { providerApiVersions } from '../../src/lib/provider-compatibility.mjs';
import { ownerNotificationReference, philippineTimeLabel, publishedProduction, renderOwnerNotificationEmail, sendOwnerNotification } from './owner-notification.mjs';
import { runRuntimeEvent } from './automation-runtime.mjs';

const flowId = 'TFzCPt';
const flagName = 'DALAYON_BRANDED_NEWSLETTER_NOTIFICATIONS_ENABLED';
const reviewUrl = 'https://dalayon-website-continuum.netlify.app/admin/index.html#/~' + klaviyoEditorRoute;
const listIdPattern = /^[a-z\d_-]{1,64}$/i;
const profileIdPattern = /^[a-z\d_-]{1,128}$/i;

function response(status) {
  return new Response(null, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

function hash(value) {
  return createHash('sha256').update(value).digest();
}

function webhookAuthorized(request, secret) {
  const received = request.headers.get('X-Dalayon-Webhook-Secret');
  return Boolean(secret && secret.length >= 32 && received
    && timingSafeEqual(hash(received), hash(secret))
    && request.headers.get('X-Klaviyo-Flow-ID') === flowId);
}

function validPayload(payload, listId) {
  return payload && typeof payload === 'object' && !Array.isArray(payload)
    && Object.keys(payload).length === 2
    && payload.listId === listId
    && typeof payload.profileId === 'string' && profileIdPattern.test(payload.profileId);
}

async function providerJson(url, apiKey) {
  const result = await fetch(url, {
    headers: {
      Authorization: `Klaviyo-API-Key ${apiKey}`,
      Accept: 'application/vnd.api+json', revision: providerApiVersions.klaviyo,
    }, redirect: 'error', signal: AbortSignal.timeout(4_000),
  });
  if (result.status === 404) return undefined;
  if (!result.ok) throw new Error('Newsletter membership verification failed.');
  return result.json();
}

// The list endpoint supports exact email filtering, not profile-ID filtering.
// Read the email transiently from the authenticated provider only. It never
// appears in the webhook body, notification, ledger, response or log.
async function verifiedNewsletterJoin(profileId, listId, apiKey) {
  const profileUrl = new URL(`https://a.klaviyo.com/api/profiles/${profileId}`);
  profileUrl.searchParams.set('fields[profile]', 'email');
  const profileResult = await providerJson(profileUrl, apiKey);
  if (!profileResult) return undefined;
  const profile = profileResult.data;
  if (profile?.type !== 'profile' || profile.id !== profileId) throw new Error('Unexpected newsletter profile.');
  const email = profile.attributes?.email;
  if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return undefined;

  const listUrl = new URL(`https://a.klaviyo.com/api/lists/${listId}/profiles`);
  listUrl.search = new URLSearchParams({
    filter: `equals(email,${JSON.stringify(email)})`,
    'fields[profile]': 'joined_group_at,subscriptions',
    'additional-fields[profile]': 'subscriptions',
  }).toString();
  const result = await providerJson(listUrl, apiKey);
  if (!result) return undefined;
  if (!Array.isArray(result.data) || result.links?.next || result.data.length > 1) {
    throw new Error('Ambiguous newsletter list membership.');
  }
  const match = result.data[0];
  if (!match || match.id !== profileId || match.type !== 'profile') return undefined;
  const { joined_group_at: joinedAt, subscriptions } = match.attributes ?? {};
  const marketing = subscriptions?.email?.marketing;
  if (typeof marketing?.consent !== 'string' || typeof marketing.can_receive_email_marketing !== 'boolean'
    || !(marketing.suppression === null || Array.isArray(marketing.suppression))
    || !(marketing.list_suppressions === null || Array.isArray(marketing.list_suppressions))
    || marketing.list_suppressions?.some(entry => typeof entry?.list_id !== 'string')) {
    throw new Error('Incomplete newsletter consent verification.');
  }
  if (marketing.consent !== 'SUBSCRIBED' || !marketing.can_receive_email_marketing
    || marketing.suppression?.length || marketing.list_suppressions?.some(entry => entry.list_id === listId)) return undefined;
  const joined = typeof joinedAt === 'string' ? Date.parse(joinedAt) : NaN;
  if (!Number.isFinite(joined) || joined > Date.now() + 5_000) throw new Error('Newsletter list join is unverifiable.');

  // Duplicate or retry requests for the same verified membership share a key.
  // Removing and rejoining the list with a new provider join time can create
  // a new notification; a profile edit or consent update alone cannot.
  const joinedTime = new Date(joined).toISOString();
  return { key: hash(JSON.stringify([listId, profileId, joinedTime])).toString('hex'), joinedAt: joinedTime };
}

/** @param {string} [sampleOrigin] */
export function renderNewsletterNotification(key, joinedAt, sampleOrigin) {
  const joinedLabel = philippineTimeLabel(joinedAt);
  if (!joinedLabel) throw new Error('Invalid newsletter membership date.');
  return renderOwnerNotificationEmail({
    eyebrow: 'NEWSLETTER', title: 'A new newsletter subscriber',
    intro: 'A subscriber has joined the DALAYON Email List with confirmed email marketing consent.',
    sections: [{
      heading: 'Subscriber details',
      text: 'Review confirmed subscribers and subscription details in the DALAYON editor.',
      rows: [
        { label: 'Joined', value: joinedLabel },
        { label: 'Notification reference', value: ownerNotificationReference(key) },
      ],
    }],
    actions: [{ label: 'Review Subscribers', url: reviewUrl }],
    footer: 'For your privacy, subscriber information is available inside the authenticated editor.',
  }, sampleOrigin);
}

export async function handleNewsletterNotification(request, context) {
  // Production must be explicitly enabled and the deploy already published.
  // No webhook validation or provider access runs on previews.
  if (!publishedProduction(context, flagName)) return response(404);
  if (request.method !== 'POST') return response(405);

  const secret = process.env.DALAYON_KLAVIYO_WEBHOOK_SECRET?.trim();
  const listId = process.env.KLAVIYO_LIST_ID?.trim();
  const apiKey = process.env.KLAVIYO_PRIVATE_API_KEY?.trim();
  if (!webhookAuthorized(request, secret)) return response(403);
  if (!listId || !listIdPattern.test(listId) || !apiKey) return response(503);
  if (request.headers.get('content-type')?.split(';', 1)[0].toLowerCase() !== 'application/json') return response(415);
  if (Number(request.headers.get('content-length')) > 1024) return response(413);
  let payload;
  try {
    const text = await request.text();
    if (Buffer.byteLength(text) > 1024) return response(413);
    payload = JSON.parse(text);
  } catch {
    return response(400);
  }
  if (!validPayload(payload, listId)) return response(400);

  try {
    const result = await runRuntimeEvent('newsletter-notifications', context, async () => {
      const verified = await verifiedNewsletterJoin(payload.profileId, listId, apiKey);
      if (!verified) return 'ignored';
      const { key, joinedAt } = verified;
      return sendOwnerNotification({
        storeName: 'dalayon-branded-newsletter-notifications', key, kind: 'newsletter',
        subject: `New DALAYON newsletter subscriber [${ownerNotificationReference(key)}]`,
        body: renderNewsletterNotification(key, joinedAt),
      });
    });
    // Only a definitely rejected send may be retried. Unknown delivery must
    // not trigger a duplicate even if the originating flow retries it.
    if (result === 'unknown') console.warn('Newsletter owner notification delivery is uncertain.');
    return response(result === 'rejected' ? 503 : 204);
  } catch {
    return response(503);
  }
}
