import type { OwnerCloudEmail, OwnerCloudEvent, OwnerCloudPhase, OwnerCloudUpdate, OwnerCloudUpdates } from './owner-cloud-updates';

export type CloudDisplayPhase = OwnerCloudPhase | 'unknown';

export const cloudPhaseLabels: Record<CloudDisplayPhase, string> = {
  queued: 'Scheduled', cooldown: 'Scheduled', preparing: 'In progress', 'candidate-tests': 'In progress',
  staging: 'In progress', 'release-checks': 'In progress', applying: 'In progress', 'post-release': 'In progress',
  applied: 'Implemented', 'already-installed': 'Already installed', blocked: 'Needs attention', cancelled: 'Cancelled', unknown: 'Needs attention',
};

export const cloudEmailLabels: Record<OwnerCloudEmail['status'], string> = {
  'not-configured': 'Email not configured', pending: 'Email pending', processing: 'Email awaiting confirmation', sent: 'Email sent', rejected: 'Email rejected', unknown: 'Email delivery unverified',
};

export function cloudPhaseTone(phase: CloudDisplayPhase) {
  return phase === 'applied' ? 'good' : phase === 'blocked' ? 'bad' : ['already-installed', 'cancelled'].includes(phase) ? 'neutral' : 'attention';
}

export function cloudPhaseRunning(phase: CloudDisplayPhase) {
  return ['preparing', 'candidate-tests', 'staging', 'release-checks', 'applying', 'post-release'].includes(phase);
}

export type OwnerCloudProgress = {
  grantId: string; targets: OwnerCloudUpdate[]; phase: CloudDisplayPhase;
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
  const runUrls = [...new Set(targets.map(target => target.runUrl))];
  const messages = [...new Set(targets.map(target => target.message))];
  return { grantId, targets, phase,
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
  // Retain the recorded exact phase, time and workflow link for each meaningful
  // owner-visible change. Consecutive internal phases in the same simple state
  // are presented once, using the latest verified evidence for that state.
  const noticesByGrant = new Map<string, CloudNotice[]>();
  for (const event of [...(cloud?.events ?? [])].sort((a, b) => (a.updatedAt ?? '').localeCompare(b.updatedAt ?? ''))) {
    const notices = noticesByGrant.get(event.grantId) ?? [];
    const previous = notices.at(-1);
    if (previous && cloudPhaseLabels[previous.phase] === cloudPhaseLabels[event.phase]) notices.pop();
    notices.push(event);
    noticesByGrant.set(event.grantId, notices);
  }
  for (const group of all) {
    // Legacy records or new approvals may have only a current status. Show that
    // status as such, without fabricating an earlier event or its timestamp.
    const notices = noticesByGrant.get(group.grantId) ?? [];
    const previous = notices.at(-1);
    if (!previous || cloudPhaseLabels[previous.phase] !== cloudPhaseLabels[group.phase]) {
      notices.push({ id: `latest:${group.grantId}:${group.phase}`, grantId: group.grantId, phase: group.phase, updatedAt: group.updatedAt,
        runUrl: group.runUrl, message: group.message, latestOnly: true });
    }
    noticesByGrant.set(group.grantId, notices);
  }
  const notices = [...noticesByGrant.values()].flat();
  notices.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  return { pending, completed, notices, emails: cloud?.notifications ?? [],
    targetsByGrant: groups, summary: all.map(group => ({ grantId: group.grantId, phase: group.phase, count: group.targets.length })) };
}

type CloudProgressSummary = { grantId: string; phase: CloudDisplayPhase; count: number };

/** Announce verified completion or a new issue once per observed grant, never an internal progress step. */
export function changedCloudProgress(previous: unknown, current: CloudProgressSummary[]) {
  if (!Array.isArray(previous)) return [];
  const previousPhases = new Map(previous.flatMap(entry => entry && typeof entry.grantId === 'string' && typeof entry.phase === 'string' && Object.hasOwn(cloudPhaseLabels, entry.phase)
    ? [[entry.grantId, cloudPhaseLabels[entry.phase as CloudDisplayPhase]]] : []));
  return current.filter(item => {
    const label = cloudPhaseLabels[item.phase];
    return (label === 'Implemented' || label === 'Needs attention') && previousPhases.has(item.grantId) && previousPhases.get(item.grantId) !== label;
  });
}
