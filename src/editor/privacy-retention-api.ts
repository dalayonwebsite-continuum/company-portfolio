import type { APIRoute } from 'astro';
import { getPreviewUser, isEditorProjectAdmin, previewCookie } from './cloud-preview-auth';
import { getRetentionInventory } from './privacy-retention-inventory';

export const prerender = false;

const headers = {
  'Cache-Control': 'private, no-store, no-transform',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
};

export const GET: APIRoute = async ({ cookies, url, request }) => {
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    return Response.json({ message: 'Open Privacy & retention from TinaCMS.' }, { status: 403, headers });
  }
  if (!import.meta.env.DEV) {
    const token = cookies.get(previewCookie)?.value;
    const user = token ? await getPreviewUser('Bearer ' + token) : undefined;
    if (!user) return Response.json({ message: 'Sign in to TinaCMS.' }, { status: 401, headers });
    if (!isEditorProjectAdmin(user)) return Response.json({ message: 'Privacy & retention is available to project administrators.' }, { status: 403, headers });
  }
  try {
    const inventory = await getRetentionInventory({ qa: url.searchParams.get('qa') === '1' });
    return Response.json(inventory, { headers });
  } catch {
    // Never return provider payloads, tokens or customer identifiers as errors.
    return Response.json({ message: 'The retention inventory could not load. Refresh to try again.' }, { status: 503, headers });
  }
};
