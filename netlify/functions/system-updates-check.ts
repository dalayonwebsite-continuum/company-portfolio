import lock from '../../package-lock.json';
import { systemUpdateBuildFromLock } from '../../src/lib/system-updates';
import { loadSystemUpdateStatus } from '../../src/editor/system-updates';
import { runSystemUpdateMonitor } from '../../src/editor/system-update-monitor';

// 9:30 AM Philippine time, after the independent GitHub advisory workflow.
export const config = { schedule: '30 1 * * *' };

export default async function checkSystemUpdates(_request: Request, context: unknown) {
  try {
    const outcome = await runSystemUpdateMonitor(context, () => loadSystemUpdateStatus(systemUpdateBuildFromLock(lock, {
      branch: process.env.BRANCH, commit: process.env.COMMIT_REF, context: process.env.CONTEXT,
    })));
    if (outcome === 'failed' || outcome === 'unknown') return new Response(null, { status: 503 });
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
