import type { APIRoute } from 'astro';
import { getStore } from '@netlify/blobs';
import { isUpdatePreview } from '../lib/update-preview';
import { gitCommit, type SystemUpdateBuild } from '../lib/system-updates';
import { getPreviewUser, previewCookie } from './cloud-preview-auth';
import { getSystemUpdateActionAvailability, dispatchSystemUpdate, parseSystemUpdateAction, systemUpdateActionsToken, validateSystemUpdateAction } from './system-update-actions';
import { loadSystemUpdateStatus } from './system-updates';
import { loadSystemUpdateSecurityAudit } from './system-update-monitor';
import { createOwnerCloudApprovalApi } from '../../scripts/cloud-update-approvals.mjs';

export const prerender = false;
declare const __DALAYON_SYSTEM_UPDATE_BUILD__: SystemUpdateBuild;

const headers = { 'Cache-Control': 'private, no-store, no-transform', 'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };
const respond = (status: number, message: string, details?: { runId?: number; baseSha?: string }) => Response.json({ message, ...details }, { status, headers });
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
      Number(request.headers.get('content-length')) > 512) return respond(400, 'Invalid update request.');
  const action = parseSystemUpdateAction(await request.text());
  if (!action) return respond(400, 'Invalid update request.');
  if (dispatching) return respond(409, 'An update request is already being submitted. Refresh the status.');
  dispatching = true;
  try {
    // Always obtain fresh source/QA evidence before dispatch. The workflows
    // independently recheck the exact branch, owner, immutable tree and QA.
    const status = action.action === 'owner-cancel-version' ? undefined : await loadSystemUpdateStatus(build);
    const audit = action.action === 'prepare-maintenance' && action.mode === 'security' && status?.currentMain ? await loadSystemUpdateSecurityAudit(status.currentMain) : undefined;
    const unavailable = status && validateSystemUpdateAction(action, status, audit);
    if (unavailable) return respond(status?.currentMain && status.githubState === 'available' ? 409 : 503, unavailable);
    const versionAction = action.action === 'owner-approve-version' || action.action === 'owner-cancel-version';
    const claim = action.action === 'prepare-maintenance' ? 'prepare' : versionAction ? `${action.action}:${action.name}` : action.action;
    if (!await claimAction(claim)) return respond(409, 'An update request was recently submitted. Check the workflow before retrying.');
    // Retraction must work independently of upstream release or test status.
    const currentMain = action.action === 'owner-cancel-version' ? await createOwnerCloudApprovalApi(token).request('/git/ref/heads/main')
      .then(ref => gitCommit(ref?.object?.sha)).catch(() => undefined) : status?.currentMain;
    const dispatched = await dispatchSystemUpdate(action, token, fetch, currentMain);
    if (!dispatched) return respond(503, 'GitHub could not accept the request. Check the Actions connection.');
    const confirmations = { prepare: 'Update review started. Check the testing progress shortly.',
      'prepare-maintenance': 'Maintenance preparation started. The workflow will review the requested scope and run compatibility tests for any prepared candidate.',
      'owner-approve-version': 'Approval submitted for this exact version. Cloud checks can start after the release waiting period.',
      'owner-cancel-version': 'Cancellation submitted. Check the update status to confirm it was recorded.',
      retest: 'Exact retest requested. Check the new compatibility test results before deciding on approval.',
      approve: 'Private staging approval submitted. Check the staging results shortly.',
      'stage-major': 'Major update private staging approval submitted. Check the staging results shortly.',
      'stage-compiler': 'Compiler migration private staging approval submitted. Check the staging results shortly.',
      'review-actions': 'Infrastructure review started. Check the exact workflow results shortly.',
      'apply-release': 'Final release approval submitted. Verify the guarded workflow result and the new private Ready deployment. Website publication remains separate.',
      'prepare-release': 'Private release preparation submitted. Review the isolated candidate and its new tests before applying it to main.' };
    return respond(202, confirmations[action.action], { ...dispatched, baseSha: currentMain });
  } catch {
    return respond(503, 'The request could not be confirmed. Check the workflow status before retrying.');
  } finally { dispatching = false; }
};
