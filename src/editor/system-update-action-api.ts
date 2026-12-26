import type { APIRoute } from 'astro';
import { getStore } from '@netlify/blobs';
import { isUpdatePreview } from '../lib/update-preview';
import type { SystemUpdateBuild } from '../lib/system-updates';
import { getPreviewUser, previewCookie } from './cloud-preview-auth';
import { getSystemUpdateActionAvailability, dispatchSystemUpdate, parseSystemUpdateAction, systemUpdateActionsToken } from './system-update-actions';
import { loadSystemUpdateStatus } from './system-updates';

export const prerender = false;
declare const __DALAYON_SYSTEM_UPDATE_BUILD__: SystemUpdateBuild;

const headers = { 'Cache-Control': 'private, no-store, no-transform', 'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };
const respond = (status: number, message: string) => Response.json({ message }, { status, headers });
let dispatching = false;

async function claimAction(action: string) {
  const store = getStore({ name: 'dalayon-system-update-action-claims', consistency: 'strong' });
  const previous = await store.getWithMetadata(action, { type: 'json' });
  const now = Date.now();
  if (previous && (typeof previous.data?.at !== 'number' || !previous.etag || now - previous.data.at < 120_000)) return false;
  const result = await store.setJSON(action, { at: now }, previous ? { onlyIfMatch: previous.etag } : { onlyIfNew: true });
  return result.modified;
}

export const POST: APIRoute = async ({ request, url, cookies }) => {
  const build = __DALAYON_SYSTEM_UPDATE_BUILD__;
  if (import.meta.env.DEV || isUpdatePreview || request.headers.get('origin') !== url.origin ||
      request.headers.get('sec-fetch-site') === 'cross-site' || build.branch !== 'main' || build.context !== 'production') {
    return respond(403, 'Open System Updates from the main DALAYON editor.');
  }
  const session = cookies.get(previewCookie)?.value;
  const user = session ? await getPreviewUser(`Bearer ${session}`) : undefined;
  if (!user?.verified || user.enabled === false) return respond(401, 'Sign in to TinaCMS.');
  if (!process.env.TINA_FOLDER_OWNER_ID?.trim() || user.id !== process.env.TINA_FOLDER_OWNER_ID.trim()) {
    return respond(403, 'Only the verified DALAYON owner can start or approve an update.');
  }
  const token = systemUpdateActionsToken();
  if (!token || !getSystemUpdateActionAvailability(build).configured) return respond(503, 'The Actions connection is unavailable. Use the trusted GitHub workflow.');
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json' ||
      Number(request.headers.get('content-length')) > 256) return respond(400, 'Invalid update request.');
  const action = parseSystemUpdateAction(await request.text());
  if (!action) return respond(400, 'Invalid update request.');
  if (dispatching) return respond(409, 'An update request is already being submitted. Refresh the status.');
  dispatching = true;
  try {
    // Always obtain fresh source/QA evidence before dispatch. The workflows
    // independently recheck the exact branch, owner, immutable tree and QA.
    const status = await loadSystemUpdateStatus(build);
    if (!status.currentMain || status.githubState !== 'available' || status.batch.state === 'unverified') {
      return respond(503, 'The current update status could not be verified. Refresh before continuing.');
    }
    if (action.action === 'approve' && (status.batch.state !== 'ready' || status.batch.sha !== action.sha)) {
      return respond(409, 'This candidate is no longer ready for approval. Review the latest results.');
    }
    if (action.action === 'prepare' && ['preparing', 'awaiting-tests', 'testing'].includes(status.batch.state)) {
      return respond(409, 'An update batch is already being tested. Refresh to see the latest results.');
    }
    if (!await claimAction(action.action)) return respond(409, 'An update request was recently submitted. Check the workflow before retrying.');
    if (!await dispatchSystemUpdate(action, token)) return respond(503, 'GitHub could not accept the request. Check the Actions connection.');
    return respond(202, action.action === 'prepare' ? 'Update review started. Check the testing progress shortly.' :
      'Private staging approval submitted. Check the staging results shortly.');
  } catch {
    return respond(503, 'The request could not be confirmed. Check the workflow status before retrying.');
  } finally { dispatching = false; }
};
