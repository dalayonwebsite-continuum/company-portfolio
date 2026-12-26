import type { APIRoute } from 'astro';
import type { SystemUpdateBuild } from '../lib/system-updates';
import { getSystemUpdateAttention } from '../lib/system-update-monitor';
import { getPreviewUser, isEditorProjectAdmin, previewCookie } from './cloud-preview-auth';
import { getSystemUpdateStatus } from './system-updates';
import { loadSystemUpdateSecurityAudit } from './system-update-monitor';

declare const __DALAYON_SYSTEM_UPDATE_BUILD__: SystemUpdateBuild;
export const prerender = false;

const headers = {
  'Cache-Control': 'private, no-store, no-transform',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

export const GET: APIRoute = async ({ cookies, request }) => {
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    return Response.json({ message: 'Open System Updates from TinaCMS.' }, { status: 403, headers });
  }
  if (!import.meta.env.DEV) {
    const token = cookies.get(previewCookie)?.value;
    const user = token ? await getPreviewUser('Bearer ' + token) : undefined;
    if (!user) return Response.json({ message: 'Sign in to TinaCMS.' }, { status: 401, headers });
    if (!isEditorProjectAdmin(user)) return Response.json({ message: 'System Updates is available to project administrators.' }, { status: 403, headers });
  }
  const build = __DALAYON_SYSTEM_UPDATE_BUILD__;
  const status = await getSystemUpdateStatus(build).catch(() => undefined);
  const auditedSha = status?.currentMain ?? build.commit;
  const security = auditedSha ? await loadSystemUpdateSecurityAudit(auditedSha).catch(() => undefined) : undefined;
  const { count, incomplete } = getSystemUpdateAttention(status, security);
  return Response.json({ count, incomplete, computedAt: status?.checkedAt ?? new Date().toISOString() }, { headers });
};
