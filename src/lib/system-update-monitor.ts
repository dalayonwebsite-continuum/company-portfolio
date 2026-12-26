import type { SystemUpdateStatus } from '../editor/system-updates';
import { gitCommit } from './system-updates';

export const systemSecurityCheckName = 'DALAYON Security Advisory Audit';
export const systemSecurityWorkflow = 'security-advisory-monitor.yml';
export const systemSecuritySeverities = ['info', 'low', 'moderate', 'high', 'critical'] as const;
export type SecurityFinding = {
  name: string;
  severity: typeof systemSecuritySeverities[number];
  category: 'production' | 'accepted' | 'blocking' | 'other';
};
export type SecurityAuditStatus = {
  state: 'unverified' | 'passed' | 'blocked';
  reason?: string;
  sha?: string;
  checkedAt?: string;
  url?: string;
  production?: number;
  accepted?: number;
  blocking?: number;
  other?: number;
  exception?: 'active' | 'resolved' | 'review-required' | 'unknown';
  findings?: SecurityFinding[];
};

export type MonitorNotification = 'not-run' | 'not-needed' | 'sent' | 'failed' | 'unknown' | 'duplicate';
export type SystemUpdateMonitorSnapshot = {
  checkedAt: string;
  availablePackages: number;
  openRequests: number;
  urgentSecurity: number;
  acceptedSecurity?: number;
  securitySha?: string;
  securityCheckedAt?: string;
  securityState?: SecurityAuditStatus['state'];
  count: number | null;
  incomplete: boolean;
  notification: MonitorNotification;
};
export type SystemUpdateMonitorStatus = {
  enabled: boolean;
  senderConfigured?: boolean;
  checking?: boolean;
  checkedAt?: string;
  lastNotificationAt?: string;
  notification: MonitorNotification;
  history: SystemUpdateMonitorSnapshot[];
  security?: SecurityAuditStatus;
};

export type SystemUpdateAttentionItem = {
  key: string;
  label: string;
  href: string;
  state: 'review' | 'ready' | 'warning';
  detail?: string;
};

export type SystemUpdateAttention = { count: number | null; incomplete: boolean; items: SystemUpdateAttentionItem[] };

/** A review queue is derived from current monitoring signals, not notification delivery history. */
export function getSystemUpdateAttention(status: SystemUpdateStatus | undefined, security?: SecurityAuditStatus): SystemUpdateAttention {
  const items: SystemUpdateAttentionItem[] = [];
  const batch = status?.batch;
  const currentMain = gitCommit(status?.currentMain);
  const verifiedReport = batch && ['ready', 'staged'].includes(batch.state) &&
    gitCommit(batch.sha) && batch.qa?.state === 'passed' && batch.report && currentMain &&
    batch.report.mainSha === currentMain && batch.report.included.length > 0 && batch.report.blocked.length === 0 ? batch.report : undefined;
  const included = new Set(verifiedReport?.included.map(request => `${request.number}:${request.sha}`) ?? []);
  const v4 = status?.v4.state === 'available' ? status.v4.releases : [];
  for (const release of v4) items.push({ key: `v4:${release.name}:${release.version}`, label: `${release.name} ${release.version} migration`, href: '#v4-title', state: 'review', detail: 'Stable major release requires a dedicated migration review.' });
  for (const pkg of status?.packages ?? []) {
    if (pkg.state !== 'available' || !pkg.latest || v4.some(release => release.name === pkg.name && release.version === pkg.latest)) continue;
    items.push({ key: `package:${pkg.name}:${pkg.latest}`, label: `${pkg.name} ${pkg.latest}`, href: '#packages-title', state: 'review', detail: 'A supported stable package release is available.' });
  }
  for (const request of status?.openRequests ?? []) {
    if (request.state !== 'open') continue;
    if (request.stageEligible && !request.requiresMigrationReview && !request.reviewReason &&
      request.candidateType !== 'tinacms-v4' && included.has(`${request.number}:${request.sha}`)) continue;
    const eligible = request.candidateType === 'tinacms-v4' ? request.migrationEligible : request.stageEligible && !request.requiresMigrationReview;
    const compatibility = request.compatibility;
    const state = request.qa?.state === 'passed' && eligible ? 'ready' : request.qa?.state === 'failed' || request.qa?.state === 'stale' ||
      compatibility?.state === 'waiting' || compatibility?.state === 'unknown' ? 'warning' : 'review';
    items.push({ key: `pr:${request.number}:${request.sha}:${request.qa?.state ?? 'unverified'}${compatibility ? `:${compatibility.state}` : ''}`, label: `#${request.number} ${request.title}`, href: `#request-${request.number}`, state,
      detail: state === 'ready' ? 'Exact candidate tests passed; review before staging.' : compatibility?.reason ?? request.reviewReason ?? request.migrationReason ?? request.qa?.reason ?? 'Review the update and its test status.' });
  }
  if (batch && ['ready', 'failed', 'blocked', 'stale'].includes(batch.state)) {
    items.push({ key: `batch:${batch.state}:${batch.sha ?? batch.preparationUrl ?? 'current'}`, label: `Update All: ${batch.state}`, href: '#batch-title',
      state: batch.state === 'ready' && verifiedReport ? 'ready' : 'warning', detail: batch.reason ?? (batch.state === 'ready' && !verifiedReport ? 'Verify the exact current combined candidate and test result before staging.' : undefined) });
  }
  const staging = status?.staging;
  const stageReady = staging?.state === 'available' && Boolean(gitCommit(staging.sha)) && staging.mainFreshness === 'current' &&
    staging.mainSha === currentMain && staging.qa?.state === 'passed' && staging.preview === 'verified';
  if (batch?.state === 'staged') {
    const ready = Boolean(verifiedReport && stageReady);
    items.push({ key: `batch:staged:${batch.sha}:${staging?.sha ?? 'pending'}:${ready ? 'review' : 'check'}`,
      label: ready ? 'Review staged Update All' : 'Private Update All staging needs verification', href: '#staging-title', state: ready ? 'ready' : 'warning',
      detail: ready ? 'The combined staging checks passed. Review the private candidate before preparing a separate release.' : 'Verify the exact current private staging deployment and compatibility checks before owner review.' });
  } else if (!verifiedReport && !staging?.appliedRelease && (staging?.qa?.state === 'failed' || staging?.mainFreshness === 'behind')) {
    // A newly verified batch is the current replacement for an older stage.
    // Keep the stage issue visible whenever there is no verified combined candidate.
    items.push({ key: `staging:${staging.sha ?? 'current'}:${staging.qa?.state}:${staging.mainFreshness}`, label: 'Private staging needs review', href: '#staging-title', state: 'warning', detail: staging.qa?.reason ?? 'Verify staging against the current main commit.' });
  } else if (!verifiedReport && !staging?.appliedRelease && currentMain && gitCommit(staging?.sha) && staging?.sha !== currentMain && stageReady) {
    items.push({ key: `staging:${staging?.sha}:review`, label: 'Review private staging', href: '#staging-title', state: 'ready', detail: 'A private staging revision distinct from current main passed verification. Review it before preparing a release.' });
  }
  const findings = [...(security?.findings ?? [])].sort((a, b) => Number(b.category === 'production') - Number(a.category === 'production'));
  const summarized = new Set<string>();
  for (const finding of findings) {
    if (finding.category === 'accepted') continue;
    const identity = `${finding.name}:${finding.severity}`;
    // The full and production npm audits can both list the same package.
    if (summarized.has(identity)) continue;
    summarized.add(identity);
    items.push({ key: `security:${finding.category}:${finding.name}:${finding.severity}`, label: `${finding.name} · ${finding.severity}`, href: '#security-title', state: finding.category === 'other' ? 'review' : 'warning', detail: `${finding.category === 'production' ? 'Production' : 'Development'} dependency advisory.` });
  }
  if (security?.exception === 'resolved' || security?.exception === 'review-required') {
    items.push({ key: `exception:${security.exception}`, label: 'Review the temporary advisory exception', href: '#security-title', state: 'review', detail: 'The latest audit changed the status of the accepted exception.' });
  }
  const incomplete = !status || status.packages.some(pkg => pkg.state === 'unknown') || status.v4.state === 'unknown' ||
    status.githubState !== 'available' || status.staging.state === 'unavailable' || batch?.state === 'unverified'
    || Boolean(batch && ['ready', 'staged'].includes(batch.state) && !verifiedReport)
    || !security || security.state === 'unverified';
  return { count: status || (security && security.state !== 'unverified') ? items.length : null, incomplete, items };
}
