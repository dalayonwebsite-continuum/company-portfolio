export function publishedProduction(context: unknown, flagName: string): boolean;
export function ownerNotificationReference(key: string): string;
export function philippineTimeLabel(value: unknown): string | undefined;

export type OwnerNotificationOutcome = 'sent' | 'duplicate' | 'rejected' | 'unknown';

export function sendOwnerNotification(options: {
  storeName: string;
  key: string;
  kind: string;
  subject: string;
  body: { text: string; html: string };
}): Promise<OwnerNotificationOutcome>;
