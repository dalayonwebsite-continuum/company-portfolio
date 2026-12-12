import { createHash } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import type { APIRoute } from 'astro';
import { z } from 'astro/zod';
import { getPreviewUser, isEditorProjectAdmin, previewCookie } from './cloud-preview-auth';
import { countNewNewsletterSubscribers, newsletterListSettings } from './website-activity';

export const prerender = false;

const protectionHeaders = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const seenRequest = z.object({ seenThrough: z.number().int().nonnegative() });

async function subscriberWatermark(key: string, seenThrough?: number) {
  const store = getStore({ name: 'klaviyo-subscriber-views', consistency: 'strong' });
  const candidate = seenThrough ?? Date.now();
  for (let attempt = 0; attempt < 4; attempt++) {
    const existing = await store.getWithMetadata(key, { type: 'json' });
    const etag = existing?.etag;
    if (existing) {
      const saved = seenRequest.parse(existing.data).seenThrough;
      if (seenThrough === undefined || saved >= candidate) return saved;
      if (!etag) throw new Error('Subscriber view version is unavailable.');
    }
    const write = await store.setJSON(key, { seenThrough: candidate },
      etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
    if (write.modified) return candidate;
  }
  throw new Error('Another subscriber view updated the count.');
}

const handle: APIRoute = async ({ cookies, request, url }) => {
  const respond = (status: number) => new Response(null, { status, headers: protectionHeaders });
  const token = cookies.get(previewCookie)?.value;
  const user = !import.meta.env.DEV && token ? await getPreviewUser(`Bearer ${token}`) : undefined;
  if (!user) return respond(401);
  if (!isEditorProjectAdmin(user) || !user.id) return respond(403);
  const settings = newsletterListSettings();
  if (!settings) return respond(503);

  let seenThrough: number | undefined;
  if (request.method === 'POST') {
    if (request.headers.get('origin') !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site') return respond(403);
    if (request.headers.get('content-type')?.split(';', 1)[0] !== 'application/json' ||
      Number(request.headers.get('content-length')) > 512) return respond(415);
    const value = seenRequest.safeParse(await request.json().catch(() => undefined));
    const now = Date.now();
    if (!value.success || value.data.seenThrough > now + 5_000) return respond(400);
    seenThrough = Math.min(value.data.seenThrough, now);
  }

  try {
    const key = createHash('sha256').update(JSON.stringify([settings.listId, user.id])).digest('hex');
    const watermark = await subscriberWatermark(key, seenThrough);
    const newSubscribers = await countNewNewsletterSubscribers(settings, watermark);
    return Response.json({ newSubscribers }, { headers: protectionHeaders });
  } catch {
    return respond(503);
  }
};

export const GET = handle;
export const POST = handle;
