import { newsletterEmail, newsletterSettings, newsletterStatus } from '../lib/newsletter.mjs';

export const config = {
  rateLimit: { windowLimit: 12, windowSize: 60, aggregateBy: ['ip'] },
};

export default async function checkNewsletterStatus(request) {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });

  const data = await request.json().catch(() => null);
  const email = newsletterEmail(data?.email);
  if (!email) return new Response(null, { status: 400 });

  try {
    const status = await newsletterStatus(email, newsletterSettings());
    return Response.json({ status }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    console.warn('Newsletter signup status lookup failed.');
    return new Response(null, { status: 503 });
  }
}
