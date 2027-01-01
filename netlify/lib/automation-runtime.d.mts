export type RuntimeAutomationId = 'privacy-retention' | 'system-update-reminders' | 'gmail-sync' | 'inquiry-notifications' | 'booking-notifications' | 'newsletter-notifications' | 'newsletter-forwarding';
export type RuntimeAutomationSettings = { enabled: boolean; startAt: string | null; frequency: 'once' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'custom'; intervalMinutes?: number };
export type RuntimeAutomationOutcome = 'success' | 'failed' | 'skipped' | 'waiting' | 'unknown';
export type RuntimeAutomationRun = { id: string; featureId: RuntimeAutomationId; trigger: 'schedule' | 'event'; outcome: RuntimeAutomationOutcome; reason: string; startedAt: string; finishedAt: string; durationMs: number; count?: number };
export type RuntimeAutomationDay = { day: string; runs: number; durationMs: number; success: number; failed: number; skipped: number; waiting: number; unknown: number; workCount?: number; workCountRuns?: number };
export type RuntimeAutomationChange = { at: string; actor: string; previous: RuntimeAutomationSettings; settings: RuntimeAutomationSettings };
export type RuntimeAutomationStatus = {
  id: RuntimeAutomationId; settings: RuntimeAutomationSettings; revision: string | null; changes: RuntimeAutomationChange[];
  updatedAt: string | null; updatedBy: string | null; nextRun: string | null; lastRun: RuntimeAutomationRun | null;
  runs: RuntimeAutomationRun[]; days: RuntimeAutomationDay[]; effective: 'on' | 'off' | 'unavailable'; notice?: string; canEdit: boolean; canRun: false;
  historyAvailable: boolean; claimAvailable: boolean; scheduleComplete: boolean; workMetric: { label: string; source: string };
};
export const runtimeAutomationIds: readonly RuntimeAutomationId[];
export function validateRuntimeAutomationSettings(id: string, value: unknown): RuntimeAutomationSettings;
export function runtimePublishedProduction(context: unknown): boolean;
export function getRuntimeAutomationStatus(id: RuntimeAutomationId, options?: { readStorage?: boolean; trustedProduction?: boolean }): Promise<RuntimeAutomationStatus>;
export function saveRuntimeAutomationSettings(id: RuntimeAutomationId, settings: unknown, expectedRevision: string | null, actor: string, options?: { trustedProduction?: boolean }): Promise<RuntimeAutomationStatus>;
export function runScheduledAutomation<T extends string>(id: RuntimeAutomationId, context: unknown, execute: (budgetMs: number) => Promise<T | { outcome: T; count?: number }>): Promise<T | 'disabled' | 'not-due' | 'paused' | 'failed'>;
export function runRuntimeEvent<T extends string>(id: RuntimeAutomationId, context: unknown, execute: () => Promise<T>, pausedResult?: string): Promise<T | string>;
