import { createHash } from 'node:crypto';
import { websiteActivityEditorRoute } from '../../src/lib/editor-pages.ts';
import { isContactFormName } from '../../src/lib/site-forms.ts';
import { ownerNotificationReference, philippineTimeLabel, publishedProduction, renderOwnerNotificationEmail, sendOwnerNotification } from './owner-notification.mjs';
import { runRuntimeEvent } from './automation-runtime.mjs';

const submissionIdPattern = /^[a-z\d_-]{1,128}$/i;
const contactNamePattern = /^contact(?:-[a-z0-9]+)*$/;
const reviewUrl = 'https://dalayon-website-continuum.netlify.app/admin/index.html#/~' + websiteActivityEditorRoute;

export function brandedInquiryEnabled(context) {
  return publishedProduction(context, 'DALAYON_BRANDED_INQUIRY_NOTIFICATIONS_ENABLED');
}

export function isVerifiedContactEvent(payload) {
  const name = payload?.form_name;
  return typeof name === 'string' && contactNamePattern.test(name) && isContactFormName(name)
    && typeof payload.id === 'string' && submissionIdPattern.test(payload.id)
    && payload.data !== null && typeof payload.data === 'object' && !Array.isArray(payload.data)
    && !payload.data['bot-field'];
}

function submissionKey(id) {
  return createHash('sha256').update(id).digest('hex');
}

/** @param {string} [sampleOrigin] */
export function renderInquiryNotification(key, submittedAt, sampleOrigin) {
  const rows = [{ label: 'Notification reference', value: ownerNotificationReference(key) }];
  const received = philippineTimeLabel(submittedAt);
  if (received) rows.unshift({ label: 'Received', value: received });
  return renderOwnerNotificationEmail({
    eyebrow: 'INQUIRIES',
    title: 'A new website inquiry',
    intro: 'A verified contact form submission is ready for review.',
    sections: [{ heading: 'Review and respond', text: 'Open Inquiries in TinaCMS to read the message and reply using the DALAYON mailbox.', rows }],
    actions: [{ label: 'Review Inquiry', url: reviewUrl }],
    footer: 'For your privacy, the inquiry details are available inside the authenticated editor.',
  }, sampleOrigin);
}

/** Called only by the platform-verified submission event; no public email endpoint exists. */
export async function notifyVerifiedContact(payload, context) {
  if (!brandedInquiryEnabled(context) || !isVerifiedContactEvent(payload)) return 'ignored';
  const key = submissionKey(payload.id);
  return runRuntimeEvent('inquiry-notifications', context, () => sendOwnerNotification({ storeName: 'dalayon-branded-inquiry-notifications', key, kind: 'inquiry',
    subject: `New DALAYON Contact Inquiry [${ownerNotificationReference(key)}]`, body: renderInquiryNotification(key, payload.created_at) })).catch(() => 'rejected');
}
