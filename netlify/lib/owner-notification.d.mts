export function publishedProduction(context: unknown, flagName: string): boolean;
export function ownerNotificationReference(key: string): string;
export function philippineTimeLabel(value: unknown): string | undefined;
export function isPrivateOwnerNotificationOrigin(origin: unknown): origin is string;
export function renderOwnerNotificationEmail(options: import('../../src/lib/dalayon-email.mjs').DalayonEmailOptions, sampleOrigin?: string): { text: string; html: string };
export function sendOwnerNotificationRaw(raw: string, token: string, signal?: AbortSignal): Promise<'sent' | 'rejected' | 'unknown'>;

export type OwnerNotificationOutcome = 'sent' | 'duplicate' | 'rejected' | 'unknown';

export function sendOwnerNotification(options: {
  storeName: string;
  key: string;
  kind: string;
  subject: string;
  body: { text: string; html: string };
}): Promise<OwnerNotificationOutcome>;
