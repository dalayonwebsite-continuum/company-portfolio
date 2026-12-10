import { createHash } from 'node:crypto';
import { getStore } from '@netlify/blobs';

const api = 'https://a.klaviyo.com/api/';

export function newsletterEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : undefined;
}

export function newsletterSettings() {
  const listId = process.env.KLAVIYO_LIST_ID?.trim();
  const apiKey = process.env.KLAVIYO_PRIVATE_API_KEY?.trim();
  if (!apiKey || !listId || !/^[A-Za-z0-9_-]{1,64}$/.test(listId)) {
    throw new Error('Newsletter signups require the Klaviyo list ID and private key.');
  }

  return {
    listId,
    headers: {
      Authorization: 'Klaviyo-API-Key ' + apiKey,
      Accept: 'application/vnd.api+json',
      revision: '2026-10-15',
    },
    requests: getStore({ name: 'newsletter-signup-requests', consistency: 'strong' }),
  };
}

function requestKey(email, listId) {
  return createHash('sha256').update(`${listId}\n${email}`).digest('hex');
}

async function klaviyoRecords(path, filters, headers) {
  const url = new URL(path, api);
  url.search = new URLSearchParams(filters).toString();
  const response = await callKlaviyo(url, { headers });
  if (!response.ok) throw new Error(`Klaviyo newsletter lookup failed with HTTP ${response.status}.`);
  const result = await response.json();
  if (!Array.isArray(result?.data)) throw new Error('Klaviyo returned an invalid newsletter lookup.');
  if (result.links?.next) throw new Error('Klaviyo returned multiple pages for the exact email lookup.');
  return result.data;
}

export async function newsletterStatus(email, { listId, headers, requests }) {
  const filter = `equals(email,${JSON.stringify(email)})`;
  const [profiles, members] = await Promise.all([
    klaviyoRecords('profiles/', { filter, 'additional-fields[profile]': 'subscriptions' }, headers),
    klaviyoRecords(`lists/${listId}/relationships/profiles`, { filter }, headers),
  ]);

  // Klaviyo's subscribe endpoint can remove suppressions, so check consent first.
  let hasEmailConsent = false;
  let unavailable = false;
  for (const profile of profiles) {
    const marketing = profile?.attributes?.subscriptions?.email?.marketing;
    if (typeof marketing?.can_receive_email_marketing !== 'boolean' || typeof marketing?.consent !== 'string') {
      throw new Error('Klaviyo did not return the existing profile’s email consent.');
    }
    unavailable ||= !marketing.can_receive_email_marketing || marketing.consent === 'UNSUBSCRIBED'
      || marketing.suppression?.length > 0 || marketing.list_suppressions?.some(({ list_id }) => list_id === listId);
    hasEmailConsent ||= marketing.consent === 'SUBSCRIBED';
  }

  if (members.length > 0) return hasEmailConsent && !unavailable ? 'subscribed' : 'registered';
  if (unavailable) return 'unavailable';
  const request = await requests.get(requestKey(email, listId));
  if (request === null) return 'new';
  return request === 'requested' ? 'pending' : 'processing';
}

export async function forwardNewsletterSignup(email, settings) {
  const status = await newsletterStatus(email, settings);
  if (status !== 'new') return status;

  const { listId, headers, requests } = settings;
  const key = requestKey(email, listId);
  // Claim the request before contacting Klaviyo so concurrent form events can send only once.
  const claim = await requests.set(key, 'processing', { onlyIfNew: true });
  if (!claim.modified) return 'processing';

  const response = await callKlaviyo(new URL('profile-subscription-bulk-create-jobs/', api), {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/vnd.api+json' },
    body: JSON.stringify({
      data: {
        type: 'profile-subscription-bulk-create-job',
        attributes: {
          custom_source: 'DALAYON website newsletter',
          profiles: {
            data: [{
              type: 'profile',
              attributes: { email, subscriptions: { email: { marketing: { consent: 'SUBSCRIBED' } } } },
            }],
          },
        },
        relationships: { list: { data: { type: 'list', id: listId } } },
      },
    }),
  });
  if (response.status === 202) {
    const { modified } = await requests.set(key, 'requested', { onlyIfMatch: claim.etag });
    if (!modified) throw new Error('Could not record the accepted Klaviyo newsletter request.');
    return 'requested';
  }

  // Release only definite rejections. A timeout or server error may have queued the email.
  if ([400, 401, 403, 404, 422, 429].includes(response.status)) await requests.delete(key);
  throw new Error(`Klaviyo newsletter signup returned HTTP ${response.status}.`);
}

async function callKlaviyo(url, options) {
  try {
    return await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(6_000) });
  } catch {
    throw new Error('Klaviyo newsletter request could not be completed.');
  }
}
