import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { runRuntimeEvent } from './automation-runtime.mjs';
import { bookingsEditorRoute } from '../../src/lib/editor-pages.ts';
import { ownerNotificationReference, philippineTimeLabel, publishedProduction, renderOwnerNotificationEmail, sendOwnerNotification } from './owner-notification.mjs';

const flagName = 'DALAYON_BRANDED_BOOKING_NOTIFICATIONS_ENABLED';
const reviewUrl = 'https://dalayon-website-continuum.netlify.app/admin/index.html#/~' + bookingsEditorRoute;
const bodyLimit = 256 * 1024;
const replayWindow = 7 * 24 * 60 * 60 * 1000;
const futureTolerance = 5 * 60 * 1000;
const isoTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const uidPattern = /^[a-z\d_-]{1,128}$/i;
const events = {
  BOOKING_REQUESTED: { statuses: ['PENDING'], title: 'A new booking request', status: 'Pending', detail: 'Open Pending in Bookings to review and approve or decline the request.' },
  BOOKING_CREATED: { statuses: ['ACCEPTED'], title: 'A booking is confirmed', status: 'Confirmed', detail: 'Open Upcoming in Bookings to review the confirmed meeting.' },
  BOOKING_RESCHEDULED: { statuses: ['ACCEPTED', 'PENDING'], title: 'A booking was rescheduled', status: 'Rescheduled', detail: 'Check Upcoming or Pending in Bookings for the new time and approval status.' },
  BOOKING_CANCELLED: { statuses: ['CANCELLED'], title: 'A booking was canceled', status: 'Canceled', detail: 'Open Canceled in Bookings to review the appointment change.' },
  BOOKING_REJECTED: { statuses: ['REJECTED'], title: 'A booking was declined', status: 'Declined', detail: 'Open Bookings to check your remaining requests. Use Open Cal.com to review the declined booking history.' },
};

function verifiedSignature(signature, raw, secret) {
  if (!signature || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac('sha256', secret).update(raw).digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

function timestamp(value) {
  return typeof value === 'string' && isoTimestamp.test(value) ? Date.parse(value) : NaN;
}

function notificationKey(eventType, eventTypeId, uid) {
  // A reschedule receives a new Cal.com booking UID. Each lifecycle event can
  // notify once regardless of whether retry delivery timestamps change.
  return createHash('sha256').update(`${eventType}\n${eventTypeId}\n${uid}`).digest('hex');
}

/** @param {string} [sampleOrigin] */
export function renderBookingNotification(key, eventType, occurredAt, sampleOrigin) {
  const event = Object.hasOwn(events, eventType) ? events[eventType] : undefined;
  if (!event) throw new Error('Invalid booking notification event.');
  const rows = [{ label: 'Status', value: event.status }, { label: 'Notification reference', value: ownerNotificationReference(key) }];
  const received = philippineTimeLabel(occurredAt);
  if (received) rows.splice(1, 0, { label: 'Event time', value: received });
  return renderOwnerNotificationEmail({
    eyebrow: 'BOOKINGS', title: event.title,
    intro: 'A Discovery Call booking has been updated in DALAYON’s scheduling account.',
    sections: [{ heading: 'Review the booking', text: event.detail, rows }],
    actions: [{ label: 'Review Bookings', url: reviewUrl }],
    footer: 'Booking details, guest information and meeting invitations remain in the authenticated booking tools.',
  }, sampleOrigin);
}

function response(status) {
  return new Response(null, { status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } });
}

/** Cal.com booking-link webhook. Untrusted requests never reach any mail, booking or storage provider. */
export async function handleCalBookingNotification(request, context) {
  if (!publishedProduction(context, flagName)) return response(404);
  if (request.method !== 'POST') return response(405);
  const secret = process.env.CALCOM_BOOKING_WEBHOOK_SECRET;
  const eventTypeId = process.env.CALCOM_EVENT_TYPE_ID?.trim();
  if (!secret || Buffer.byteLength(secret) < 32 || Buffer.byteLength(secret) > 256 || !/^[1-9]\d*$/.test(eventTypeId ?? '')) {
    return response(503);
  }
  const signature = request.headers.get('x-cal-signature-256');
  if (!signature || !/^[a-f0-9]{64}$/i.test(signature)) return response(401);
  if (request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') return response(415);
  if (Number(request.headers.get('content-length')) > bodyLimit) return response(413);
  const raw = await request.arrayBuffer().then(buffer => Buffer.from(buffer)).catch(() => undefined);
  if (!raw) return response(400);
  if (raw.length > bodyLimit) return response(413);
  if (!verifiedSignature(signature, raw, secret)) return response(401);

  let event;
  try { event = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); } catch { return response(400); }
  if (typeof event?.triggerEvent !== 'string') return response(400);
  if (!Object.hasOwn(events, event.triggerEvent)) return response(204);
  const booking = event.payload;
  if (!booking || !Number.isSafeInteger(booking.eventTypeId) || booking.eventTypeId < 1) return response(400);
  if (String(booking.eventTypeId) !== eventTypeId) return response(204);
  const occurredAt = timestamp(event.createdAt);
  const now = Date.now();
  if (!Number.isFinite(occurredAt) || occurredAt < now - replayWindow || occurredAt > now + futureTolerance
    || typeof booking.uid !== 'string' || !uidPattern.test(booking.uid) || !Number.isSafeInteger(booking.bookingId) || booking.bookingId < 1
    || !events[event.triggerEvent].statuses.includes(booking.status)) return response(400);

  const key = notificationKey(event.triggerEvent, eventTypeId, booking.uid);
  const subject = `DALAYON Booking ${events[event.triggerEvent].status} [${ownerNotificationReference(key)}]`;
  const result = await runRuntimeEvent('booking-notifications', context, () => sendOwnerNotification({
    storeName: 'dalayon-branded-booking-notifications', key, kind: 'booking', subject,
    body: renderBookingNotification(key, event.triggerEvent, event.createdAt),
  })).catch(() => 'rejected');
  if (result === 'rejected' || result === 'unknown') console.warn('DALAYON booking notification result:', result);
  else console.info('DALAYON booking notification result:', result);
  return response(result === 'rejected' ? 503 : 204);
}
