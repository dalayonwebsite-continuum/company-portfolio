import { getStore } from '@netlify/blobs';
import type { APIRoute } from 'astro';
import { z } from 'astro/zod';
import { getPreviewUser, isEditorProjectAdmin, previewCookie } from './cloud-preview-auth';
import { contactReplyKey } from './contact-reply-thread';
import { contactSiteId, getVerifiedContact } from './website-activity';

export const prerender = false;

const archiveRequest = z.object({ inquiry: z.string().regex(/^[a-z\d_-]{1,128}$/i), archived: z.boolean() });

function archiveStore() {
  return getStore({ name: 'contact-inquiry-archive', consistency: 'strong' });
}

function archivePrefix() {
  return `${contactReplyKey(contactSiteId())}/`;
}

export async function getArchivedContacts() {
  const prefix = archivePrefix();
  const { blobs } = await archiveStore().list({ prefix });
  return new Set(blobs.map(({ key }) => key.slice(prefix.length)));
}

export const POST: APIRoute = async ({ request, url, cookies }) => {
  const respond = (status: number) => new Response(null, {
    status, headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  });
  if (import.meta.env.DEV || request.headers.get('origin') !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site') return respond(403);
  const token = cookies.get(previewCookie)?.value;
  const user = token ? await getPreviewUser(`Bearer ${token}`) : undefined;
  if (!user) return respond(401);
  if (!isEditorProjectAdmin(user)) return respond(403);
  if (request.headers.get('content-type')?.split(';', 1)[0].toLowerCase() !== 'application/json') return respond(415);
  if (Number(request.headers.get('content-length')) > 1_000) return respond(413);
  const parsed = archiveRequest.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) return respond(400);

  const { inquiry, archived } = parsed.data;
  const { record, notice } = await getVerifiedContact(inquiry);
  if (notice) return respond(502);
  if (!record) return respond(404);
  try {
    const store = archiveStore();
    const key = archivePrefix() + contactReplyKey(inquiry);
    if (archived) await store.set(key, 'archived', { onlyIfNew: true });
    else await store.delete(key);
    return respond(204);
  } catch {
    return respond(503);
  }
};
