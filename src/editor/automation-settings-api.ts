import type { APIRoute } from 'astro';
import { getStore } from '@netlify/blobs';
import { isUpdatePreview } from '../lib/update-preview';
import type { SystemUpdateBuild } from '../lib/system-updates';
import { getPreviewUser, isEditorProjectAdmin, previewCookie } from './cloud-preview-auth';
import { loadAutomationDashboard, parseAutomationRequest, requestAutomationChange } from './automation-settings';

export const prerender = false;
declare const __DALAYON_SYSTEM_UPDATE_BUILD__: SystemUpdateBuild;

const headers = { 'Cache-Control': 'private, no-store, no-transform', 'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };

const message = (status: number, text: string) => Response.json({ message: text }, { status, headers });

function mainEditor() {
  const build = __DALAYON_SYSTEM_UPDATE_BUILD__;
  return !import.meta.env.DEV && !isUpdatePreview && build.branch === 'main' && build.context === 'production' && Boolean(build.commit);
}

function verifiedOwner(id: string | undefined) {
  const owner = process.env.TINA_FOLDER_OWNER_ID?.trim();
  return Boolean(owner && id === owner);
}

async function claimRun(featureId: string) {
  const store = getStore({ name: 'dalayon-automation-action-claims', consistency: 'strong' });
  const previous = await store.getWithMetadata(featureId, { type: 'json' });
  const now = Date.now();
  if (previous && (!previous.etag || typeof previous.data?.at !== 'number' || now - previous.data.at < 120_000)) return false;
  return (await store.setJSON(featureId, { at: now }, previous ? { onlyIfMatch: previous.etag } : { onlyIfNew: true })).modified;
}

export const GET: APIRoute = async ({ cookies, request, url }) => {
  if (request.headers.get('sec-fetch-site') === 'cross-site') return message(403, 'Open Automation Settings from TinaCMS.');
  let owner = false;
  if (!import.meta.env.DEV) {
    const session = cookies.get(previewCookie)?.value;
    const user = session ? await getPreviewUser(`Bearer ${session}`) : undefined;
    if (!user) return message(401, 'Sign in to TinaCMS.');
    if (!isEditorProjectAdmin(user)) return message(403, 'Automation Settings is available to project administrators.');
    owner = verifiedOwner(user.id);
  }
  const days = Number(url.searchParams.get('days') ?? '30');
  if (![7, 30, 90].includes(days)) return message(400, 'Choose a 7, 30 or 90-day period.');
  try {
    const live = mainEditor();
    const dashboard = await loadAutomationDashboard(days, { live, canManage: live && owner });
    return Response.json(dashboard, { headers });
  } catch { return message(503, 'Automation status could not be loaded. Refresh to try again.'); }
};

export const POST: APIRoute = async ({ cookies, request, url }) => {
  if (!mainEditor() || request.headers.get('origin') !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site') {
    return message(403, 'Open Automation Settings from the main DALAYON editor.');
  }
  const session = cookies.get(previewCookie)?.value;
  const user = session ? await getPreviewUser(`Bearer ${session}`) : undefined;
  if (!user) return message(401, 'Sign in to TinaCMS.');
  if (!verifiedOwner(user.id)) return message(403, 'Only the verified DALAYON owner can change automation settings.');
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json' ||
      Number(request.headers.get('content-length')) > 1_024) return message(400, 'Invalid automation request.');
  const action = parseAutomationRequest(await request.text());
  if (!action) return message(400, 'Invalid automation settings, schedule or action. Refresh and try again.');
  try {
    if (action.action === 'run' && !await claimRun(action.featureId)) return message(409, 'An execution was recently requested. Check the activity before trying again.');
    const result = await requestAutomationChange(action, 'verified DALAYON owner');
    return Response.json(result, { status: !result.accepted ? 409 : result.pending ? 202 : 200, headers });
  } catch (error) {
    if (error instanceof Error && /settings changed|future date/.test(error.message)) return message(409, error.message);
    return message(503, 'The automation request could not be confirmed. Check the latest activity before trying again.');
  }
};
