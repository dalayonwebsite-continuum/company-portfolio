import { gitCommit, systemUpdateBatchApprovalWorkflow, systemUpdateBatchWorkflow, systemUpdateRepository, type SystemUpdateBuild } from '../lib/system-updates';

export type SystemUpdateAction = { action: 'prepare' } | { action: 'approve'; sha: string };

export function systemUpdateActionsToken(environment = process.env) {
  const token = environment.DALAYON_SYSTEM_UPDATE_ACTIONS_TOKEN?.trim();
  return token && token !== 'disabled' ? token : undefined;
}

export function getSystemUpdateActionAvailability(build: SystemUpdateBuild, environment = process.env) {
  return { configured: Boolean(build.branch === 'main' && build.context === 'production' && build.commit &&
    environment.PUBLIC_DALAYON_UPDATE_PREVIEW !== '1' && systemUpdateActionsToken(environment)) };
}

export function parseSystemUpdateAction(body: string): SystemUpdateAction | undefined {
  if (body.length > 256) return undefined;
  try {
    const input = JSON.parse(body);
    if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
    if (input.action === 'prepare' && Object.keys(input).length === 1) return { action: 'prepare' };
    const sha = gitCommit(input.sha);
    if (input.action === 'approve' && Object.keys(input).length === 2 && sha) return { action: 'approve', sha };
  } catch { /* Invalid JSON is rejected. */ }
  return undefined;
}

// This server-only credential can dispatch two fixed, trusted workflows. No
// client-provided ref, workflow name, repository, or arbitrary inputs are accepted.
export async function dispatchSystemUpdate(action: SystemUpdateAction, token: string, fetcher: typeof fetch = fetch) {
  const workflow = action.action === 'prepare' ? systemUpdateBatchWorkflow : systemUpdateBatchApprovalWorkflow;
  const inputs = action.action === 'approve' ? { expected_head_sha: action.sha, approve_combined_update: true } : undefined;
  const response = await fetcher(`https://api.github.com/repos/${systemUpdateRepository}/actions/workflows/${workflow}/dispatches`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'DALAYON-System-Updates' },
    body: JSON.stringify({ ref: 'main', ...(inputs ? { inputs } : {}) }),
  });
  await response.body?.cancel();
  return response.ok;
}
