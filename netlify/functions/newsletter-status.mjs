import { randomUUID } from 'node:crypto';
import { newsletterAttemptId, newsletterEmail } from '../lib/newsletter.mjs';

export const config = {
  rateLimit: { windowLimit: 12, windowSize: 60, aggregateBy: ['ip'] },
};

export default async function checkNewsletterStatus(request) {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });

  const data = await request.json().catch(() => null);
  const email = newsletterEmail(data?.email);
  const attemptId = newsletterAttemptId(data?.attemptId);
  if (!email || (data.attemptId !== undefined && !attemptId) || (attemptId && data.reserve === true)) {
    return new Response(null, { status: 400 });
  }

  const headers = { 'Cache-Control': 'no-store' };
  // The preflight only issues a unique attempt ID. It must be indistinguishable for
  // current, former and prospective subscribers, and cannot trigger a confirmation email.
  if (data.reserve === true) return Response.json({ status: 'new', attemptId: randomUUID() }, { headers });
  // Older pages can still poll, but an unauthenticated request cannot learn a person's consent status.
  if (attemptId) return Response.json({ status: 'processing' }, { headers });
  return new Response(null, { status: 400, headers });
}
