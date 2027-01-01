import { automationDefinitions, automationOutcomes, type AutomationDaily, type AutomationRun } from '../lib/automation-settings';
import { systemUpdateRepository } from '../lib/system-updates';
import { githubSystemUpdateReadFetcher } from './system-update-read';

export const githubAutomationApi = `https://api.github.com/repos/${systemUpdateRepository}`;
const github = `https://github.com/${systemUpdateRepository}`;
const dayMs = 86_400_000;

export function automationDay(value: number | string) {
  return new Date((typeof value === 'string' ? Date.parse(value) : value) + 8 * 3_600_000).toISOString().slice(0, 10);
}

export function automationDate(value: unknown) {
  return typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : undefined;
}

export function automationObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function automationList(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }

export function automationText(value: unknown, limit = 200) {
  return typeof value === 'string' ? value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, limit) : '';
}

export function emptyAutomationDay(day: string, featureId: string): AutomationDaily {
  return { day, featureId, success: 0, failed: 0, blocked: 0, waiting: 0, skipped: 0, canceled: 0,
    running: 0, unknown: 0, durationMs: 0, durationCount: 0 };
}

export function aggregateAutomationRuns(runs: AutomationRun[]): AutomationDaily[] {
  const days = new Map<string, AutomationDaily>();
  const seen = new Set<string>();
  for (const run of runs) {
    if (seen.has(`${run.featureId}:${run.id}`)) continue;
    seen.add(`${run.featureId}:${run.id}`);
    const day = automationDay(run.startedAt);
    const key = `${day}:${run.featureId}`;
    const summary = days.get(key) ?? emptyAutomationDay(day, run.featureId);
    summary[run.outcome]++;
    if (typeof run.durationMs === 'number' && Number.isFinite(run.durationMs) && run.durationMs >= 0) {
      summary.durationMs += run.durationMs;
      summary.durationCount++;
    }
    if (typeof run.count === 'number' && Number.isSafeInteger(run.count) && run.count >= 0) {
      summary.workCount = (summary.workCount ?? 0) + run.count;
      summary.workCountRuns = (summary.workCountRuns ?? 0) + 1;
    }
    days.set(key, summary);
  }
  return [...days.values()];
}

export async function readAutomationJson(path: string, fetcher = githubSystemUpdateReadFetcher()) {
  try {
    const response = await fetcher(`${githubAutomationApi}${path}`, { signal: AbortSignal.timeout(6_000), redirect: 'error',
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'DALAYON-Automation-Settings' } });
    return { status: response.status, value: response.ok ? await response.json() as unknown : undefined };
  } catch { return { status: 0, value: undefined }; }
}

type ProviderRun = AutomationRun & { event: string; branch: string; attempt: number; runId: number; substantiveVerified?: boolean };

export function githubAutomationRun(featureId: string, workflow: string, value: unknown): ProviderRun | undefined {
  const raw = automationObject(value);
  const attempt = Number(raw.run_attempt), id = Number(raw.id);
  const startedAt = automationDate(raw.run_started_at) ?? automationDate(raw.created_at);
  if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(attempt) || attempt < 1 || !startedAt ||
    automationObject(raw.head_repository).full_name !== systemUpdateRepository ||
    typeof raw.path !== 'string' || raw.path.split('@', 1)[0] !== `.github/workflows/${workflow}`) return undefined;
  const completed = raw.status === 'completed';
  const finishedAt = completed ? automationDate(raw.updated_at) : undefined;
  const duration = finishedAt ? Date.parse(finishedAt) - Date.parse(startedAt) : undefined;
  const conclusion = String(raw.conclusion ?? 'unknown');
  const outcome: AutomationRun['outcome'] = !completed ? 'running' : conclusion === 'success' ? 'success' :
    ['failure', 'timed_out', 'startup_failure'].includes(conclusion) ? 'failed' : conclusion === 'cancelled' ? 'canceled' :
    conclusion === 'skipped' ? 'skipped' : conclusion === 'action_required' ? 'blocked' : 'unknown';
  const branch = automationText(raw.head_branch, 150), event = automationText(raw.event, 50);
  const pull = automationObject(automationList(raw.pull_requests)[0]);
  const pullNumber = Number(pull.number);
  const label = event === 'pull_request' && Number.isSafeInteger(pullNumber) && pullNumber > 0 ? `PR #${pullNumber}` : branch;
  const requestId = /^Automation run ([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/.exec(automationText(raw.display_title))?.[1];
  return { id: `github-${id}-${attempt}`, runId: id, attempt, featureId, startedAt, finishedAt, outcome, event, branch,
    ...(requestId && event === 'workflow_dispatch' && branch === 'main' ? { requestId } : {}),
    url: `${github}/actions/runs/${id}`, ...(duration !== undefined && duration >= 0 ? { durationMs: duration } : {}),
    reason: `${label ? `${label} · ` : ''}${event.replaceAll('_', ' ') || 'workflow'} · ${completed ? conclusion.replaceAll('_', ' ') : 'in progress'}` };
}

type RunPage = { items: unknown[]; total: number; ok: boolean };

async function readRunPage(workflow: string, firstDay: string, lastDay: string, page: number, fetcher: typeof fetch): Promise<RunPage> {
  const query = new URLSearchParams({ per_page: '100', page: String(page), created: `${firstDay}..${lastDay}` });
  const result = await readAutomationJson(`/actions/workflows/${workflow}/runs?${query}`, fetcher);
  const body = automationObject(result.value);
  const total = Number(body.total_count);
  return { items: automationList(body.workflow_runs), total, ok: result.status === 200 && Number.isSafeInteger(total) && total >= 0 && Array.isArray(body.workflow_runs) };
}

/** GitHub search caps a filtered Actions result at 1,000 runs. Split busy date ranges. */
async function workflowHistory(workflow: string, first: number, last: number, fetcher: typeof fetch, deadline: number): Promise<{ items: unknown[]; partial: boolean }> {
  if (Date.now() >= deadline) return { items: [], partial: true };
  const day = (value: number) => new Date(value).toISOString().slice(0, 10);
  const page = await readRunPage(workflow, day(first), day(last), 1, fetcher);
  if (!page.ok) return { items: [], partial: true };
  if (page.total > 900 && first < last) {
    const middle = first + Math.floor((last - first) / dayMs / 2) * dayMs;
    // Work from the most recent half so a provider deadline still leaves current evidence visible.
    const recent = await workflowHistory(workflow, middle + dayMs, last, fetcher, deadline);
    const older = await workflowHistory(workflow, first, middle, fetcher, deadline);
    return { items: [...recent.items, ...older.items], partial: recent.partial || older.partial };
  }
  const items = [...page.items];
  let partial = page.total > 1_000;
  const pages = Math.min(10, Math.ceil(page.total / 100));
  for (let index = 2; index <= pages; index += 3) {
    if (Date.now() >= deadline) { partial = true; break; }
    const results = await Promise.all(Array.from({ length: Math.min(3, pages - index + 1) }, (_, offset) =>
      readRunPage(workflow, day(first), day(last), index + offset, fetcher)));
    for (const result of results) {
      if (result.ok) items.push(...result.items);
      else partial = true;
    }
  }
  return { items, partial };
}

const substantiveSteps: Record<string, string> = {
  'typescript-monitor': 'Inspect official toolchain releases and tracked issues',
  'typescript-candidate': 'Verify monitor identity and current compatibility evidence',
  'tina-release-monitor': 'Check the npm registry',
  'technology-review': 'Review compatible requests and notify owner only after exact QA',
  'cloud-updates': 'Reconcile immutable approval, tests and protected release',
};

async function verifyRunSteps(run: ProviderRun, fetcher: typeof fetch) {
  const result = await readAutomationJson(`/actions/runs/${run.runId}/attempts/${run.attempt}/jobs?per_page=100`, fetcher);
  if (result.status !== 200) return;
  const jobs = automationList(automationObject(result.value).jobs).map(automationObject);
  const steps = jobs.flatMap(job => automationList(job.steps).map(automationObject));
  const gate = steps.find(step => step.name === 'Check automation schedule');
  const substantive = steps.find(step => step.name === substantiveSteps[run.featureId]);
  if (gate?.conclusion === 'success' && substantive?.conclusion === 'skipped' && run.outcome === 'success') {
    run.outcome = 'skipped'; run.reason = 'The automation schedule or source check intentionally skipped execution.';
    run.substantiveVerified = true; delete run.durationMs;
    return;
  }
  if (substantive?.conclusion === 'success') run.substantiveVerified = true;
  const job = jobs.find(item => ['failure', 'timed_out'].includes(String(item.conclusion)));
  if (!job) return;
  const step = automationList(job.steps).map(automationObject).find(item => ['failure', 'timed_out'].includes(String(item.conclusion)));
  const detail = [automationText(job.name, 100), automationText(step?.name, 100)].filter(Boolean).join(' · ');
  if (detail) run.reason = `${run.branch ? `${run.branch} · ` : ''}${detail}`;
}

async function dependencyProposals(firstDay: string, fetcher: typeof fetch) {
  const result = await readAutomationJson('/pulls?state=all&sort=created&direction=desc&per_page=100', fetcher);
  const pulls = automationList(result.value).map(automationObject).filter(pull => automationObject(pull.user).login === 'dependabot[bot]' &&
    automationObject(automationObject(pull.head).repo).full_name === systemUpdateRepository && String(automationObject(pull.head).ref).startsWith('dependabot/'));
  const proposals: AutomationRun[] = [];
  for (const pull of pulls) {
    const startedAt = automationDate(pull.created_at), number = Number(pull.number);
    if (!startedAt || automationDay(startedAt) < firstDay || !Number.isSafeInteger(number) || number < 1) continue;
    proposals.push({ id: `proposal-${number}`, featureId: 'dependabot', startedAt, outcome: 'waiting',
      reason: `Proposal #${number} · ${automationText(pull.title, 140)} · ${pull.state === 'open' ? 'open for review' : 'closed'}`,
      url: `${github}/pull/${number}` });
  }
  const previewChecks = await Promise.all(pulls.filter(pull => pull.state === 'open').slice(0, 10).map(async pull => {
    const head = automationObject(pull.head), sha = automationText(head.sha), number = Number(pull.number);
    if (!/^[a-f0-9]{40}$/.test(sha) || !Number.isSafeInteger(number) || number < 1) return undefined;
    const status = await readAutomationJson(`/commits/${sha}/status`, fetcher);
    if (status.status !== 200) return undefined;
    const check = automationList(automationObject(status.value).statuses).map(automationObject).find(item =>
      typeof item.context === 'string' && /netlify.*(?:deploy.preview|deploy-preview)/i.test(item.context) &&
      /skip|cancel|ignor/i.test(automationText(item.description)));
    const startedAt = automationDate(check?.created_at);
    if (!check || !startedAt || automationDay(startedAt) < firstDay) return undefined;
    // These exact candidate branches match the reviewed Netlify ignore rule; the
    // check is independent of the separate GitHub QA conclusion.
    const link = typeof check.target_url === 'string' && /^https:\/\/app\.netlify\.com\/projects\/dalayon-website-continuum\/deploys\/[a-f0-9]{24}$/.test(check.target_url) ? check.target_url : `${github}/pull/${number}`;
    return { id: `preview-policy-${number}-${sha}`, featureId: 'candidate-previews', startedAt, outcome: 'skipped' as const,
      reason: `PR #${number} · Dependabot preview skipped by the configured branch policy. Review GitHub QA separately.`, url: link };
  }));
  return { runs: [...proposals, ...previewChecks.filter((value): value is NonNullable<typeof value> => Boolean(value))],
    partial: result.status !== 200 || (Array.isArray(result.value) && result.value.length === 100), openCount: pulls.filter(pull => pull.state === 'open').length };
}

export async function loadAutomationProviderHistory(days: number, now = Date.now(), fetcher = githubSystemUpdateReadFetcher()) {
  const firstDay = automationDay(now - (days - 1) * dayMs);
  const first = Date.parse(`${firstDay}T00:00:00Z`) - dayMs;
  const last = Math.floor(now / dayMs) * dayMs;
  const deadline = Date.now() + 18_000;
  const definitions = automationDefinitions.filter(definition => definition.workflow);
  const [histories, proposals] = await Promise.all([
    Promise.all(definitions.map(async definition => {
      const result = await workflowHistory(definition.workflow!, first, last, fetcher, deadline);
      const runs = result.items.map(item => githubAutomationRun(definition.id, definition.workflow!, item))
        .filter((run): run is ProviderRun => Boolean(run) && automationDay(run!.startedAt) >= firstDay);
      return { id: definition.id, runs, partial: result.partial };
    })),
    dependencyProposals(firstDay, fetcher),
  ]);
  const runs = [...new Map(histories.flatMap(item => item.runs).map(run => [run.id, run])).values()];
  runs.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  // Enrich recent failures with provider-confirmed job and step names. Other
  // failures still link to the exact provider run and expose its conclusion.
  const failures = runs.filter(run => run.outcome === 'failed');
  const recentQaFailures = failures.filter(run => run.featureId === 'compatibility-qa').slice(0, 4);
  const latestFailures = definitions.flatMap(definition => failures.find(run => run.featureId === definition.id) ?? []);
  const recentGated = Object.keys(substantiveSteps).flatMap(id => runs.filter(run => run.featureId === id &&
    run.outcome === 'success' && (run.event === 'workflow_dispatch' || id === 'typescript-candidate')).slice(0, 2));
  await Promise.all([...new Set([...recentQaFailures, ...latestFailures, ...recentGated])].map(run => verifyRunSteps(run, fetcher)));
  const warnings = histories.filter(item => item.partial).map(item => `${automationDefinitions.find(feature => feature.id === item.id)?.name ?? item.id}: provider history is incomplete.`);
  if (proposals.partial) warnings.push('Dependency proposal and preview history is incomplete.');
  return { runs, proposals: proposals.runs, openCount: proposals.openCount, warnings };
}

export function validDailyOutcome(value: unknown): value is AutomationRun['outcome'] {
  return automationOutcomes.includes(value as AutomationRun['outcome']);
}
