import { forwardNewsletterSignup, newsletterAttemptId, newsletterEmail, newsletterSettings } from '../lib/newsletter.mjs';

export default async function handleSubmission(request) {
  // Netlify invokes this reserved function only for verified form submissions.
  const { payload } = await request.json();
  if (payload?.form_name !== 'newsletter') return new Response(null, { status: 204 });

  const email = newsletterEmail(payload.data?.email);
  if (!email) return new Response(null, { status: 204 });

  const attemptId = newsletterAttemptId(payload.data?.['signup-attempt']);
  const result = await forwardNewsletterSignup(email, newsletterSettings(), attemptId);
  console.info('Klaviyo newsletter submission result:', result);
  return new Response(null, { status: 204 });
}
