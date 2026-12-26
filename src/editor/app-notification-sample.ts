import { createHash } from 'node:crypto';
import { renderInquiryNotification } from '../../netlify/lib/branded-inquiry.mjs';
import { renderBookingNotification } from '../../netlify/lib/branded-booking.mjs';
import { renderNewsletterNotification } from '../../netlify/lib/branded-newsletter.mjs';
import { isPrivateOwnerNotificationOrigin, sendOwnerNotificationRaw } from '../../netlify/lib/owner-notification.mjs';
import { dalayonEmailRaw } from '../lib/dalayon-email-mime.mjs';
import { appNotificationSampleKinds, type AppNotificationSampleKind, type AppNotificationSamples } from '../lib/app-notification-sample-types';
import { contactReplyMailbox, contactReplySettings, gmailAccessToken } from './contact-reply-settings';
import { enabledForHostedRun, type MailDelivery } from './privacy-retention-automation';
import { createSampleAttemptStore, getRetentionSampleStatusWithDependencies, runRetentionSampleWithDependencies,
  type RetentionSampleDependencies } from './privacy-retention-sample';

// Netlify's unique DEPLOY_URL is captured at build time. An exact private candidate
// origin must also match the current build, not a branch alias or the live domain.
declare const __DALAYON_APP_NOTIFICATION_SAMPLE_ORIGIN__: string;

export function isAppNotificationSamplePreview(origin: string) {
  const buildOrigin = typeof __DALAYON_APP_NOTIFICATION_SAMPLE_ORIGIN__ === 'undefined' ? '' : __DALAYON_APP_NOTIFICATION_SAMPLE_ORIGIN__;
  return enabledForHostedRun() && isPrivateOwnerNotificationOrigin(origin) && origin === buildOrigin;
}

const storeName = 'dalayon-app-notification-samples';
const subjects: Record<AppNotificationSampleKind, string> = {
  inquiry: '[TEST] DALAYON sample inquiry notification',
  booking: '[TEST] DALAYON sample booking notification',
  newsletter: '[TEST] DALAYON sample newsletter notification',
};

/** The only sample input is a kind. Every reference, timestamp and link is server-controlled. */
export function formatAppNotificationSample(kind: AppNotificationSampleKind, now: Date, origin: string) {
  if (!isPrivateOwnerNotificationOrigin(origin)) throw new Error('Invalid private sample preview origin.');
  const reference = createHash('sha256').update('DALAYON-fictional-app-sample-v1-' + kind).digest('hex');
  const at = now.toISOString();
  switch (kind) {
    case 'inquiry': return renderInquiryNotification(reference, at, origin);
    case 'booking': return renderBookingNotification(reference, 'BOOKING_CREATED', at, origin);
    case 'newsletter': return renderNewsletterNotification(reference, at, origin);
    default: throw new Error('Invalid sample notification kind.');
  }
}

export async function sendAppNotificationSample(kind: AppNotificationSampleKind, id: string, now: Date, signal: AbortSignal, origin: string): Promise<MailDelivery> {
  if (!isAppNotificationSamplePreview(origin) || !subjects[kind] || !/^[a-z0-9-]{1,64}$/i.test(id)) return 'rejected';
  const settings = contactReplySettings();
  if (!settings || signal.aborted) return 'rejected';
  const token = await gmailAccessToken(settings, AbortSignal.any([signal, AbortSignal.timeout(3_000)])).catch(() => undefined);
  if (!token || signal.aborted) return 'rejected';
  const raw = dalayonEmailRaw({
    from: `DALAYON <${contactReplyMailbox}>`, to: contactReplyMailbox,
    subject: subjects[kind], date: now, body: formatAppNotificationSample(kind, now, origin),
    messageId: `<dalayon-app-sample-${kind}-${id}@dalayon-website-continuum.netlify.app>`,
  });
  return sendOwnerNotificationRaw(raw, token, AbortSignal.any([signal, AbortSignal.timeout(4_000)]));
}

function dependencies(kind: AppNotificationSampleKind, origin: string): RetentionSampleDependencies {
  if (!isAppNotificationSamplePreview(origin)) throw new Error('Sample notifications require the exact hosted private preview.');
  return {
    configured: Boolean(contactReplySettings()), clock: () => new Date(),
    store: createSampleAttemptStore(storeName, 'one-sample-v1-' + kind),
    send: (id, now, signal) => sendAppNotificationSample(kind, id, now, signal, origin),
  };
}

export async function getAppNotificationSamples(origin: string): Promise<AppNotificationSamples> {
  const statuses = await Promise.all(appNotificationSampleKinds.map(kind => getRetentionSampleStatusWithDependencies(dependencies(kind, origin))));
  return { samples: { inquiry: statuses[0], booking: statuses[1], newsletter: statuses[2] } };
}

export async function runAppNotificationSample(kind: AppNotificationSampleKind, origin: string): Promise<{
  outcome: 'claimed' | 'duplicate' | 'unavailable'; response: AppNotificationSamples;
}> {
  const { outcome, status } = await runRetentionSampleWithDependencies(dependencies(kind, origin));
  // Preserve this request's conservative result even if the final checkpoint was lost.
  const response = await getAppNotificationSamples(origin);
  response.samples[kind] = status;
  return { outcome, response };
}
