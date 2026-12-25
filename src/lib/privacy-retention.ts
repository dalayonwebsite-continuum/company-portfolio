export type RetentionSourceId = 'inquiries' | 'bookings' | 'newsletter';
export type RetentionStatus = 'available' | 'partial' | 'unavailable';
export type RetentionCandidate = {
  id: string;
  source: RetentionSourceId;
  reference: string;
  lastActivity?: string;
  reviewAt?: string;
  reason: string;
  certainty: 'review' | 'verify';
};
export type RetentionSource = {
  id: RetentionSourceId;
  label: string;
  status: RetentionStatus;
  message: string;
  scanned: number;
  candidates: RetentionCandidate[];
};
export type RetentionInventory = {
  generatedAt: string;
  mode: 'hosted' | 'fixture' | 'isolated' | 'qa';
  sources: RetentionSource[];
};

export const retentionSourceLabels = {
  inquiries: 'Contact inquiries',
  bookings: 'Bookings',
  newsletter: 'Newsletter signups',
} satisfies Record<RetentionSourceId, string>;

export const retentionReferencePattern = /^[A-Za-z0-9_-]{1,128}$/;

export function retentionDate(value: unknown) {
  if (typeof value !== 'string') return undefined;
  const parts = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!parts) return undefined;
  const [, year, month, day] = parts;
  const calendar = new Date(0);
  calendar.setUTCFullYear(Number(year), Number(month) - 1, Number(day));
  if (calendar.getUTCFullYear() !== Number(year) || calendar.getUTCMonth() !== Number(month) - 1
    || calendar.getUTCDate() !== Number(day)) return undefined;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

export function latestRetentionActivity(...values: unknown[]) {
  return values.flatMap(value => retentionDate(value) ?? []).sort().at(-1);
}

export function retentionReviewDate(source: RetentionSourceId, value: string) {
  const normalized = retentionDate(value);
  if (!normalized) return undefined;
  const date = new Date(normalized);
  if (source === 'newsletter') date.setUTCDate(date.getUTCDate() + 90);
  else {
    // A calendar year keeps the month and clamps leap day to the last day of February.
    const month = date.getUTCMonth();
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCFullYear(date.getUTCFullYear() + 1);
    const endOfMonth = new Date(date);
    endOfMonth.setUTCMonth(month + 1, 0);
    date.setUTCDate(Math.min(day, endOfMonth.getUTCDate()));
  }
  return date.toISOString();
}

export function makeRetentionCandidate(source: RetentionSourceId, reference: string,
  activity: string | undefined, now: Date, reason: string, certainty: RetentionCandidate['certainty'] = 'verify'):
  RetentionCandidate | undefined {
  if (typeof reference !== 'string' || !retentionReferencePattern.test(reference)) return undefined;
  const lastActivity = retentionDate(activity);
  const reviewAt = lastActivity && retentionReviewDate(source, lastActivity);
  if (reviewAt && Date.parse(reviewAt) > now.valueOf()) return undefined;
  return {
    id: `${source}:${reference}`, source, reference, lastActivity, reviewAt,
    reason, certainty: lastActivity ? certainty : 'verify',
  };
}

// Only positive, current consent/suppression evidence may establish preservation or a review reason.
// A missing/failing lookup never establishes that a signup is unconfirmed.
export type NewsletterConsent = 'preserve' | 'unconfirmed' | 'unknown';

type ProfileMarketing = {
  consent?: string | null;
  can_receive_email_marketing?: boolean | null;
  suppression?: unknown[] | null;
  list_suppressions?: unknown[] | null;
};

export function newsletterConsentDisposition(profiles: ProfileMarketing[]): NewsletterConsent {
  if (profiles.some(marketing => ['SUBSCRIBED', 'UNSUBSCRIBED'].includes(marketing?.consent ?? '')
    || Boolean(marketing?.suppression?.length) || Boolean(marketing?.list_suppressions?.length))) return 'preserve';
  if (profiles.length === 1) {
    const marketing = profiles[0];
    if (marketing?.consent === 'NEVER_SUBSCRIBED' && typeof marketing.can_receive_email_marketing === 'boolean'
      && marketing.suppression !== undefined && marketing.list_suppressions !== undefined) return 'unconfirmed';
  }
  return 'unknown';
}

export function fixtureRetentionInventory(mode: Exclude<RetentionInventory['mode'], 'hosted'>, now = new Date()): RetentionInventory {
  const old = new Date(now);
  old.setUTCFullYear(old.getUTCFullYear() - 2);
  const signup = new Date(now);
  signup.setUTCDate(signup.getUTCDate() - 100);
  const sources: RetentionSource[] = [
    { id: 'inquiries', label: retentionSourceLabels.inquiries, status: 'available',
      message: 'Synthetic review records. No DALAYON inquiries or messages have been read.', scanned: 2,
      candidates: [makeRetentionCandidate('inquiries', 'example-inquiry-01', old.toISOString(), now,
        'Example inquiry past its review date. Verify the outcome, last activity and any hold.')!] },
    { id: 'bookings', label: retentionSourceLabels.bookings, status: 'partial',
      message: 'Synthetic partial scan. An external calendar or client history still needs review.', scanned: 2,
      candidates: [makeRetentionCandidate('bookings', 'example-booking-01', old.toISOString(), now,
        'Example past appointment. Verify inactivity and any linked service agreement.')!] },
    { id: 'newsletter', label: retentionSourceLabels.newsletter, status: 'available',
      message: 'Synthetic unconfirmed signup. Active and suppressed profiles are excluded.', scanned: 3,
      candidates: [makeRetentionCandidate('newsletter', 'example-signup-01', signup.toISOString(), now,
        'Example signup without confirmed consent. Verify that all opt-out markers will be preserved.', 'review')!] },
  ];
  return { generatedAt: now.toISOString(), mode, sources };
}
