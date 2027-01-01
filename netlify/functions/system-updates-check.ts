import lock from '../../package-lock.json';
import { systemUpdateBuildFromLock } from '../../src/lib/system-updates';
import { loadSystemUpdateStatus } from '../../src/editor/system-updates';
import { runSystemUpdateMonitor } from '../../src/editor/system-update-monitor';
import { runScheduledAutomation, runtimePublishedProduction } from '../lib/automation-runtime.mjs';

// The default remains 9:30 AM Philippine time. Optional reminders can be
// rescheduled independently of mandatory GitHub security reviews.
export const config = { schedule: '* * * * *' };

export default async function checkSystemUpdates(_request: Request, context: unknown) {
  if (!runtimePublishedProduction(context)) return new Response(null, { status: 204 });
  try {
    const outcome = await runScheduledAutomation('system-update-reminders', context, budget => runSystemUpdateMonitor(context, () => loadSystemUpdateStatus(systemUpdateBuildFromLock(lock, {
      branch: process.env.BRANCH, commit: process.env.COMMIT_REF, context: process.env.CONTEXT,
    })), budget));
    if (outcome === 'failed' || outcome === 'unknown') return new Response(null, { status: 503 });
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
