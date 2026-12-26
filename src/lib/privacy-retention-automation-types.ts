import type { RetentionSourceId, RetentionStatus } from './privacy-retention';

// The dashboard and notification digest share only counts and health indicators.
// A provider reference, case reference or individual record never leaves the review workflow.
export type RetentionReminderSummary = {
  checkedAt: string;
  totalCandidates: number;
  totalVerification: number;
  totalCases: number;
  newCandidates: number;
  newVerification: number;
  newCases: number;
  newWarnings: number;
  registerIncomplete: boolean;
  sources: Array<{
    id: RetentionSourceId;
    status: RetentionStatus;
    scanned: number;
    candidates: number;
    verification: number;
  }>;
};

export type RetentionAutomationStatus = {
  enabled: boolean;
  senderConfigured: boolean;
  configured: boolean;
  state: 'not-run' | 'checking' | 'ok' | 'partial' | 'failed' | 'delivery-unknown';
  notification: 'not-run' | 'not-needed' | 'sent' | 'failed' | 'unknown';
  lastCheckedAt?: string;
  lastNotificationAt?: string;
  summary?: RetentionReminderSummary;
};

export type RetentionSampleStatus = {
  available: boolean;
  state: 'available' | 'sending' | 'sent' | 'failed' | 'unknown';
  attemptedAt?: string;
  nextAvailableAt?: string;
  message?: string;
};
