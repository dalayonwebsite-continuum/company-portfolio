import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { automationDefinition, automationDefinitions, automationFeature, nextDefaultAutomationRun,
  type AutomationDashboard, type AutomationFeature, type AutomationRun, type AutomationSetting } from '../lib/automation-settings';
import { parseAutomationSchedule, nextScheduledOccurrence } from '../../scripts/automation-schedule.mjs';
import { getRuntimeAutomationStatus, runtimeAutomationIds, saveRuntimeAutomationSettings, validateRuntimeAutomationSettings,
  type RuntimeAutomationStatus, type RuntimeAutomationId } from '../../netlify/lib/automation-runtime.mjs';
import { githubSystemUpdateReadFetcher } from './system-update-read';
import { systemUpdateActionsToken } from './system-update-actions';
import { loadOwnerCloudUpdates } from './owner-cloud-updates';
import { loadSystemUpdateSecurityAudit } from './system-update-monitor';
import { aggregateAutomationRuns, automationDay, automationDate, automationObject, automationList, automationText,
  emptyAutomationDay, githubAutomationApi, loadAutomationProviderHistory, readAutomationJson } from './automation-provider-history';

const revisionPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const settingsRef = 'cms-migration/automation-config';
type GitHubSetting = AutomationSetting & { revision: string; updatedAt: string; lastScheduledAt?: string; lastDispatchStatus?: string };
type GitHubReceipt = { automation: string; operation: string; at: string; status: string };
type GitHubSettings = { available: boolean; configured: boolean; settings: Record<string, GitHubSetting>; receipts: GitHubReceipt[] };

function controlledGitHub(id: unknown) {
  const definition = automationDefinition(id);
  return definition?.source === 'github' && ['schedule', 'toggle'].includes(definition.control) ? definition : undefined;
}

function parseGitHubSettings(value: unknown): Omit<GitHubSettings, 'available' | 'configured'> | undefined {
  const state = automationObject(value);
  if (state.version !== 1 || !state.settings || !Array.isArray(state.requests) || state.requests.length > 100) return undefined;
  const records = automationObject(state.settings), settings: Record<string, GitHubSetting> = {};
  for (const [id, raw] of Object.entries(records)) {
    const definition = controlledGitHub(id);
    if (!definition) return undefined;
    const record = automationObject(raw);
    const parsed = parseAutomationSchedule({ enabled: record.enabled, startAt: record.startAt, frequency: record.frequency,
      ...(record.intervalMinutes !== undefined ? { intervalMinutes: record.intervalMinutes } : {}) });
    const updatedAt = automationDate(record.updatedAt), revision = automationText(record.revision);
    if (!parsed || !updatedAt || !revisionPattern.test(revision) || definition.control === 'toggle' && (parsed.startAt !== null || parsed.frequency !== 'once')) return undefined;
    settings[id] = { ...parsed, updatedAt, revision, lastScheduledAt: automationDate(record.lastScheduledAt),
      lastDispatchStatus: automationText(record.lastDispatchStatus, 40) || undefined };
  }
  const receipts = automationList(state.requests).flatMap(value => {
    const entry = automationObject(value), at = automationDate(entry.at);
    if (!at || !controlledGitHub(entry.automation) || !['save', 'run-now'].includes(String(entry.operation)) ||
      !['saved', 'dispatching', 'dispatched', 'rejected', 'unknown'].includes(String(entry.status))) return [];
    return [{ automation: String(entry.automation), operation: String(entry.operation), status: String(entry.status), at }];
  });
  if (receipts.length !== state.requests.length) return undefined;
  return { settings, receipts };
}

export async function readGitHubAutomationSettings(fetcher = githubSystemUpdateReadFetcher()): Promise<GitHubSettings> {
  const unavailable = { available: false, configured: false, settings: {}, receipts: [] };
  const [workflow, branch] = await Promise.all([
    readAutomationJson('/actions/workflows/automation-control.yml', fetcher),
    readAutomationJson(`/git/ref/heads/${settingsRef}`, fetcher),
  ]);
  const configured = workflow.status === 200 && automationObject(workflow.value).state === 'active';
  if (branch.status === 404) return { ...unavailable, available: true, configured };
  const ref = automationObject(branch.value), sha = automationText(automationObject(ref.object).sha);
  if (branch.status !== 200 || ref.ref !== `refs/heads/${settingsRef}` || !/^[a-f0-9]{40}$/.test(sha)) return unavailable;
  const file = await readAutomationJson(`/contents/automation-settings.json?ref=${sha}`, fetcher);
  const item = automationObject(file.value);
  if (file.status !== 200 || item.encoding !== 'base64' || item.type !== 'file' || typeof item.content !== 'string' || item.content.length > 120_000) return unavailable;
  try {
    const parsed = parseGitHubSettings(JSON.parse(Buffer.from(item.content, 'base64').toString('utf8')));
    return parsed ? { ...parsed, available: true, configured } : unavailable;
  } catch { return unavailable; }
}

function settingSummary(setting: AutomationSetting) {
  return setting.enabled ? `Enabled · ${setting.startAt ? setting.frequency : 'provider default'}` : 'Paused';
}

function runtimeFeature(feature: AutomationFeature, status: RuntimeAutomationStatus, canManage: boolean) {
  feature.setting = status.settings;
  feature.enabled = status.settings.enabled;
  feature.revision = status.revision;
  feature.canEdit = canManage && status.canEdit;
  feature.canRun = false;
  feature.workLabel = status.workMetric?.label;
  feature.lastRun = status.lastRun?.startedAt;
  feature.nextRun = status.effective === 'on' ? status.nextRun ?? undefined : undefined;
  feature.changes = status.changes.map(change => ({ at: change.at, summary: settingSummary(change.settings) }));
  if (status.effective === 'off') {
    feature.status = 'paused'; feature.reason = 'Paused by owner. New automatic executions remain suspended.';
  } else if (status.effective === 'unavailable') {
    feature.status = 'unavailable'; feature.reason = status.notice ?? 'Runtime configuration is unavailable.';
  } else if (feature.control === 'protected') {
    feature.status = 'protected'; feature.reason = 'Required subscriber consent processing is active on the published deployment.';
  } else if (status.scheduleComplete) {
    feature.status = status.lastRun?.outcome === 'failed' ? 'failed' : 'waiting';
    feature.reason = 'The one-time occurrence was claimed. Review its execution result before scheduling it again.';
  } else {
    feature.status = status.lastRun?.outcome === 'failed' ? 'failed' : status.lastRun?.outcome === 'unknown' ? 'needs-review' : status.lastRun ? 'enabled' : 'waiting';
    feature.reason = status.lastRun?.reason ?? 'Configured and waiting for an observed run on a published deployment containing this automation runner.';
  }
}

function githubFeature(feature: AutomationFeature, state: GitHubSettings, canManage: boolean, now: number) {
  const definition = controlledGitHub(feature.id)!;
  const record = state.settings[feature.id];
  feature.canEdit = canManage && state.available && state.configured && Boolean(systemUpdateActionsToken());
  feature.canRun = feature.canEdit && definition.control === 'schedule';
  if (!state.available) {
    feature.status = 'unavailable'; feature.enabled = null; feature.setting = null;
    feature.reason = 'Current GitHub automation settings could not be verified.';
    return;
  }
  feature.revision = record?.revision ?? 'default';
  if (record) feature.setting = { enabled: record.enabled, frequency: record.frequency, startAt: record.startAt,
    ...(record.intervalMinutes !== undefined ? { intervalMinutes: record.intervalMinutes } : {}) };
  feature.enabled = feature.setting?.enabled ?? true;
  const receipts = state.receipts.filter(entry => entry.automation === feature.id).slice().reverse();
  feature.changes = receipts.map(entry => ({ at: entry.at, summary: `${entry.operation === 'save' ? 'Settings request' : 'Run now request'} · ${entry.status}` }));
  if (!feature.enabled) {
    feature.status = 'paused'; feature.reason = 'Paused by owner. Existing approved work remains subject to its own release safeguards.';
    return;
  }
  if (definition.control === 'toggle') {
    feature.status = 'waiting'; feature.reason = 'Enabled for verified completion events, subject to the restricted environment flag and Gmail connection.';
    return;
  }
  const lastClaim = record?.startAt ? new Date(Math.max(record.lastScheduledAt ? Date.parse(record.lastScheduledAt) : Number.NEGATIVE_INFINITY,
    Math.floor(Date.parse(record.updatedAt) / 60_000) * 60_000 - 1)).toISOString() : undefined;
  feature.nextRun = (record?.startAt ? nextScheduledOccurrence(record, now, lastClaim) : nextDefaultAutomationRun(definition, now)) ?? undefined;
  if (record?.lastDispatchStatus && ['rejected', 'unknown', 'dispatching'].includes(record.lastDispatchStatus)) {
    feature.status = 'needs-review'; feature.reason = `The scheduler dispatch is ${record.lastDispatchStatus}. Inspect the workflow before requesting another run.`;
  } else if (record?.startAt && (!feature.nextRun || Date.parse(record.startAt) > now)) {
    feature.status = 'waiting'; feature.reason = !feature.nextRun ? 'The one-time occurrence was dispatched. Review its execution history below.' : 'Waiting for the saved start date.';
  } else {
    feature.status = 'enabled'; feature.reason = record ? 'Saved schedule is enforced by the GitHub runner.' : 'Using the inherited GitHub workflow schedule.';
  }
  if (feature.id === 'technology-review') feature.reason += ' Timed runs follow this schedule; relevant repository events can also trigger review while enabled.';
  if (!state.configured) feature.reason += ' The settings controller is not yet verified on main.';
}

/** A successful native workflow wake-up may only have executed its scheduling gate. */
function annotateGitHubGateRuns(runs: Awaited<ReturnType<typeof loadAutomationProviderHistory>>['runs'], state: GitHubSettings) {
  for (const run of runs) {
    if (run.requestId && run.outcome === 'success' && !run.substantiveVerified) {
      run.outcome = 'unknown'; run.reason = 'The managed workflow completed; substantive execution has not been verified from its job steps.';
      delete run.durationMs;
      continue;
    }
    const record = state.settings[run.featureId === 'typescript-candidate' ? 'typescript-monitor' : run.featureId];
    if (!record || run.outcome !== 'success' || run.event === 'workflow_dispatch') continue;
    const timestamp = Date.parse(run.startedAt);
    if (timestamp < Date.parse(record.updatedAt)) {
      const earlierSave = state.receipts.some(receipt => receipt.automation === (run.featureId === 'typescript-candidate' ? 'typescript-monitor' : run.featureId) && receipt.operation === 'save' && Date.parse(receipt.at) <= timestamp);
      if (earlierSave) {
        run.outcome = 'unknown'; run.reason = 'Historical schedule settings changed; substantive execution is unverified.';
        delete run.durationMs;
      }
      continue;
    }
    const paused = !record.enabled || record.startAt && Date.parse(record.startAt) > timestamp || record.startAt && run.event === 'schedule';
    if (paused) {
      run.outcome = 'skipped'; run.reason = 'Intentional schedule gate skip. No automated work was requested by the saved schedule.';
      delete run.durationMs;
    } else if (run.featureId === 'typescript-candidate' && record.startAt && !run.substantiveVerified) {
      run.outcome = 'unknown'; run.reason = 'Source monitor execution could not be verified after the schedule changed.';
      delete run.durationMs;
    }
  }
}

let providerCache: { days: number; until: number; promise: ReturnType<typeof loadAutomationProviderHistory> } | undefined;
function providerHistory(days: number, now: number) {
  if (providerCache?.days === days && providerCache.until > now) return providerCache.promise;
  const promise = loadAutomationProviderHistory(days, now);
  providerCache = { days, until: now + 60_000, promise };
  return promise;
}

function initialFeatures() { return automationDefinitions.map(automationFeature); }

export async function loadAutomationDashboard(days: number, options: { live: boolean; canManage: boolean }): Promise<AutomationDashboard> {
  const now = Date.now(), generatedAt = new Date(now).toISOString(), firstDay = automationDay(now - (days - 1) * 86_400_000);
  const features = initialFeatures();
  if (!options.live) return { generatedAt, days, features, runs: [], daily: [],
    coverage: 'Live automation history and settings are available in the authorized main editor.',
    warnings: ['This development or staging environment uses an isolated automation inventory. Production settings are read-only here.'] };
  const [githubState, history, runtime, cloud, audit] = await Promise.all([
    readGitHubAutomationSettings(), providerHistory(days, now), Promise.all(runtimeAutomationIds.map(id => getRuntimeAutomationStatus(id, { trustedProduction: options.live }))),
    loadOwnerCloudUpdates().catch(() => undefined), loadSystemUpdateSecurityAudit().catch(() => undefined),
  ]);
  // Do not mutate the cached provider result when a fresh settings read changes
  // the interpretation of scheduler-gate executions.
  const githubRuns = history.runs.map(run => ({ ...run }));
  annotateGitHubGateRuns(githubRuns, githubState);
  const warnings = [...history.warnings];
  if (!githubState.available) warnings.push('GitHub settings could not be verified. Configuration changes are unavailable.');
  if (!githubState.configured) warnings.push('The GitHub automation settings workflow has not been verified as active.');

  const cloudEmailRuns: AutomationRun[] = (cloud?.notifications ?? []).filter(entry => entry.kind === 'applied' && automationDay(entry.updatedAt) >= firstDay).map(entry => ({
    id: `cloud-email-${entry.id}`, featureId: 'cloud-completion-email', startedAt: entry.updatedAt,
    outcome: entry.status === 'sent' ? 'success' : entry.status === 'rejected' ? 'failed' : entry.status === 'unknown' ? 'unknown' :
      entry.status === 'not-configured' ? 'skipped' : 'waiting', reason: entry.message ?? `Verified update email status: ${entry.status}`,
    ...(entry.status === 'sent' ? { count: 1 } : {}),
  }));
  const auditRun = githubRuns.find(run => run.featureId === 'security-audit' && audit?.url === run.url);
  if (auditRun && audit?.state === 'blocked') {
    auditRun.outcome = 'blocked';
    const findings = audit.findings?.filter(finding => finding.category === 'blocking' || finding.category === 'production')
      .map(finding => `${finding.name} (${finding.severity})`).slice(0, 3).join(', ');
    auditRun.reason = findings ? `Security audit blocked: ${findings}.` : 'Security audit reports blocking findings.';
  }
  const providerRuns: AutomationRun[] = [...githubRuns, ...history.proposals, ...cloudEmailRuns];
  const daily = aggregateAutomationRuns(providerRuns);
  for (const status of runtime) {
    const feature = features.find(item => item.id === status.id)!;
    runtimeFeature(feature, status, options.canManage);
    for (const record of status.days.filter(item => item.day >= firstDay)) {
      daily.push({ ...emptyAutomationDay(record.day, status.id), success: record.success, failed: record.failed, waiting: record.waiting,
        skipped: record.skipped, unknown: record.unknown, durationMs: record.durationMs, durationCount: record.runs,
        ...(record.workCount !== undefined ? { workCount: record.workCount, workCountRuns: record.workCountRuns } : {}) });
    }
    if (!status.historyAvailable) warnings.push(`${feature.name}: runtime history could not be verified.`);
    if (!status.claimAvailable && feature.control === 'schedule') warnings.push(`${feature.name}: the latest schedule claim could not be verified.`);
  }
  const runs = [...providerRuns, ...runtime.flatMap(status => status.runs.filter(run => automationDay(run.startedAt) >= firstDay))]
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  for (const feature of features) {
    const definition = automationDefinition(feature.id)!;
    if (controlledGitHub(feature.id)) githubFeature(feature, githubState, options.canManage, now);
    if (definition.source !== 'runtime') {
      const latest = runs.find(run => run.featureId === feature.id && run.outcome !== 'skipped');
      if (latest) feature.lastRun = latest.startedAt;
      if (!feature.nextRun && definition.control === 'protected') feature.nextRun = nextDefaultAutomationRun(definition, now);
      if (feature.id === 'dependabot') {
        if (history.warnings.some(warning => warning.startsWith('Dependency proposal'))) feature.status = 'unknown';
        else feature.status = history.openCount ? 'needs-review' : 'enabled';
        feature.enabled = null;
        feature.reason = `${history.openCount} open dependency proposals observed. Schedule changes use the reviewed repository configuration.`;
      } else if (feature.id === 'candidate-previews') {
        feature.lastRun = runs.find(run => run.featureId === feature.id)?.startedAt;
      } else if (feature.id === 'cloud-completion-email') {
        feature.workLabel = 'Verified completion emails sent';
        if (latest?.outcome === 'success' && feature.enabled) {
          feature.status = 'enabled'; feature.reason = 'A verified completion email is recorded. Future deliveries require the configured Gmail connection.';
        } else if (latest?.outcome === 'failed' && feature.enabled) {
          feature.status = 'failed'; feature.reason = latest.reason ?? 'Completion email was rejected.';
        }
      } else if (feature.id === 'security-audit' && audit?.state === 'blocked') {
        feature.status = 'needs-review'; feature.reason = auditRun?.reason ?? audit.reason ?? 'Current security findings require review.';
      } else if (latest && ['failed', 'blocked'].includes(latest.outcome) && !['paused', 'unavailable'].includes(feature.status)) {
        feature.status = latest.outcome === 'blocked' ? 'needs-review' : 'failed'; feature.reason = latest.reason ?? 'Review the latest execution.';
      }
    }
  }
  const waiting = cloud?.approvals.filter(entry => ['approved', 'waiting'].includes(entry.status)) ?? [];
  const cloudFeature = features.find(feature => feature.id === 'cloud-updates')!;
  if (waiting.length && cloudFeature.status === 'enabled') {
    cloudFeature.status = 'waiting'; cloudFeature.reason = `${waiting.length} exact owner-approved versions are waiting for eligibility and fresh verification.`;
  }
  if (cloud?.state !== 'available') warnings.push('Cloud-update approval and completion-email history could not be verified.');
  if (runtime.some(status => !status.canEdit && status.effective === 'unavailable')) warnings.push('Some runtime automation records or provider connections are unavailable.');
  // Recent entries are for inspection. Complete available daily aggregates are
  // independent of the bounded list so frequent Gmail and cloud checks do not
  // distort the analytics after the recent-execution limit.
  const recent = features.flatMap(feature => runs.filter(run => run.featureId === feature.id).slice(0, 40))
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  return { generatedAt, days, features, daily, runs: recent, warnings,
    coverage: 'Observed GitHub run attempts, dependency proposals, verified cloud email records and runtime telemetry. Runtime history begins when instrumented; unavailable periods and unverified provider deliveries are not counted as successful executions.' };
}

export type AutomationRequest = { action: 'save'; featureId: string; setting: AutomationSetting; revision: string | null } |
  { action: 'run'; featureId: string; revision: string | null };

export function parseAutomationRequest(body: string): AutomationRequest | undefined {
  if (body.length > 1_024) return undefined;
  try {
    const input = automationObject(JSON.parse(body));
    const definition = automationDefinition(input.featureId);
    if (!definition || !['schedule', 'toggle'].includes(definition.control) || !['save', 'run'].includes(String(input.action))) return undefined;
    const keys = Object.keys(input), revision = input.revision;
    if (!(revision === null || revision === 'default' || typeof revision === 'string' && revisionPattern.test(revision))) return undefined;
    if (input.action === 'run' && definition.source === 'github' && definition.control === 'schedule' && keys.length === 3) return { action: 'run', featureId: definition.id, revision };
    if (input.action !== 'save' || keys.length !== 4) return undefined;
    const setting = definition.source === 'github' ? parseAutomationSchedule(input.setting) : validateRuntimeAutomationSettings(definition.id, input.setting);
    if (!setting || setting.startAt && setting.frequency === 'once' && setting.enabled && Date.parse(setting.startAt) < Math.floor(Date.now() / 60_000) * 60_000) return undefined;
    if (definition.control === 'toggle' && (setting.startAt !== null || setting.frequency !== 'once')) return undefined;
    if (definition.source === 'github' && !setting.startAt && (setting.frequency !== definition.defaultSetting?.frequency || setting.intervalMinutes !== definition.defaultSetting?.intervalMinutes)) return undefined;
    return { action: 'save', featureId: definition.id, setting, revision };
  } catch { return undefined; }
}

export async function requestAutomationChange(action: AutomationRequest, actor: string) {
  const definition = automationDefinition(action.featureId)!;
  if (definition.source === 'runtime' && action.action === 'save') {
    const status = await saveRuntimeAutomationSettings(definition.id as RuntimeAutomationId, action.setting, action.revision, actor, { trustedProduction: true });
    return { accepted: Boolean(status.revision), pending: false, message: status.revision ? 'Automation settings saved and verified.' : 'Settings could not be verified. Refresh before retrying.' };
  }
  const token = systemUpdateActionsToken();
  const state = await readGitHubAutomationSettings();
  if (!token || !state.available || !state.configured) return { accepted: false, pending: false, message: 'The trusted GitHub settings controller is unavailable.' };
  const revision = state.settings[action.featureId]?.revision ?? 'default';
  if (revision !== action.revision) return { accepted: false, pending: false, message: 'Settings changed. Refresh before submitting another request.' };
  const requestId = randomUUID();
  const response = await fetch(`${githubAutomationApi}/actions/workflows/automation-control.yml/dispatches`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'DALAYON-Automation-Settings' },
    body: JSON.stringify({ ref: 'main', return_run_details: true, inputs: { operation: action.action === 'save' ? 'save' : 'run-now', automation: action.featureId,
      settings: action.action === 'save' ? JSON.stringify(action.setting) : '{}', expected_revision: revision, request_id: requestId } }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    return { accepted: false, pending: false, message: 'GitHub did not accept this request. Review the settings controller workflow.' };
  }
  const details = response.status === 200 ? automationObject(await response.json().catch(() => undefined)) : {};
  const runId = Number(details.workflow_run_id);
  return { accepted: true, pending: true, requestId, ...(Number.isSafeInteger(runId) && runId > 0 ? { runId } : {}),
    message: action.action === 'save' ? 'Settings request accepted. Refresh to confirm the acknowledged revision before making further changes.' : 'Run now request accepted. Check the verified execution history shortly.' };
}
