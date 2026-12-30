import type { OwnerCloudEmail, OwnerCloudEvent, OwnerCloudPhase, OwnerCloudUpdate, OwnerCloudUpdates } from './owner-cloud-updates';

export type CloudDisplayPhase = OwnerCloudPhase | 'unknown';

export const cloudPhaseLabels: Record<CloudDisplayPhase, string> = {
  queued: 'Waiting to start', cooldown: 'Scheduled', preparing: 'Preparing approved versions', 'candidate-tests': 'Compatibility and security tests',
  staging: 'Private preview tests', 'release-checks': 'Final release checks', applying: 'Applying approved update', 'post-release': 'Verifying applied update',
  applied: 'Update verified', 'already-installed': 'Already installed', blocked: 'Needs attention', cancelled: 'Cancelled', unknown: 'Status needs verification',
};

export const cloudEmailLabels: Record<OwnerCloudEmail['status'], string> = {
  'not-configured': 'Email not configured', pending: 'Email pending', processing: 'Email awaiting confirmation', sent: 'Email sent', rejected: 'Email rejected', unknown: 'Email delivery unverified',
};

const steps = ['Approved', 'Prepare and test', 'Private preview', 'Release checks', 'Apply', 'Verify', 'Complete'];
const position: Partial<Record<CloudDisplayPhase, number>> = {
  queued: 0, cooldown: 0, preparing: 1, 'candidate-tests': 1, staging: 2, 'release-checks': 3, applying: 4, 'post-release': 5, applied: 6,
};

export function cloudSteps(phase: CloudDisplayPhase, lastPhase?: OwnerCloudPhase) {
  const step = position[phase === 'blocked' && lastPhase ? lastPhase : phase];
  if (step === undefined || phase === 'already-installed' || phase === 'cancelled') return [];
  return steps.map((label, index) => ({ label, state: (index < step || phase === 'applied' ? 'complete' : index > step ? 'waiting' : phase === 'blocked' ? 'blocked' : 'current') as 'complete' | 'waiting' | 'blocked' | 'current' }));
}

export function cloudPhaseTone(phase: CloudDisplayPhase) {
  return phase === 'applied' ? 'good' : phase === 'blocked' ? 'bad' : ['already-installed', 'cancelled', 'unknown'].includes(phase) ? 'neutral' : 'attention';
}

export function cloudPhaseRunning(phase: CloudDisplayPhase) {
  return ['preparing', 'candidate-tests', 'staging', 'release-checks', 'applying', 'post-release'].includes(phase);
}

export type OwnerCloudProgress = {
  grantId: string; targets: OwnerCloudUpdate[]; phase: CloudDisplayPhase; currentSteps: ReturnType<typeof cloudSteps>;
  eligibleAt?: string; updatedAt?: string; runUrl?: string; message?: string;
};

function latestDate(values: (string | undefined)[]) {
  return values.every(value => value && Number.isFinite(Date.parse(value))) ? values.slice().sort().at(-1) : undefined;
}

function groupedPhase(targets: OwnerCloudUpdate[]): CloudDisplayPhase {
  const phases = [...new Set(targets.map(target => target.phase))];
  if (phases.length === 1) return phases[0];
  // Before the worker writes a shared marker, targets can have different
  // individual cooldowns. The whole exact approval waits for its last target.
  if (phases.every(phase => phase === 'queued' || phase === 'cooldown')) return 'cooldown';
  return 'unknown';
}

function progressFor(grantId: string, targets: OwnerCloudUpdate[]): OwnerCloudProgress {
  const phase = groupedPhase(targets);
  const lastPhases = [...new Set(targets.map(target => target.lastPhase))];
  const runUrls = [...new Set(targets.map(target => target.runUrl))];
  const messages = [...new Set(targets.map(target => target.message))];
  return { grantId, targets, phase, currentSteps: cloudSteps(phase, lastPhases.length === 1 ? lastPhases[0] : undefined),
    eligibleAt: latestDate(targets.map(target => target.eligibleAt)), updatedAt: latestDate(targets.map(target => target.updatedAt)),
    runUrl: runUrls.length === 1 ? runUrls[0] : undefined, message: messages.length === 1 ? messages[0] : undefined };
}

type CloudNotice = Omit<OwnerCloudEvent, 'phase'> & { phase: CloudDisplayPhase; latestOnly?: true };

export function ownerCloudProgressView(cloud: OwnerCloudUpdates | undefined) {
  const groups = new Map<string, OwnerCloudUpdate[]>();
  for (const target of cloud?.approvals ?? []) {
    const targets = groups.get(target.grantId) ?? [];
    targets.push(target);
    groups.set(target.grantId, targets);
  }
  const all = [...groups].map(([grant, targets]) => progressFor(grant, targets));
  const completed = all.filter(group => ['applied', 'already-installed', 'cancelled'].includes(group.phase));
  const pending = all.filter(group => !completed.includes(group));
  const notices: CloudNotice[] = [...(cloud?.events ?? [])];
  for (const group of all) {
    // Legacy records or new approvals may have only a current status. Show that
    // status as such, without fabricating an earlier event or its timestamp.
    if (!notices.some(event => event.grantId === group.grantId && event.phase === group.phase)) {
      notices.push({ id: `latest:${group.grantId}:${group.phase}`, grantId: group.grantId, phase: group.phase, updatedAt: group.updatedAt,
        runUrl: group.runUrl, message: group.message, latestOnly: true });
    }
  }
  notices.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  return { pending, completed, notices, emails: cloud?.notifications ?? [],
    targetsByGrant: groups, summary: all.map(group => ({ grantId: group.grantId, phase: group.phase, count: group.targets.length })) };
}

type CloudProgressSummary = { grantId: string; phase: CloudDisplayPhase; count: number };

/** Announce changes to an already observed grant once, even if it spans several packages. */
export function changedCloudProgress(previous: unknown, current: CloudProgressSummary[]) {
  if (!Array.isArray(previous)) return [];
  const previousPhases = new Map(previous.flatMap(entry => entry && typeof entry.grantId === 'string' && typeof entry.phase === 'string' ? [[entry.grantId, entry.phase]] : []));
  return current.filter(item => previousPhases.has(item.grantId) && previousPhases.get(item.grantId) !== item.phase);
}
