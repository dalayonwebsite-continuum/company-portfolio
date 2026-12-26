import type { APIRoute } from 'astro';
import { getPreviewUser, previewCookie } from './cloud-preview-auth';
import { appNotificationSampleKinds, type AppNotificationSampleKind } from '../lib/app-notification-sample-types';
import { getAppNotificationSamples, isAppNotificationSamplePreview, runAppNotificationSample } from './app-notification-sample';

export const prerender = false;

const headers = {
  'Cache-Control': 'private, no-store, no-transform', 'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
};

function response(data: unknown, status = 200) {
  return Response.json(data, { status, headers });
}

async function authorize({ cookies, url, request }: Parameters<APIRoute>[0]) {
  if (!isAppNotificationSamplePreview(url.origin) || url.searchParams.get('qa') !== '1' || request.headers.get('sec-fetch-site') === 'cross-site') {
    return response({ message: 'Sample notifications are available only in the private hosted test workspace.' }, 403);
  }
  const token = cookies.get(previewCookie)?.value;
  const user = token ? await getPreviewUser('Bearer ' + token) : undefined;
  if (!user?.verified || user.enabled === false) return response({ message: 'Sign in to TinaCMS.' }, 401);
  const ownerId = process.env.TINA_FOLDER_OWNER_ID?.trim();
  if (!ownerId || user.id !== ownerId) return response({ message: 'Only the verified DALAYON owner can send sample notifications.' }, 403);
  return undefined;
}

export const GET: APIRoute = async context => {
  const rejected = await authorize(context);
  if (rejected) return rejected;
  try {
    return response(await getAppNotificationSamples(context.url.origin));
  } catch {
    return response({ message: 'Sample notification status is unavailable. Refresh to try again.' }, 503);
  }
};

export const POST: APIRoute = async context => {
  if (context.request.headers.get('origin') !== context.url.origin) {
    return response({ message: 'Send the sample from the private TinaCMS test workspace.' }, 403);
  }
  const rejected = await authorize(context);
  if (rejected) return rejected;
  if (context.request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json' || Number(context.request.headers.get('content-length')) > 128) {
    return response({ message: 'Invalid sample notification request.' }, 400);
  }
  let kind: AppNotificationSampleKind;
  try {
    const body = await context.request.text();
    const input = body.length <= 128 ? JSON.parse(body) : undefined;
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 1 ||
      !appNotificationSampleKinds.includes(input.kind)) {
      return response({ message: 'The sample record and mailbox are fixed. Choose one sample notification.' }, 400);
    }
    kind = input.kind;
  } catch {
    return response({ message: 'Invalid sample notification request.' }, 400);
  }
  try {
    const result = await runAppNotificationSample(kind, context.url.origin);
    return response(result.response, result.outcome === 'duplicate' ? 409 : result.outcome === 'unavailable' ? 503 : 200);
  } catch {
    return response({ message: 'Sample notification could not be confirmed. Refresh status before sending again.' }, 503);
  }
};
