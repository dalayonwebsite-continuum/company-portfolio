import type { APIRoute } from 'astro';
import { getPreviewUser, isEditorProjectAdmin, previewCookie } from './cloud-preview-auth';
import { getGmailActivity } from './gmail-activity';

export const prerender = false;

export const GET: APIRoute = async ({ cookies }) => {
  const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
  const token = cookies.get(previewCookie)?.value;
  const user = !import.meta.env.DEV && token ? await getPreviewUser(`Bearer ${token}`) : undefined;
  if (!user) return new Response(null, { status: 401, headers });
  if (!isEditorProjectAdmin(user)) return new Response(null, { status: 403, headers });

  const { totalUnread } = await getGmailActivity('inbox', null);
  return totalUnread === undefined ? new Response(null, { status: 503, headers }) : Response.json({ totalUnread }, { headers });
};
