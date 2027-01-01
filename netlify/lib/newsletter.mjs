import { createHash } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { providerApiVersions } from '../../src/lib/provider-compatibility.mjs';

const api = 'https://a.klaviyo.com/api/';
const uncertainRequestCooldown = 30 * 60 * 1000;

export function newsletterEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : undefined;
}

export function newsletterAttemptId(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)
    ? value : undefined;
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
      revision: providerApiVersions.klaviyo,
    },
    requests: getStore({ name: 'newsletter-signup-requests', consistency: 'strong' }),
    previousConfirmations: new Set(process.env.NEWSLETTER_PREVIOUS_CONFIRMATIONS?.split(/\s+/)),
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

async function newsletterMembership(email, { listId, headers }) {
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
}

function canRetryUncertainRequest(entry, attemptId, submissionId, submittedAt) {
  const previous = entry.metadata ?? {};
  // Replays of the same verified submission must never trigger another uncertain send.
  if ((!attemptId && !submissionId) || (attemptId && attemptId === previous.attemptId)
    || (submissionId && submissionId === previous.submissionId)) return false;
  if (Number.isFinite(previous.startedAt)) {
    const retryAfter = previous.startedAt + uncertainRequestCooldown;
    return Date.now() >= retryAfter && (!Number.isFinite(submittedAt) || submittedAt >= retryAfter);
  }

  // Older processing entries have no timestamp or submission ID. A new, distinct browser
  // attempt can recover them after checking Klaviyo again. A replay without a token cannot.
  return Boolean(attemptId);
}

export async function forwardNewsletterSignup(email, settings, attemptId, submissionId, submittedAt) {
  const { listId, requests } = settings;
  const key = requestKey(email, listId);
  if (settings.previousConfirmations.has(key)) return 'pending';
  const entry = await requests.getWithMetadata(key);
  if (entry?.data === 'requested') return 'pending';
  if (entry?.data === 'processing' && !canRetryUncertainRequest(entry, attemptId, submissionId, submittedAt)) return 'processing';
  if (entry && !['reserved', 'captured', 'failed', 'processing'].includes(entry.data)) return 'processing';

  // The verified Forms event is the authority for a signup. Previous unverified reservations
  // cannot prevent a valid submission from requesting confirmation. Always recheck membership
  // before retrying because an earlier ambiguous response may already have been accepted.
  const membership = await newsletterMembership(email, settings);
  if (membership) return membership;
  return requestConfirmation(email, settings, key, entry, attemptId, submissionId);
}

async function writeRequest(requests, key, value, entry, metadata) {
  if (entry && !entry.etag) throw new Error('Newsletter request is missing its version.');
  const condition = entry ? { onlyIfMatch: entry.etag } : { onlyIfNew: true };
  return requests.set(key, value, { ...condition, metadata });
}

async function requestConfirmation(email, { listId, headers, requests }, key, entry, attemptId, submissionId) {
  // Claim the request before contacting Klaviyo so concurrent form events can send only once.
  const metadata = { attemptId: attemptId ?? null, submissionId: submissionId ?? null, startedAt: Date.now() };
  let claim = await writeRequest(requests, key, 'processing', entry, metadata);
  if (!claim.modified && entry?.data === 'reserved') {
    // Acknowledgment can move the same reservation to captured while the event is claiming it.
    const current = await requests.getWithMetadata(key);
    if (current?.data === 'captured' && current.metadata?.attemptId === entry.metadata?.attemptId) {
      claim = await writeRequest(requests, key, 'processing', current, metadata);
    }
  }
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
    const { modified } = await requests.set(key, 'requested', { onlyIfMatch: claim.etag, metadata });
    if (!modified) throw new Error('Could not record the accepted Klaviyo newsletter request.');
    return 'requested';
  }

  // A rejected request can be retried. A timeout or server error may have queued the email,
  // so leave the timestamped processing claim for the cooldown and membership recheck.
  if ([400, 401, 403, 404, 422, 429].includes(response.status)) {
    await requests.set(key, 'failed', { onlyIfMatch: claim.etag, metadata });
  }
  throw new Error(`Klaviyo newsletter signup returned HTTP ${response.status}.`);
}

async function callKlaviyo(url, options) {
  try {
    return await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(6_000) });
  } catch {
    throw new Error('Klaviyo newsletter request could not be completed.');
  }
}
