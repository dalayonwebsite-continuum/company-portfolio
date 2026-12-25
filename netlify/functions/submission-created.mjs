import { forwardNewsletterSignup, newsletterAttemptId, newsletterEmail, newsletterSettings } from '../lib/newsletter.mjs';
import { isNewsletterFormName } from '../../src/lib/newsletter-form.mjs';

export default async function handleSubmission(request) {
  // Netlify invokes this reserved function only for verified form submissions.
  const { payload } = await request.json();
  if (!isNewsletterFormName(payload?.form_name) || payload.data?.['bot-field']) {
    return new Response(null, { status: 204 });
  }

  const email = newsletterEmail(payload.data?.email);
  if (!email) return new Response(null, { status: 204 });

  const attemptId = newsletterAttemptId(payload.data?.['signup-attempt']);
  const submissionId = typeof payload.id === 'string' && payload.id.length <= 128 ? payload.id : undefined;
  const submittedAt = typeof payload.created_at === 'string' ? Date.parse(payload.created_at) : undefined;
  const result = await forwardNewsletterSignup(email, newsletterSettings(), attemptId, submissionId, submittedAt);
  console.info('Klaviyo newsletter submission result:', result);
  return new Response(null, { status: 204 });
}
