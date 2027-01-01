export type AutomationFrequency = 'once' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'custom';
export interface AutomationSchedule {
  enabled: boolean;
  startAt: string | null;
  frequency: AutomationFrequency;
  intervalMinutes?: number;
}
export function parseAutomationSchedule(value: unknown, minInterval?: number): AutomationSchedule | null;
export function latestScheduledOccurrence(settings: AutomationSchedule, nowMs: number): string | null;
export function nextScheduledOccurrence(settings: AutomationSchedule, nowMs: number, lastScheduledAt?: string | null): string | null;
export function sameSchedule(a?: AutomationSchedule | null, b?: AutomationSchedule | null): boolean;
