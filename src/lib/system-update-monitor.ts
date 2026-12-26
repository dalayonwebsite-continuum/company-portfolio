import type { SystemUpdateStatus } from '../editor/system-updates';
import { gitCommit } from './system-updates';
import { isTypeScript7Version } from './typescript-migration';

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
  const compiler = status?.typescriptMigration;
  const compilerRequests = (status?.openRequests ?? []).filter(request => request.state === 'open' && isTypeScript7Version(request.typescriptTarget));
  // Migration PRs and the original Dependabot request describe one upgrade.
  // Keep every PR visible in history/list while counting just one review item.
  const compilerPrimary = compilerRequests.find(request => request.candidateType === 'typescript-7' && request.migrationEligible) ??
    compilerRequests.find(request => request.candidateType === 'typescript-7' && request.typescriptTarget === compiler?.target) ?? compilerRequests[0];
  const staging = status?.staging;
  const stageReady = staging?.state === 'available' && Boolean(gitCommit(staging.sha)) && staging.mainFreshness === 'current' &&
    staging.mainSha === currentMain && staging.qa?.state === 'passed' && staging.preview === 'verified';
  const automaticCompiler = status?.automaticTypeScript;
  const automaticStage = automaticCompiler?.state === 'staged' && Boolean(gitCommit(automaticCompiler.stageSha)) && automaticCompiler.stageSha === staging?.sha;
  const automaticReview = automaticCompiler && ['ready', 'staged', 'preparing', 'testing', 'failed'].includes(automaticCompiler.state) &&
    (automaticCompiler.state !== 'ready' || Boolean(gitCommit(automaticCompiler.sha) && automaticCompiler.qa?.state === 'passed'));
  const needsCompilerReview = Boolean(compiler && compiler.installed && Number(compiler.installed.split('.')[0]) < 7);
  for (const request of status?.openRequests ?? []) {
    if (request.state !== 'open') continue;
    const compilerRequest = isTypeScript7Version(request.typescriptTarget);
    if (compilerRequest && (automaticReview || request !== compilerPrimary)) continue;
    if (request.stageEligible && !request.requiresMigrationReview && !request.reviewReason &&
      !request.candidateType && included.has(`${request.number}:${request.sha}`)) continue;
    const eligible = request.candidateType ? request.migrationEligible : request.stageEligible && !request.requiresMigrationReview;
    const compatibility = request.compatibility;
    const state = request.qa?.state === 'passed' && eligible ? 'ready' : request.qa?.state === 'failed' || request.qa?.state === 'stale' ||
      compatibility?.state === 'waiting' || compatibility?.state === 'unknown' ? 'warning' : 'review';
    items.push({ key: `pr:${request.number}:${request.sha}:${request.qa?.state ?? 'unverified'}${compatibility ? `:${compatibility.state}` : ''}${compilerRequest && compiler ? `:${compiler.revision}` : ''}`, label: `#${request.number} ${request.title}`, href: `#request-${request.number}`, state,
      detail: state === 'ready' ? 'Exact candidate tests passed; review before staging.' : compatibility?.reason ?? request.migrationReason ?? request.reviewReason ?? request.qa?.reason ?? (compilerRequest ? compiler?.guidance : undefined) ?? 'Review the update and its test status.' });
  }
  if (automaticReview && automaticCompiler) {
    const ready = automaticCompiler.state === 'ready' || Boolean(automaticStage && stageReady);
    items.push({ key: 'typescript7:auto:' + automaticCompiler.state + ':' + (automaticCompiler.sha ?? compiler?.revision ?? 'current'),
      label: automaticStage ? (stageReady ? 'Review private TypeScript 7 staging' : 'TypeScript 7 staging needs verification') : ready ? 'TypeScript 7 migration ready for approval' : 'TypeScript 7 migration: ' + automaticCompiler.state,
      href: '#typescript-migration-title', state: ready ? 'ready' : automaticCompiler.state === 'failed' || automaticStage ? 'warning' : 'review',
      detail: automaticCompiler.reason });
  } else if (needsCompilerReview && !compilerPrimary && compiler) {
    items.push({ key: `typescript7:${compiler.revision}`, label: 'TypeScript 7 migration', href: '#typescript-migration-title',
      state: compiler.state === 'review' ? 'review' : 'warning', detail: compiler.guidance });
  }
  const stack = status?.technologyStack;
  if (stack) {
    const requests = (status?.openRequests ?? []).filter(request => request.state === 'open');
    const represented = (name: string, path: string, latest?: string) => requests.some(request => {
      const direct = /^Bump (.+?) from \d+\.\d+\.\d+ to (\d+\.\d+\.\d+)$/i.exec(request.title);
      if (direct?.[1] === name && direct[2] === latest) return true;
      if (path === 'major' && request.candidateType === 'technology-major') {
        if (/\bfontsource-major group\b/i.test(request.title)) return name.startsWith('@fontsource/') || name.startsWith('@fontsource-variable/');
        if (/\breact-major group\b/i.test(request.title)) return ['react', 'react-dom', '@types/react', '@types/react-dom'].includes(name);
        if (/\bastro-major group\b/i.test(request.title)) return name === 'astro' || name.startsWith('@astrojs/');
      }
      if (path === 'batch' && /\b(?:group)\b/i.test(request.title)) {
        if (/\bcompatible-dependencies\b/i.test(request.title)) return !request.candidateType;
        if (/\bastro group\b/i.test(request.title)) return name === 'astro' || name.startsWith('@astrojs/');
        if (/\btinacms group\b/i.test(request.title)) return name === 'tinacms' || name.startsWith('@tinacms/');
      }
      return false;
    });
    const uncovered = stack.dependencies.filter(dependency => dependency.state === 'available' && dependency.latest &&
      !['typescript', 'tina'].includes(dependency.path) &&
      !(status?.packages ?? []).some(pkg => pkg.name === dependency.name && pkg.latest === dependency.latest && pkg.state === 'available') &&
      !represented(dependency.name, dependency.path, dependency.latest));
    for (const path of ['batch', 'major'] as const) {
      const updates = uncovered.filter(dependency => dependency.path === path);
      if (!updates.length) continue;
      const versions = updates.map(update => `${update.name}@${update.latest}`).sort();
      items.push({ key: `stack:${path}:${versions.join(',')}`, label: `${updates.length} stable npm ${path === 'major' ? 'major upgrade' : 'update'}${updates.length === 1 ? '' : 's'} to review`,
        href: '#technology-stack-title', state: 'review', detail: `${versions.slice(0, 5).join(', ')}${versions.length > 5 ? ` and ${versions.length - 5} more` : ''}. ${path === 'major' ? 'Each major requires individual migration and compatibility review.' : 'Scheduled dependency requests and Update All prepare compatible changes for testing.'}` });
    }
    if ((stack.node.state === 'available' || stack.node.supported === false) && !requests.some(request => request.reviewPath === 'node-runtime')) {
      items.push({ key: `stack:node:${stack.node.latest ?? 'support-ended'}:${stack.node.configured.join(',')}`, label: 'Review Node.js runtime',
        href: '#technology-stack-title', state: stack.node.supported === false ? 'warning' : 'review', detail: 'Use the separate runtime review workflow and confirm hosted provider support before approving a new runtime configuration.' });
    }
    const actions = stack.actions.filter(action => action.state === 'available' && action.latest);
    if (actions.length && !requests.some(request => request.reviewPath === 'github-actions')) {
      items.push({ key: `stack:actions:${actions.map(action => `${action.name}@${action.latest}`).sort().join(',')}`, label: `${actions.length} GitHub Actions update${actions.length === 1 ? '' : 's'} to review`,
        href: '#technology-stack-title', state: 'review', detail: 'Verify the exact upstream release pins with the trusted workflow before reviewing the infrastructure pull request.' });
    }
  }
  if (batch && ['ready', 'failed', 'blocked', 'stale'].includes(batch.state)) {
    items.push({ key: `batch:${batch.state}:${batch.sha ?? batch.preparationUrl ?? 'current'}`, label: `Update All: ${batch.state}`, href: '#batch-title',
      state: batch.state === 'ready' && verifiedReport ? 'ready' : 'warning', detail: batch.reason ?? (batch.state === 'ready' && !verifiedReport ? 'Verify the exact current combined candidate and test result before staging.' : undefined) });
  }

  if (batch?.state === 'staged') {
    const ready = Boolean(verifiedReport && stageReady);
    items.push({ key: `batch:staged:${batch.sha}:${staging?.sha ?? 'pending'}:${ready ? 'review' : 'check'}`,
      label: ready ? 'Review staged Update All' : 'Private Update All staging needs verification', href: '#staging-title', state: ready ? 'ready' : 'warning',
      detail: ready ? 'The combined staging checks passed. Review the private candidate before preparing a separate release.' : 'Verify the exact current private staging deployment and compatibility checks before owner review.' });
  } else if (!automaticStage && !verifiedReport && !staging?.appliedRelease && !staging?.appliedMigration && (staging?.qa?.state === 'failed' || staging?.mainFreshness === 'behind')) {
    // A newly verified batch is the current replacement for an older stage.
    // Keep the stage issue visible whenever there is no verified combined candidate.
    items.push({ key: `staging:${staging.sha ?? 'current'}:${staging.qa?.state}:${staging.mainFreshness}`, label: 'Private staging needs review', href: '#staging-title', state: 'warning', detail: staging.qa?.reason ?? 'Verify staging against the current main commit.' });
  } else if (!automaticStage && !verifiedReport && !staging?.appliedRelease && !staging?.appliedMigration && currentMain && gitCommit(staging?.sha) && staging?.sha !== currentMain && stageReady) {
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
    || Boolean(needsCompilerReview && (compiler?.incomplete || automaticCompiler?.state === 'unverified'))
    || Boolean(stack?.incomplete)
    || !security || security.state === 'unverified';
  return { count: status || (security && security.state !== 'unverified') ? items.length : null, incomplete, items };
}
