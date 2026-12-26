import { runRetentionAutomation } from '../../src/editor/privacy-retention-automation';

// Midnight UTC is 8 AM in the Philippines. Netlify runs scheduled functions
// on their schedules only for published deploys. The service also requires the
// explicit production activation setting before accessing managed records.
export const config = { schedule: '0 0 * * *' };

export default async function checkPrivacyRetention() {
  try {
    const { outcome } = await runRetentionAutomation();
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
