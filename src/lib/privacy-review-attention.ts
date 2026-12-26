import type { PrivacyCase, PrivacyMode } from './privacy-records';
import {
  retentionDate, retentionReferencePattern, retentionSourceLabels,
  type RetentionCandidate, type RetentionInventory, type RetentionSourceId,
} from './privacy-retention';

type SourceAttention = {
  reviewCount: number;
  verificationCount: number;
  count: number;
  incomplete: boolean;
};

export type PrivacyReviewAttention = {
  mode: PrivacyMode;
  /** Known, distinct work across the inventory and register; null when neither could load. */
  count: number | null;
  incomplete: boolean;
  computedAt: string;
  checkedAt?: string;
  candidateCount: number;
  reviewCount: number;
  verificationCount: number;
  openCaseCount: number;
  dueCaseCount: number;
  holdCaseCount: number;
  warningCount: number;
  registerIncomplete: boolean;
  inventoryIncomplete: boolean;
  sources: Record<RetentionSourceId, SourceAttention>;
};

type AttentionInput = {
  mode: PrivacyMode;
  inventory?: RetentionInventory;
  records?: readonly PrivacyCase[];
  registerNotice?: string;
  now?: Date;
};

const sourceIds = Object.keys(retentionSourceLabels) as RetentionSourceId[];
const manilaDateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
});

function manilaDate(now: Date) {
  const parts = manilaDateFormat.formatToParts(now);
  const part = (type: string) => parts.find(item => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function privacyCandidateReference(candidate: RetentionCandidate, mode: PrivacyMode) {
  return mode === 'hosted'
    ? `${candidate.source}:${candidate.reference}`
    : `QA-${candidate.source}-${candidate.reference}`;
}

function currentCandidate(candidate: RetentionCandidate, now: Date) {
  if (!sourceIds.includes(candidate.source) || !retentionReferencePattern.test(candidate.reference)) return false;
  const date = retentionDate(candidate.reviewAt);
  return !date || Date.parse(date) <= now.valueOf();
}

export function isUntrackedRetentionCandidate(candidate: RetentionCandidate, inventory: RetentionInventory,
  records?: readonly PrivacyCase[], now = new Date()) {
  if (!currentCandidate(candidate, now)) return false;
  const reference = privacyCandidateReference(candidate, inventory.mode);
  return !(records ?? []).some(record => record.kind === 'retention-review' && record.status === 'open' && record.reference === reference);
}

export function isPrivacyCaseDue(record: PrivacyCase, now = new Date()) {
  return Boolean(record.status === 'open' && record.reviewOn && record.reviewOn <= manilaDate(now));
}

/** A current workload, independent of whether the daily digest has already sent a reminder. */
export function getPrivacyReviewAttention({ mode, inventory: suppliedInventory, records, registerNotice, now = new Date() }: AttentionInput): PrivacyReviewAttention {
  const inventory = suppliedInventory?.mode === mode ? suppliedInventory : undefined;
  const openCases = [...new Map((records ?? []).filter(record => record.status === 'open').map(record => [record.id, record])).values()];
  const registerIncomplete = records === undefined || Boolean(registerNotice?.trim());
  const sources = {} as Record<RetentionSourceId, SourceAttention>;
  let reviewCount = 0;
  let verificationCount = 0;
  let warningCount = Number(registerIncomplete);

  for (const id of sourceIds) {
    const source = inventory?.sources.find(item => item.id === id);
    const incomplete = source?.status !== 'available';
    const candidates = new Map<string, 'review' | 'verify'>();
    for (const candidate of source?.candidates ?? []) {
      if (candidate.source !== id || !isUntrackedRetentionCandidate(candidate, inventory!, records, now)) continue;
      // Count a provider record once, conservatively preserving any verification requirement.
      const certainty = candidate.certainty === 'review' && retentionDate(candidate.reviewAt) ? 'review' : 'verify';
      if (candidates.get(candidate.reference) !== 'verify') candidates.set(candidate.reference, certainty);
    }
    const count = candidates.size;
    const sourceVerification = [...candidates.values()].filter(certainty => certainty === 'verify').length;
    const sourceReview = count - sourceVerification;
    sources[id] = { reviewCount: sourceReview, verificationCount: sourceVerification, count, incomplete };
    reviewCount += sourceReview;
    verificationCount += sourceVerification;
    if (incomplete) warningCount++;
  }

  const inventoryIncomplete = sourceIds.some(id => sources[id].incomplete);
  const candidateCount = reviewCount + verificationCount;
  return {
    mode,
    count: inventory || records !== undefined ? candidateCount + openCases.length : null,
    incomplete: inventoryIncomplete || registerIncomplete,
    computedAt: now.toISOString(),
    checkedAt: retentionDate(inventory?.generatedAt),
    candidateCount, reviewCount, verificationCount,
    openCaseCount: openCases.length,
    dueCaseCount: openCases.filter(record => isPrivacyCaseDue(record, now)).length,
    holdCaseCount: openCases.filter(record => Boolean(record.holdReason)).length,
    warningCount, inventoryIncomplete, registerIncomplete, sources,
  };
}
