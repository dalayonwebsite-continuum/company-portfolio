import { createHash } from 'node:crypto';
import type { PrivacyCase } from './privacy-records';
import type { RetentionReminderSummary } from './privacy-retention-automation-types';
import { retentionDate, retentionReferencePattern, retentionSourceLabels, type RetentionInventory, type RetentionSourceId } from './privacy-retention';

export type { RetentionReminderSummary } from './privacy-retention-automation-types';

export type RetentionReminderPlan = {
  keys: string[];
  nextAlertedKeys: string[];
  summary: RetentionReminderSummary;
  hasAlerts: boolean;
};

type PlanInput = {
  inventory: RetentionInventory;
  records: readonly PrivacyCase[];
  alertedKeys: readonly string[];
  now: Date;
  registerNotice?: string;
};

function opaqueKey(kind: 'record' | 'health', ...parts: string[]) {
  return kind + ':' + createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

function manilaDate(now: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const part = (type: string) => parts.find(item => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function candidateReference(inventory: RetentionInventory, source: RetentionSourceId, reference: string) {
  return inventory.mode === 'hosted' ? `${source}:${reference}` : `QA-${source}-${reference}`;
}

/** Plan a read-only digest. Persist nextAlertedKeys only when its delivery is accepted, or no alert is needed. */
export function planRetentionReminders({ inventory, records, alertedKeys, now, registerNotice }: PlanInput): RetentionReminderPlan {
  const previous = new Set(alertedKeys);
  const newKeys = new Set<string>();
  const currentHealth = new Set<string>();
  const observedRecords = new Set<string>();
  const openReviews = new Set(records.filter(record => record.kind === 'retention-review' && record.status === 'open').map(record => record.reference));
  const summary: RetentionReminderSummary = {
    checkedAt: inventory.generatedAt,
    totalCandidates: 0,
    totalVerification: 0,
    totalCases: 0,
    newCandidates: 0,
    newVerification: 0,
    newCases: 0,
    newWarnings: 0,
    registerIncomplete: Boolean(registerNotice?.trim()),
    sources: [],
  };

  for (const id of Object.keys(retentionSourceLabels) as RetentionSourceId[]) {
    const source = inventory.sources.find(item => item.id === id);
    const sourceSummary: RetentionReminderSummary['sources'][number] = {
      id, status: source?.status ?? 'unavailable', scanned: source?.scanned ?? 0, candidates: 0, verification: 0,
    };
    if (sourceSummary.status !== 'available') currentHealth.add(opaqueKey('health', 'source', id));
    for (const candidate of source?.candidates ?? []) {
      if (candidate.source !== id || !retentionReferencePattern.test(candidate.reference)) continue;
      if (openReviews.has(candidateReference(inventory, id, candidate.reference))) continue;
      const reviewAt = retentionDate(candidate.reviewAt);
      if (reviewAt && Date.parse(reviewAt) > now.valueOf()) continue;
      // A new verified activity/review date changes the review episode. A certainty change
      // for the same date does not cause another notification for the same record.
      const episode = reviewAt ?? `unknown-date:${retentionDate(candidate.lastActivity) ?? 'unknown-activity'}`;
      const key = opaqueKey('record', 'candidate', id, candidate.reference, episode);
      if (observedRecords.has(key)) continue;
      observedRecords.add(key);
      const newlyDue = !previous.has(key);
      if (reviewAt && candidate.certainty === 'review') {
        sourceSummary.candidates++;
        summary.totalCandidates++;
        if (newlyDue) summary.newCandidates++;
      } else {
        sourceSummary.verification++;
        summary.totalVerification++;
        if (newlyDue) summary.newVerification++;
      }
      if (newlyDue) newKeys.add(key);
    }
    summary.sources.push(sourceSummary);
  }

  const today = manilaDate(now);
  for (const record of records) {
    if (record.status !== 'open' || !record.reviewOn || record.reviewOn > today) continue;
    // Case holds still require review. Nothing in the planner changes the case or its hold.
    const key = opaqueKey('record', 'case', record.id, record.reviewOn);
    if (observedRecords.has(key)) continue;
    observedRecords.add(key);
    summary.totalCases++;
    if (!previous.has(key)) {
      summary.newCases++;
      newKeys.add(key);
    }
  }

  if (summary.registerIncomplete) currentHealth.add(opaqueKey('health', 'register'));
  for (const key of currentHealth) {
    if (!previous.has(key)) {
      summary.newWarnings++;
      newKeys.add(key);
    }
  }

  // Never expire a delivered record reminder based on a scan that might be incomplete.
  // Only health warnings reset when the respective provider/register becomes healthy again.
  const retainedKeys = alertedKeys.filter(key => key.startsWith('record:') || currentHealth.has(key));
  return {
    keys: [...newKeys].sort(),
    nextAlertedKeys: [...new Set([...retainedKeys, ...newKeys])].sort(),
    summary,
    hasAlerts: newKeys.size > 0,
  };
}
