import { forwardNewsletterSignup, newsletterAttemptId, newsletterEmail, newsletterSettings } from '../lib/newsletter.mjs';
import { isNewsletterFormName } from '../../src/lib/newsletter-form.mjs';
import { notifyVerifiedContact } from '../lib/branded-inquiry.mjs';
import { runRuntimeEvent, runtimePublishedProduction } from '../lib/automation-runtime.mjs';

export default async function handleSubmission(request, context) {
  // Netlify invokes this reserved function only for verified form submissions.
  const { payload } = await request.json();
  if (!isNewsletterFormName(payload?.form_name)) {
    const result = await notifyVerifiedContact(payload, context);
    if (result === 'rejected' || result === 'unknown') console.warn('DALAYON inquiry notification result:', result);
    else if (result !== 'ignored') console.info('DALAYON inquiry notification result:', result);
    // Netlify retains the inquiry independently of its notification delivery.
    return new Response(null, { status: result === 'rejected' ? 503 : 204 });
  }
  if (payload.data?.['bot-field']) {
    return new Response(null, { status: 204 });
  }

  const email = newsletterEmail(payload.data?.email);
  if (!email) return new Response(null, { status: 204 });

  const attemptId = newsletterAttemptId(payload.data?.['signup-attempt']);
  const submissionId = typeof payload.id === 'string' && payload.id.length <= 128 ? payload.id : undefined;
  const submittedAt = typeof payload.created_at === 'string' ? Date.parse(payload.created_at) : undefined;
  const forward = () => forwardNewsletterSignup(email, newsletterSettings(), attemptId, submissionId, submittedAt);
  const result = await (runtimePublishedProduction(context) ? runRuntimeEvent('newsletter-forwarding', context, forward) : forward());
  console.info('Klaviyo newsletter submission result:', result);
  return new Response(null, { status: 204 });
}
