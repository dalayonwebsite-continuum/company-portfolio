const api = 'https://a.klaviyo.com/api/';

export default async function handleSubmission(request) {
  // Netlify invokes this reserved function only for verified form submissions.
  const { payload } = await request.json();
  if (payload?.form_name !== 'newsletter') return new Response(null, { status: 204 });

  const email = typeof payload.data?.email === 'string' ? payload.data.email.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return new Response(null, { status: 204 });
  }

  const listId = process.env.KLAVIYO_LIST_ID?.trim();
  const apiKey = process.env.KLAVIYO_PRIVATE_API_KEY?.trim();
  if (!apiKey || !listId || !/^[A-Za-z0-9_-]{1,64}$/.test(listId)) {
    throw new Error('Newsletter forwarding requires the Klaviyo list ID and private key.');
  }

  const headers = {
    Authorization: 'Klaviyo-API-Key ' + apiKey,
    Accept: 'application/vnd.api+json',
    revision: '2026-10-15',
  };
  const emailFilter = 'equals(email,' + JSON.stringify(email) + ')';
  const profilesUrl = new URL('profiles/', api);
  profilesUrl.searchParams.set('filter', emailFilter);
  profilesUrl.searchParams.set('additional-fields[profile]', 'subscriptions');

  const lookup = await callKlaviyo(profilesUrl, 'profile lookup', { headers });
  const profiles = await lookup.json().catch(() => null);
  if (!Array.isArray(profiles?.data)) throw new Error('Klaviyo returned an invalid profile lookup.');

  // The subscribe endpoint can remove suppressions. Check existing consent before calling it.
  let hasEmailConsent = false;
  for (const profile of profiles.data) {
    const marketing = profile?.attributes?.subscriptions?.email?.marketing;
    if (typeof marketing?.can_receive_email_marketing !== 'boolean' || typeof marketing?.consent !== 'string') {
      throw new Error('Klaviyo did not return the existing profile’s email consent.');
    }
    if (!marketing.can_receive_email_marketing || marketing.consent === 'UNSUBSCRIBED'
      || marketing.suppression?.length > 0 || marketing.list_suppressions?.some(({ list_id }) => list_id === listId)) {
      console.info('Klaviyo newsletter signup skipped because of existing email consent or suppression.');
      return new Response(null, { status: 204 });
    }
    hasEmailConsent ||= marketing.consent === 'SUBSCRIBED';
  }

  if (hasEmailConsent) {
    const membersUrl = new URL(`lists/${listId}/relationships/profiles`, api);
    membersUrl.searchParams.set('filter', emailFilter);
    const membershipLookup = await callKlaviyo(membersUrl, 'newsletter membership lookup', { headers });
    const members = await membershipLookup.json().catch(() => null);
    if (!Array.isArray(members?.data)) throw new Error('Klaviyo returned an invalid newsletter membership lookup.');

    if (members.data.length > 0) {
      console.info('Klaviyo newsletter signup skipped because the address is already subscribed to the list.');
      return new Response(null, { status: 204 });
    }
  }

  const response = await callKlaviyo(new URL('profile-subscription-bulk-create-jobs/', api), 'signup', {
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
  if (response.status !== 202) throw new Error('Klaviyo returned an unexpected signup status.');

  console.info('Klaviyo accepted a newsletter signup. The list’s opt-in settings determine when it is added.');
  return new Response(null, { status: 204 });
}

async function callKlaviyo(url, operation, options) {
  let response;
  try {
    response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(6_000) });
  } catch {
    throw new Error(`Klaviyo ${operation} request could not be completed.`);
  }
  if (!response.ok) throw new Error(`Klaviyo ${operation} failed with HTTP ${response.status}.`);
  return response;
}
