import { createHash, randomUUID } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { z } from 'astro/zod';
import { renderDalayonEmail } from '../lib/dalayon-email.mjs';
import { systemUpdatesEditorRoute } from '../lib/editor-pages';
import { gitCommit, systemUpdateRepository } from '../lib/system-updates';
import { readSystemUpdateJson } from '../lib/tinacms-v4';
import {
  getSystemUpdateAttention, systemSecurityCheckName, systemSecuritySeverities, systemSecurityWorkflow,
  type SecurityAuditStatus, type SystemUpdateAttentionItem, type SystemUpdateMonitorSnapshot, type SystemUpdateMonitorStatus, type MonitorNotification,
} from '../lib/system-update-monitor';
import { publishedProduction, sendOwnerNotification, type OwnerNotificationOutcome } from '../../netlify/lib/owner-notification.mjs';
import { contactReplySettings } from './contact-reply-settings';
import { githubSystemUpdateReadFetcher } from './system-update-read';
import { providerReviewSignals, readPublicProviderCompatibility } from '../lib/provider-compatibility.mjs';
import { downloadSecurityArtifact, maximumSecurityArchiveBytes, securityArtifactName } from './system-security-artifact';
import type { SystemUpdateStatus } from './system-updates';

const github = `https://github.com/${systemUpdateRepository}`;
const githubApi = `https://api.github.com/repos/${systemUpdateRepository}`;
const workflowPath = `.github/workflows/${systemSecurityWorkflow}`;
const flagName = 'DALAYON_SYSTEM_UPDATE_NOTIFICATIONS_ENABLED';
const liveDestination = 'https://dalayon-website-continuum.netlify.app/admin/index.html#/~' + systemUpdatesEditorRoute;

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function positive(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

const findingSchema = z.strictObject({
  name: z.string().max(214).regex(/^(?:@[a-z\d_.-]+\/)?[a-z\d_.-]{1,200}$/i),
  severity: z.enum(systemSecuritySeverities),
  category: z.enum(['production', 'accepted', 'blocking', 'other']),
});
const exceptionSchema = z.enum(['active', 'resolved', 'review-required', 'unknown']);
const count = z.number().int().nonnegative();
const timestamp = z.iso.datetime();
const statusSchema = z.strictObject({
  state: z.enum(['unverified', 'passed', 'blocked']),
  reason: z.string().max(240).optional(),
  sha: z.string().regex(/^[a-f\d]{40}$/).optional(),
  checkedAt: timestamp.optional(),
  url: z.string().regex(/^https:\/\/github\.com\/dalayonwebsite-continuum\/company-portfolio\/actions\/runs\/\d+$/).optional(),
  production: count.optional(), accepted: count.optional(), blocking: count.optional(), other: count.optional(),
  exception: exceptionSchema.optional(), findings: z.array(findingSchema).max(250).optional(), reviewDueAt: timestamp.optional(), reviewOverdue: z.boolean().optional(),
});
const reportSchema = z.strictObject({
  version: z.literal(1), sha: z.string().regex(/^[a-f\d]{40}$/), runId: z.number().int().positive(), runAttempt: z.number().int().positive(),
  checkedAt: timestamp, state: z.enum(['unverified', 'passed', 'blocked']), exception: exceptionSchema,
  findings: z.array(findingSchema).max(250).optional(), reviewDueAt: timestamp.optional(), reviewOverdue: z.boolean().optional(),
});

type AuditReader = (url: string) => ReturnType<typeof readSystemUpdateJson>;

function unverified(reason: string, sha?: string): SecurityAuditStatus {
  return { state: 'unverified', reason, ...(sha ? { sha } : {}) };
}

function trustedRun(run: Record<string, unknown>, sha: string) {
  return Boolean(positive(run.id) && positive(run.run_attempt) && run.head_branch === 'main' && gitCommit(run.head_sha) === sha &&
    run.name === 'Security Advisory Monitor' && [workflowPath, workflowPath + '@refs/heads/main', workflowPath + '@main', `${workflowPath}@${sha}`].includes(String(run.path)) &&
    object(run.head_repository).full_name === systemUpdateRepository && object(run.repository).full_name === systemUpdateRepository &&
    ['push', 'schedule', 'workflow_dispatch'].includes(String(run.event)));
}

function parseAuditReport(raw: string | undefined) {
  if (!raw || raw.length > 55_000) return undefined;
  try {
    const parsed = reportSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : undefined;
  } catch { return undefined; }
}

function verifiedAuditReport(report: z.infer<typeof reportSchema> | undefined, run: Record<string, unknown>, sha: string): SecurityAuditStatus {
  const id = positive(run.id);
  const invalid = unverified('The exact security report did not match its trusted workflow run.', sha);
  if (!id || !report || !trustedRun(run, sha) || run.status !== 'completed' || report.runId !== id ||
    report.runAttempt !== run.run_attempt || report.sha !== sha || Date.parse(report.checkedAt) > Date.now() + 300_000 ||
    (report.state === 'passed' && run.conclusion !== 'success') || (report.state !== 'passed' && run.conclusion !== 'failure')) return invalid;
  const url = `${github}/actions/runs/${id}`;
  const detail = { checkedAt: report.checkedAt, url, exception: 'unknown' as const };
  if (report.state === 'unverified' || !report.findings || report.exception === 'unknown' ||
    (report.state === 'passed') !== !report.findings.some(finding => ['production', 'blocking'].includes(finding.category))) {
    return { ...unverified('The exact dependency scan could not verify its advisory results.', sha), ...detail };
  }
  if (Date.now() - Date.parse(report.checkedAt) > 3 * 24 * 60 * 60_000) {
    return { ...unverified('The verified report is older than the current monitoring window.', sha), ...detail };
  }
  if (new Set(report.findings.map(finding => `${finding.category}:${finding.name}`)).size !== report.findings.length) return invalid;
  return { state: report.state, sha, checkedAt: report.checkedAt, url,
    production: report.findings.filter(finding => finding.category === 'production').length,
    accepted: report.findings.filter(finding => finding.category === 'accepted').length,
    blocking: report.findings.filter(finding => finding.category === 'blocking').length,
    other: report.findings.filter(finding => finding.category === 'other').length,
    findings: report.findings, exception: report.exception,
    ...(report.reviewDueAt ? { reviewDueAt: report.reviewDueAt, reviewOverdue: report.exception === 'active' && (report.reviewOverdue === true || Date.parse(report.reviewDueAt) <= Date.now()) } : {}) };
}

async function latestSecurityRun(sha: string, read: AuditReader) {
  const result = await read(`${githubApi}/actions/workflows/${systemSecurityWorkflow}/runs?branch=main&head_sha=${sha}&per_page=100`);
  if (result.state !== 'ok') return { reason: 'GitHub Actions reads are currently unavailable.' };
  const data = object(result.data);
  if (!Array.isArray(data.workflow_runs) || typeof data.total_count !== 'number' || !Number.isSafeInteger(data.total_count) ||
    data.total_count < 0 || data.workflow_runs.length < Math.min(data.total_count, 100)) return { reason: 'The exact workflow run list could not be verified.' };
  const runs = data.workflow_runs.map(object).filter(run => trustedRun(run, sha));
  runs.sort((a, b) => (positive(b.id) ?? 0) - (positive(a.id) ?? 0) || (positive(b.run_attempt) ?? 0) - (positive(a.run_attempt) ?? 0));
  return runs[0] ? { run: runs[0] } : { reason: 'No trusted security workflow run matched this exact commit.' };
}

async function readArtifactAudit(sha: string, run: Record<string, unknown>, read: AuditReader, fetcher: typeof fetch) {
  const unavailable = (reason: string) => unverified(reason, sha);
  const id = positive(run.id);
  const attempt = positive(run.run_attempt);
  if (!id || !attempt) return unavailable('The workflow attempt identity could not be verified.');
  const name = securityArtifactName(attempt);
  const result = await read(`${githubApi}/actions/runs/${id}/artifacts?name=${encodeURIComponent(name)}&per_page=100`);
  if (result.state !== 'ok') return unavailable('GitHub could not provide the exact run artifacts.');
  const data = object(result.data);
  if (!Array.isArray(data.artifacts)) return unavailable('The exact artifact list could not be verified.');
  const matches = data.artifacts.map(object).filter(artifact => artifact.name === name);
  if (matches.length !== 1) return unavailable('The expected security audit artifact is unavailable for this workflow attempt.');
  const artifact = matches[0];
  const artifactId = positive(artifact.id);
  const size = positive(artifact.size_in_bytes);
  const associatedRun = object(artifact.workflow_run);
  if (!artifactId || !size || size > maximumSecurityArchiveBytes || artifact.expired !== false ||
    (artifact.workflow_run != null && (associatedRun.id !== id || gitCommit(associatedRun.head_sha) !== sha || associatedRun.head_branch !== 'main')) ||
    (artifact.archive_download_url != null && artifact.archive_download_url !== `${githubApi}/actions/artifacts/${artifactId}/zip`)) {
    return unavailable('The security audit artifact identity or size could not be verified.');
  }
  const raw = await downloadSecurityArtifact(artifactId, artifact.digest, fetcher);
  if (!raw) return unavailable('The exact security report archive could not be downloaded or validated.');
  return verifiedAuditReport(parseAuditReport(raw), run, sha);
}

async function readCheckAudit(sha: string, read: AuditReader, expectedRun?: Record<string, unknown>): Promise<SecurityAuditStatus> {
  const invalid = unverified('The exact GitHub security check could not be verified.', sha);
  const checks = await read(`${githubApi}/commits/${sha}/check-runs?check_name=${encodeURIComponent(systemSecurityCheckName)}&filter=latest&per_page=100`);
  if (checks.state !== 'ok' || !Array.isArray(object(checks.data).check_runs)) return invalid;
  const candidates = (object(checks.data).check_runs as unknown[]).map(object).filter(check => check.name === systemSecurityCheckName &&
    object(check.app).slug === 'github-actions' && gitCommit(check.head_sha) === sha && check.status === 'completed');
  candidates.sort((a, b) => (positive(b.id) ?? 0) - (positive(a.id) ?? 0));
  const latest = candidates[0];
  if (!latest || typeof latest.external_id !== 'string') return invalid;
  const identity = /^dalayon-security-audit-v1:(\d+):(\d+)$/.exec(latest.external_id);
  if (!identity) return invalid;
  const id = positive(Number(identity[1]));
  const attempt = positive(Number(identity[2]));
  const raw = object(latest.output).text;
  if (!id || !attempt || latest.details_url !== `${github}/actions/runs/${id}` || typeof raw !== 'string' ||
    (expectedRun && (expectedRun.id !== id || expectedRun.run_attempt !== attempt))) return invalid;
  const report = parseAuditReport(raw);
  if (!report || (report.state === 'passed' && latest.conclusion !== 'success') ||
    (report.state === 'blocked' && latest.conclusion !== 'failure') || (report.state === 'unverified' && latest.conclusion !== 'neutral')) return invalid;
  const result = await read(`${githubApi}/actions/runs/${id}/attempts/${attempt}`);
  if (result.state !== 'ok') return invalid;
  const run = object(result.data);
  if (run.id !== id || run.run_attempt !== attempt) return invalid;
  return verifiedAuditReport(report, run, sha);
}

/** Prefer the exact current workflow attempt and its sanitized Actions artifact; Checks API remains a fallback. */
async function readSecurityAudit(requestedSha?: string, fetcher: typeof fetch = fetch): Promise<SecurityAuditStatus> {
  const authenticatedFetch = githubSystemUpdateReadFetcher(fetcher);
  const read = (url: string) => readSystemUpdateJson(url, authenticatedFetch);
  let sha = gitCommit(requestedSha);
  if (!sha && requestedSha === undefined) {
    const main = await read(`${githubApi}/branches/main`);
    if (main.state === 'ok' && object(main.data).name === 'main') sha = gitCommit(object(object(main.data).commit).sha);
  }
  if (!sha) return unverified('Current main could not be identified for an exact security audit.');
  const latest = await latestSecurityRun(sha, read);
  if (latest.run && latest.run.status !== 'completed') return unverified('The latest exact security workflow is still in progress.', sha);
  const artifact = latest.run ? await readArtifactAudit(sha, latest.run, read, fetcher) : undefined;
  // A verified report (including an explicit scan failure with a run link)
  // is authoritative. Never replace it with an older successful check.
  if (artifact && (artifact.state !== 'unverified' || artifact.url)) return artifact;
  const check = await readCheckAudit(sha, read, latest.run);
  if (check.state !== 'unverified' || check.url) return check;
  return artifact ?? unverified(latest.reason ?? check.reason ?? 'The exact security report is unavailable.', sha);
}

const securityCache = new Map<string, { expiresAt: number; value: Promise<SecurityAuditStatus> }>();

export function loadSystemUpdateSecurityAudit(requestedSha?: string, fetcher: typeof fetch = fetch): Promise<SecurityAuditStatus> {
  if (fetcher !== fetch) return readSecurityAudit(requestedSha, fetcher);
  const cacheKey = requestedSha ?? 'current-main';
  const cached = securityCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  if (securityCache.size >= 8) securityCache.delete(securityCache.keys().next().value!);
  const value = readSecurityAudit(requestedSha, fetcher);
  const entry = { expiresAt: Date.now() + 5 * 60_000, value };
  securityCache.set(cacheKey, entry);
  void value.then(result => {
    if (result.state === 'unverified' && securityCache.get(cacheKey) === entry) entry.expiresAt = Date.now() + 30_000;
  }, () => { if (securityCache.get(cacheKey) === entry) securityCache.delete(cacheKey); });
  return value;
}

const notification = z.enum(['not-run', 'not-needed', 'sent', 'failed', 'unknown', 'duplicate']);
const snapshotSchema = z.strictObject({ checkedAt: timestamp, availablePackages: count, openRequests: count, urgentSecurity: count,
  acceptedSecurity: count.optional(), securitySha: z.string().regex(/^[a-f\d]{40}$/).optional(), securityCheckedAt: timestamp.optional(),
  securityState: z.enum(['unverified', 'passed', 'blocked']).optional(),
  count: count.nullable(), incomplete: z.boolean(), notification });
const hash = z.string().regex(/^[a-f\d]{64}$/);
const ledgerSchema = z.strictObject({
  version: z.literal(1), keys: z.array(hash).max(2000), checkedAt: timestamp.optional(), lastNotificationAt: timestamp.optional(),
  notification, history: z.array(snapshotSchema).max(60), security: statusSchema.optional(),
  lease: z.strictObject({ id: z.uuid(), until: timestamp }).optional(),
});
type Ledger = z.infer<typeof ledgerSchema>;

export type SystemUpdateMonitorDependencies = {
  read: () => Promise<{ ledger: Ledger; etag: string } | undefined>;
  write: (ledger: Ledger, etag?: string) => Promise<{ modified: boolean; etag?: string }>;
  scan: () => Promise<SystemUpdateStatus | undefined>;
  audit: () => Promise<SecurityAuditStatus>;
  providers?: () => ReturnType<typeof readPublicProviderCompatibility>;
  send: (key: string, body: { text: string; html: string }) => Promise<OwnerNotificationOutcome>;
  clock: () => Date;
};

function initial(): Ledger {
  return { version: 1, keys: [], notification: 'not-run', history: [] };
}

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function enabled() {
  return !import.meta.env?.DEV && process.env[flagName] === '1' && process.env.NETLIFY_DEV !== 'true' &&
    process.env.PUBLIC_DALAYON_UPDATE_PREVIEW !== '1' && (!process.env.CONTEXT || process.env.CONTEXT === 'production');
}

export function systemUpdateMonitorProduction(context: unknown) {
  return publishedProduction(context, flagName);
}

function hostedStore() {
  const store = getStore({ name: 'dalayon-system-update-monitor', consistency: 'strong' });
  return {
    async read() {
      const entry = await store.getWithMetadata('ledger-v1', { type: 'json' });
      if (!entry) return undefined;
      if (!entry.etag) throw new Error('System Updates monitor version unavailable.');
      return { ledger: ledgerSchema.parse(entry.data), etag: entry.etag };
    },
    async write(ledger: Ledger, etag?: string) {
      return store.setJSON('ledger-v1', ledger, etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
    },
  };
}

async function bounded<T>(work: () => Promise<T>, timeout: number): Promise<T> {
  if (timeout <= 0) throw new Error('Monitor operation deadline exceeded.');
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work(), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Monitor operation timed out.')), timeout); })]);
  } finally { clearTimeout(timer); }
}

export function renderSystemUpdateEmail(items: readonly SystemUpdateAttentionItem[], snapshot: SystemUpdateMonitorSnapshot) {
  return renderDalayonEmail({
    eyebrow: 'SYSTEM UPDATES', title: 'System Updates need review',
    intro: 'New dependency, GitHub review, security or external service signals are available for your attention. Review them in the owner editor before an update or release.',
    sections: [{ heading: 'Current review status', rows: [
      { label: 'New review signals', value: items.length }, { label: 'Available packages', value: snapshot.availablePackages },
      { label: 'Open update requests', value: snapshot.openRequests }, { label: 'Urgent security findings', value: snapshot.urgentSecurity },
      { label: 'Monitoring coverage', value: snapshot.incomplete ? 'Incomplete — verify status' : 'Checked' },
    ] }, { heading: 'New items', text: items.slice(0, 12).map(item => item.label).join('\n') + (items.length > 12 ? `\nAnd ${items.length - 12} more.` : '') }],
    actions: [{ label: 'Review System Updates', url: liveDestination }],
    footer: 'Sign in to the DALAYON owner editor to review exact tests and current security status before any update.',
  });
}

function snapshot(status: SystemUpdateStatus | undefined, security: SecurityAuditStatus, now: Date,
  queue: ReturnType<typeof getSystemUpdateAttention>): SystemUpdateMonitorSnapshot {
  const urgent = new Set((security.findings ?? []).filter(finding => finding.category === 'production' || finding.category === 'blocking')
    .map(finding => `${finding.name}:${finding.severity}`));
  return {
    checkedAt: now.toISOString(), availablePackages: (status?.technologyStack?.dependencies ?? status?.packages)?.filter(pkg => pkg.state === 'available').length ?? 0,
    openRequests: status?.openRequests.length ?? 0,
    urgentSecurity: urgent.size, acceptedSecurity: security.accepted,
    securitySha: security.sha, securityCheckedAt: security.checkedAt, securityState: security.state, count: queue.count, incomplete: queue.incomplete,
    notification: 'not-needed',
  };
}

export async function runSystemUpdateMonitorWithDependencies(approved: boolean, deps: SystemUpdateMonitorDependencies, budgetMs = 27_000): Promise<MonitorNotification | 'disabled' | 'busy'> {
  if (!approved) return 'disabled';
  const deadline = performance.now() + budgetMs;
  const allowance = (limit: number, reserve = 0) => Math.min(limit, Math.max(0, Math.floor(deadline - performance.now() - reserve)));
  const now = deps.clock();
  const entry = await bounded(deps.read, allowance(2_000)).catch(() => null);
  if (entry === null) return 'failed';
  let ledger = entry?.ledger ?? initial();
  if (ledger.lease && Date.parse(ledger.lease.until) > now.valueOf()) return 'busy';
  const lease = { id: randomUUID(), until: new Date(now.valueOf() + 120_000).toISOString() };
  let claimed = await bounded(() => deps.write({ ...ledger, lease }, entry?.etag), allowance(2_000)).catch(() => undefined);
  if (!claimed?.modified || !claimed.etag) return 'busy';
  ledger = { ...ledger, lease };
  const checkpoint = async (next: Ledger) => {
    const result = await bounded(() => deps.write(next, claimed?.etag), allowance(2_000)).catch(() => undefined);
    if (!result?.modified || !result.etag) return false;
    claimed = result;
    ledger = next;
    return true;
  };
  try {
    const [state, security, providers] = await Promise.all([
      bounded(deps.scan, allowance(13_000, 4_000)).catch(() => undefined), bounded(deps.audit, allowance(13_000, 4_000)).catch(() => ({ state: 'unverified' } as const)),
      deps.providers ? bounded(deps.providers, allowance(10_000, 4_000)).catch(() => undefined) : undefined,
    ]);
    const queue = getSystemUpdateAttention(state, security);
    const providerItems = providerReviewSignals(providers);
    queue.items.push(...providerItems);
    if (queue.count !== null) queue.count += providerItems.length;
    if (deps.providers && (!providers || providers.providers.some(provider => provider.serviceState === 'unknown'))) queue.incomplete = true;
    const report = snapshot(state, security, now, queue);
    if (queue.incomplete) queue.items.push({ key: 'monitor-incomplete', label: 'Monitoring coverage needs verification', href: '#security-title', state: 'warning' });
    const present = new Map(queue.items.map(item => [digest(item.key), item]));
    const retained = queue.incomplete ? ledger.keys : ledger.keys.filter(key => present.has(key));
    const newKeys = [...present.keys()].filter(key => !retained.includes(key));
    const complete = (outcome: MonitorNotification, keys: string[], sent = false) => {
      const current = { ...report, notification: outcome };
      return checkpoint({ ...ledger, keys, checkedAt: report.checkedAt, ...(sent ? { lastNotificationAt: deps.clock().toISOString() } : {}),
        security, notification: outcome, history: [current, ...ledger.history].slice(0, 60), lease: undefined });
    };
    if (!newKeys.length) {
      const result = ledger.notification === 'unknown' ? 'unknown' : 'not-needed';
      return await complete(result, retained) ? result : 'unknown';
    }
    const reserved = [...new Set([...retained, ...newKeys])];
    if (reserved.length > 2000) return await complete('failed', retained) ? 'failed' : 'unknown';
    // Persist every newly attempted signal before Gmail, so ambiguous delivery cannot
    // resend those signals even when a later scan finds a different group of items.
    if (!allowance(7_000, 4_000)) return await complete('failed', retained) ? 'failed' : 'unknown';
    if (!await checkpoint({ ...ledger, keys: reserved, checkedAt: report.checkedAt, security, notification: 'unknown' })) return 'unknown';
    const body = renderSystemUpdateEmail(newKeys.map(key => present.get(key)!), report);
    const sendAllowance = allowance(7_000, 2_000);
    if (!sendAllowance) return await complete('failed', retained) ? 'failed' : 'unknown';
    const outcome = await bounded(() => deps.send(digest(newKeys.sort().join(':')), body), sendAllowance).catch(() => 'unknown' as const);
    const result = outcome === 'rejected' ? 'failed' : outcome;
    const keys = outcome === 'rejected' ? retained : reserved;
    return await complete(result, keys, outcome === 'sent') ? result : 'unknown';
  } catch {
    await checkpoint({ ...ledger, lease: undefined, notification: ledger.notification === 'unknown' ? 'unknown' : 'failed' });
    return ledger.notification === 'unknown' ? 'unknown' : 'failed';
  }
}

export async function runSystemUpdateMonitor(context: unknown, scan: SystemUpdateMonitorDependencies['scan'], budgetMs = 27_000) {
  if (!systemUpdateMonitorProduction(context)) return 'disabled';
  const store = hostedStore();
  return runSystemUpdateMonitorWithDependencies(true, {
    ...store, scan, audit: () => loadSystemUpdateSecurityAudit(), providers: () => readPublicProviderCompatibility(), clock: () => new Date(),
    send: (key, body) => sendOwnerNotification({ storeName: 'dalayon-branded-systemupdates-notifications',
      kind: 'systemupdates', key, subject: 'DALAYON System Updates need review', body }),
  }, budgetMs);
}

export async function getSystemUpdateMonitorStatus(): Promise<SystemUpdateMonitorStatus> {
  const active = enabled();
  if (!active) return { enabled: false, senderConfigured: false, notification: 'not-run', history: [] };
  const senderConfigured = Boolean(contactReplySettings());
  try {
    const { ledger } = await bounded(() => hostedStore().read(), 2_000) ?? { ledger: initial() };
    const { checkedAt, lastNotificationAt, security, history, notification: result } = ledger;
    const checking = Boolean(ledger.lease && Date.parse(ledger.lease.until) > Date.now());
    return { enabled: true, senderConfigured, checking, checkedAt, lastNotificationAt, security, history,
      notification: ledger.lease && !checking ? 'unknown' : result };
  } catch {
    return { enabled: true, senderConfigured, notification: 'unknown', history: [] };
  }
}
