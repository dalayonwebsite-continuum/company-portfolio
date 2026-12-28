import type { APIRoute } from 'astro';
import { providerApiVersions } from '../lib/provider-compatibility.mjs';

export const prerender = false;

export function klaviyoListSettings() {
  return {
    apiKey: process.env.KLAVIYO_PRIVATE_API_KEY?.trim(),
    listId: process.env.KLAVIYO_LIST_ID?.trim(),
  };
}

export const GET: APIRoute = async () => {
  const { apiKey, listId } = klaviyoListSettings();
  const headers = { 'Cache-Control': 'private, no-store' };
  const result = (state: string, message: string) => Response.json({ state, message }, { headers });

  if (!apiKey || !listId) {
    return result('missing', 'Set the private API key and newsletter list ID in Netlify, then build the site again.');
  }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(listId)) {
    return result('failed', 'Check that the Netlify list setting contains the Klaviyo list ID.');
  }

  try {
    const response = await fetch('https://a.klaviyo.com/api/lists/' + listId, {
      headers: {
        Authorization: 'Klaviyo-API-Key ' + apiKey,
        Accept: 'application/vnd.api+json',
        revision: providerApiVersions.klaviyo,
      },
      redirect: 'error',
      signal: AbortSignal.timeout(6_000),
    });
    if (response.status === 401 || response.status === 403) {
      return result('failed', 'Klaviyo denied access. Check the key and its lists:read permission.');
    }
    if (response.status === 404) {
      return result('failed', 'Klaviyo could not find that list. Check the list ID and account.');
    }
    if (response.ok) {
      const body = await response.json();
      const name = body?.data?.attributes?.name;
      if (typeof name === 'string' && name.trim()) return result('verified', name.trim());
    }
  } catch {
    // The response stays useful if the provider is down or the request times out.
  }

  return result('failed', 'Klaviyo could not be reached or returned an invalid response. Try again shortly.');
};
