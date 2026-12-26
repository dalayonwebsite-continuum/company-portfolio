import type { RetentionSampleStatus } from './privacy-retention-automation-types';

export const appNotificationSampleKinds = ['inquiry', 'booking', 'newsletter'] as const;
export type AppNotificationSampleKind = typeof appNotificationSampleKinds[number];
export type AppNotificationSamples = { samples: Record<AppNotificationSampleKind, RetentionSampleStatus> };
