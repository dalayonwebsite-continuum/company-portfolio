import { runRetentionAutomation } from '../../src/editor/privacy-retention-automation';
import { runScheduledAutomation, runtimePublishedProduction } from '../lib/automation-runtime.mjs';

// Poll the owner-controlled schedule at minute resolution. The default
// occurrence is midnight UTC (8 AM in the Philippines).
export const config = { schedule: '* * * * *' };

export default async function checkPrivacyRetention(_request: Request, context: unknown) {
  if (!runtimePublishedProduction(context)) return new Response(null, { status: 204 });
  try {
    const outcome = await runScheduledAutomation('privacy-retention', context, async budget => (await runRetentionAutomation(budget)).outcome);
    if (outcome === 'failed' || outcome === 'delivery-unknown') {
      console.warn('DALAYON retention check needs attention. Review the automation status in TinaCMS.');
      return new Response(null, { status: 503 });
    }
    return new Response(null, { status: 204 });
  } catch {
    console.warn('DALAYON retention check could not complete. Review the automation status in TinaCMS.');
    return new Response(null, { status: 503 });
  }
}
