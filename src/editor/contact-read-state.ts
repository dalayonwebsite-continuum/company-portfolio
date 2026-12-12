import { getStore } from '@netlify/blobs';
import type { APIRoute } from 'astro';
import { z } from 'astro/zod';
import { getPreviewUser, isEditorProjectAdmin, previewCookie } from './cloud-preview-auth';
import { contactReplyKey } from './contact-reply-thread';
import { contactSiteId } from './website-activity';

export const prerender = false;

const receiptBatchSize = 25;
const readRequest = z.object({
  inquiry: z.string().regex(/^[a-z\d_-]{1,128}$/i),
  receipts: z.array(z.string().regex(/^(?:original|email-[a-z\d_-]{1,128})$/i)).min(1).max(receiptBatchSize),
});
const protectionHeaders = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };

function readReceipts() {
  return getStore({ name: 'contact-inquiry-read-receipts', consistency: 'strong' });
}

function sitePrefix() {
  return `${contactReplyKey(contactSiteId())}/`;
}

export function contactReceiptKey(inquiry: string, receipt: string) {
  return `${sitePrefix()}${contactReplyKey(inquiry)}/${receipt}`;
}

export async function getContactReadReceipts() {
  const { blobs } = await readReceipts().list({ prefix: sitePrefix() });
  return new Set(blobs.map(({ key }) => key));
}

export async function clearContactReadReceipt(inquiry: string, receipt: string) {
  await readReceipts().delete(contactReceiptKey(inquiry, receipt));
}

export const POST: APIRoute = async ({ request, url, cookies }) => {
  const respond = (status: number) => new Response(null, { status, headers: protectionHeaders });
  if (import.meta.env.DEV || request.headers.get('origin') !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site') {
    return respond(403);
  }

  const token = cookies.get(previewCookie)?.value;
  const user = token ? await getPreviewUser(`Bearer ${token}`) : undefined;
  if (!user) return respond(401);
  if (!isEditorProjectAdmin(user)) return respond(403);
  if (request.headers.get('content-type')?.split(';', 1)[0].toLowerCase() !== 'application/json') return respond(415);
  if (Number(request.headers.get('content-length')) > 4_000) return respond(413);
  const parsed = readRequest.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) return respond(400);

  try {
    const { inquiry, receipts } = parsed.data;
    const store = readReceipts();
    await Promise.all([...new Set(receipts)].map((receipt) =>
      store.set(contactReceiptKey(inquiry, receipt), 'read', { onlyIfNew: true })));
    return respond(204);
  } catch {
    return respond(503);
  }
};
