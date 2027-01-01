import { syncContactGmail } from '../../src/editor/contact-gmail-sync';
import { runScheduledAutomation, runtimePublishedProduction } from '../lib/automation-runtime.mjs';

export const config = { schedule: '* * * * *' };

export default async function syncGmailInquiries(_request: Request, context: unknown) {
  if (!runtimePublishedProduction(context)) return new Response(null, { status: 204 });
  try {
    const outcome = await runScheduledAutomation('gmail-sync', context, budget => syncContactGmail(undefined, budget));
    if (outcome === 'unavailable' || outcome === 'failed') return new Response(null, { status: 503 });
    return new Response(null, { status: 204 });
  } catch {
    console.warn('Could not synchronize DALAYON Gmail inquiry previews. The next run will retry.');
    return new Response(null, { status: 503 });
  }
}
