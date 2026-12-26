import type { APIRoute } from 'astro';
import { getPreviewUser, previewCookie } from './cloud-preview-auth';
import { enabledForHostedRun } from './privacy-retention-automation';
import { retentionReviewUrl } from './privacy-retention-email';
import { getRetentionSampleStatus, runRetentionSample } from './privacy-retention-sample';

export const prerender = false;

const headers = {
  'Cache-Control': 'private, no-store, no-transform',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

function response(data: unknown, status = 200) {
  return Response.json(data, { status, headers });
}

async function authorize({ cookies, url, request }: Parameters<APIRoute>[0]) {
  if (!enabledForHostedRun() || url.searchParams.get('qa') !== '1' || request.headers.get('sec-fetch-site') === 'cross-site') {
    return response({ message: 'Sample notifications are available only in the private hosted test workspace.' }, 403);
  }
  try {
    retentionReviewUrl(url.origin, true);
  } catch {
    return response({ message: 'Open the sample test workspace from the DALAYON editor.' }, 403);
  }
  const token = cookies.get(previewCookie)?.value;
  const user = token ? await getPreviewUser('Bearer ' + token) : undefined;
  if (!user?.verified || user.enabled === false) return response({ message: 'Sign in to TinaCMS.' }, 401);
  const ownerId = process.env.TINA_FOLDER_OWNER_ID?.trim();
  if (!ownerId || user.id !== ownerId) return response({ message: 'Only the verified DALAYON owner can send a sample notification.' }, 403);
  return undefined;
}

export const GET: APIRoute = async context => {
  const rejected = await authorize(context);
  if (rejected) return rejected;
  try {
    return response(await getRetentionSampleStatus(context.url.origin));
  } catch {
    return response({ message: 'Sample notification status is unavailable. Refresh to try again.' }, 503);
  }
};

export const POST: APIRoute = async context => {
  // Only the same-origin explicit QA action can claim and send the fixed sample.
  if (context.request.headers.get('origin') !== context.url.origin) {
    return response({ message: 'Send the sample from the private TinaCMS test workspace.' }, 403);
  }
  const rejected = await authorize(context);
  if (rejected) return rejected;
  if (context.request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return response({ message: 'Invalid sample notification request.' }, 400);
  }
  try {
    const body = await context.request.text();
    const input = body.length <= 64 ? JSON.parse(body) : undefined;
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 0) {
      return response({ message: 'The sample record and mailbox are fixed.' }, 400);
    }
  } catch {
    return response({ message: 'Invalid sample notification request.' }, 400);
  }
  try {
    const { outcome, status } = await runRetentionSample(context.url.origin);
    return response(status, outcome === 'duplicate' ? 409 : outcome === 'unavailable' ? 503 : 200);
  } catch {
    return response({ message: 'Sample notification could not be confirmed. Refresh status before sending again.' }, 503);
  }
};
