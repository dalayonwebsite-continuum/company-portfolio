import type { APIRoute } from 'astro';
import { isUpdatePreview } from '../lib/update-preview';
import type { PrivacyMode } from '../lib/privacy-records';
import type { RetentionAutomationStatus } from '../lib/privacy-retention-automation-types';
import type { SystemUpdateBuild } from '../lib/system-updates';
import { getPreviewUser, isEditorProjectAdmin, previewCookie } from './cloud-preview-auth';
import { getRetentionAutomationStatus } from './privacy-retention-automation';
import { getRuntimeAutomationStatus } from '../../netlify/lib/automation-runtime.mjs';

export const prerender = false;
declare const __DALAYON_SYSTEM_UPDATE_BUILD__: SystemUpdateBuild;

const headers = {
  'Cache-Control': 'private, no-store, no-transform',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

function modeFor(url: URL): PrivacyMode {
  if (isUpdatePreview) return 'isolated';
  if (import.meta.env.DEV) return 'fixture';
  return url.searchParams.get('qa') === '1' ? 'qa' : 'hosted';
}

const syntheticStatus: RetentionAutomationStatus = {
  enabled: false,
  senderConfigured: false,
  configured: false,
  state: 'not-run',
  notification: 'not-run',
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
  const mode = modeFor(url);
  try {
    const mainProduction = mode === 'hosted' && __DALAYON_SYSTEM_UPDATE_BUILD__.branch === 'main'
      && __DALAYON_SYSTEM_UPDATE_BUILD__.context === 'production' && Boolean(__DALAYON_SYSTEM_UPDATE_BUILD__.commit);
    // Synthetic and update previews never open the production notification ledger.
    const [status, schedule] = await Promise.all([mode === 'hosted' ? getRetentionAutomationStatus() : syntheticStatus,
      mainProduction ? getRuntimeAutomationStatus('privacy-retention', { trustedProduction: true }) : undefined]);
    return Response.json({ ...status, mode, ...(schedule ? { schedule: { enabled: schedule.settings.enabled, effective: schedule.effective,
      nextRun: schedule.nextRun, complete: schedule.scheduleComplete, available: schedule.canEdit && schedule.claimAvailable } } : {}) }, { headers });
  } catch {
    return Response.json({ message: 'Automatic check status could not load. Refresh to try again.' }, { status: 503, headers });
  }
};
