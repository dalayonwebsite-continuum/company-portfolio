import { latestRetentionActivity, retentionReferencePattern, type RetentionStatus } from '../lib/privacy-retention';
import { providerApiVersions } from '../lib/provider-compatibility.mjs';

export type BookingView = 'unconfirmed' | 'upcoming' | 'cancelled';
export type BookingAction = 'approve' | 'decline' | 'reschedule' | 'invite' | 'cancel';
export type BookingChange = { action: 'approve' }
  | { action: 'decline' | 'cancel'; reason: string }
  | { action: 'reschedule'; start: string; reason: string }
  | { action: 'invite'; email: string };

const bookingsApi = 'https://api.cal.com/v2/bookings';
const detailVersion = providerApiVersions.calBookingDetails;
const deniedNotice = 'Cal.com denied access. Check the server-side API key.';
const unavailableNotice = 'Bookings are temporarily unavailable. Refresh to try again or open Cal.com.';
export const bookingReasonLimit = 400;
export const defaultCancellationReason = 'Canceled by the host.';
export const bookingTimeZone = 'Asia/Manila';

type CalBooking = {
  uid: string;
  title: string;
  start: string;
  end: string;
  eventTypeId: number;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
  attendees?: { name?: string; email?: string }[];
  hosts?: { email?: string }[];
  guests?: string[];
  rescheduledToUid?: string | null;
};

type CalBookingPage = {
  status?: string;
  data?: CalBooking[];
  pagination?: { hasMore?: boolean; nextCursor?: string | null };
};

function bookingSettings(): { apiKey: string; eventTypeId: string } | { notice: string } {
  const apiKey = process.env.CALCOM_API_KEY?.trim();
  const eventTypeId = process.env.CALCOM_EVENT_TYPE_ID?.trim();
  if (!apiKey || apiKey === 'disabled' || !eventTypeId) return { notice: 'Connect DALAYON’s Cal.com account to view bookings.' };
  if (!/^[1-9]\d*$/.test(eventTypeId)) return { notice: 'Check the Cal.com Link ID configured in Netlify.' };
  return { apiKey, eventTypeId };
}

function bookingRequest(url: string | URL, apiKey: string, version: string, body?: object, signal = AbortSignal.timeout(8000)) {
  const headers = new Headers({ Authorization: `Bearer ${apiKey}`, 'cal-api-version': version });
  if (body) headers.set('Content-Type', 'application/json');
  return fetch(url, {
    headers,
    method: body ? 'POST' : 'GET',
    body: body && JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
    signal,
  });
}

export type RetentionBooking = { id: string; lastActivity?: string; hasUpdate: boolean; rescheduled: boolean };

export async function getCalRetentionBookings(signal: AbortSignal): Promise<{
  records: RetentionBooking[]; status: RetentionStatus; message: string;
}> {
  const settings = bookingSettings();
  if ('notice' in settings) return { records: [], status: 'unavailable', message: settings.notice };
  const { apiKey, eventTypeId } = settings;
  const records = new Map<string, RetentionBooking>();
  let completed = 0;
  let partial = false;
  // The booking API's current status filters use separate cursor sequences for past and cancelled.
  await Promise.all(['past', 'cancelled'].map(async view => {
    let cursor: string | undefined;
    const seen = new Set<string>();
    try {
      for (let pageNumber = 1; pageNumber <= 3; pageNumber++) {
        const url = new URL(bookingsApi);
        url.search = new URLSearchParams({ status: view, eventTypeId, limit: '50' }).toString();
        if (cursor) url.searchParams.set('cursor', cursor);
        const response = await bookingRequest(url, apiKey, providerApiVersions.calBookings, undefined, signal);
        if (!response.ok) throw new Error('Could not load Cal.com booking history.');
        const page: CalBookingPage | null = await response.json();
        if (page?.status !== 'success' || !Array.isArray(page.data)) throw new Error('Invalid Cal.com response.');
        completed++;
        if (page.data.length > 50) partial = true;
        for (const booking of page.data.slice(0, 50)) {
          if (!booking || String(booking.eventTypeId) !== eventTypeId) { partial = true; continue; }
          if (typeof booking.uid !== 'string' || !retentionReferencePattern.test(booking.uid)
            || !['accepted', 'cancelled', 'canceled', 'rejected', 'declined'].includes(booking.status ?? '')) { partial = true; continue; }
          const lastActivity = latestRetentionActivity(booking.createdAt, booking.updatedAt, booking.start, booking.end);
          const previous = records.get(booking.uid);
          records.set(booking.uid, { id: booking.uid,
            lastActivity: latestRetentionActivity(lastActivity, previous?.lastActivity),
            hasUpdate: Boolean(latestRetentionActivity(booking.updatedAt)) || Boolean(previous?.hasUpdate),
            rescheduled: Boolean(booking.rescheduledToUid) || Boolean(previous?.rescheduled),
          });
        }
        if (page.pagination?.hasMore === false && !page.pagination.nextCursor) return;
        const next = page.pagination?.nextCursor;
        if (pageNumber === 3 || page.pagination?.hasMore !== true || typeof next !== 'string'
          || !next || next.length > 2048 || seen.has(next)) { partial = true; return; }
        seen.add(next);
        cursor = next;
      }
    } catch { partial = true; }
  }));
  const status: RetentionStatus = partial ? (completed ? 'partial' : 'unavailable') : 'available';
  return { records: [...records.values()], status, message: status === 'unavailable'
    ? 'Cal.com could not load booking history. Check the server-side connection.'
    : status === 'partial' ? 'The bounded scan did not cover all Cal.com past and cancelled bookings. Continue in Cal.com.'
      : 'Cal.com past and cancelled bookings for the configured booking event were scanned.' };
}

export async function getCalBookings(view: BookingView, cursor?: string) {
  const settings = bookingSettings();
  if ('notice' in settings) return { notice: settings.notice };
  const { apiKey, eventTypeId } = settings;
  const url = new URL(bookingsApi);
  url.searchParams.set('status', view);
  url.searchParams.set('eventTypeId', eventTypeId);
  url.searchParams.set('limit', '25');
  if (cursor) url.searchParams.set('cursor', cursor);

  try {
    const response = await bookingRequest(url, apiKey, providerApiVersions.calBookings);
    if (response.status === 401 || response.status === 403) {
      return { notice: deniedNotice };
    }
    if (!response.ok) throw new Error('Could not load Cal.com bookings.');
    const page: CalBookingPage | null = await response.json();
    if (page?.status !== 'success' || !Array.isArray(page.data)) throw new Error('Invalid Cal.com response.');

    const bookings = page.data
      .filter((booking) => booking && String(booking.eventTypeId) === eventTypeId)
      .map((booking) => ({
        uid: booking.uid,
        title: booking.title,
        start: booking.start,
        end: booking.end,
        attendee: booking.attendees?.[0],
      }));
    const next = page.pagination?.nextCursor;
    const nextCursor = page.pagination?.hasMore && typeof next === 'string' && next !== cursor ? next : undefined;
    return { bookings, nextCursor };
  } catch {
    return { notice: unavailableNotice };
  }
}

export async function getCalBooking(uid: string) {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(uid)) return { notice: 'This booking could not be found.' };
  const settings = bookingSettings();
  if ('notice' in settings) return { notice: settings.notice };
  try {
    const response = await bookingRequest(`${bookingsApi}/${uid}`, settings.apiKey, detailVersion);
    if (response.status === 401 || response.status === 403) return { notice: deniedNotice };
    if (response.status === 404) return { notice: 'This booking could not be found.' };
    if (!response.ok) return { notice: unavailableNotice };
    const result: { status?: string; data?: CalBooking } | null = await response.json();
    const booking = result?.data;
    if (result?.status !== 'success' || booking?.uid !== uid || String(booking.eventTypeId) !== settings.eventTypeId) {
      return { notice: 'This booking could not be found.' };
    }
    return { booking };
  } catch {
    return { notice: unavailableNotice };
  }
}

export function canChangeCalBooking(booking: CalBooking, action: BookingAction) {
  const pending = booking.status === 'pending' || booking.status === 'awaiting_host';
  const accepted = booking.status === 'accepted';
  if (action === 'approve' || action === 'decline') return pending;
  if (action === 'cancel') return pending || accepted;
  return accepted;
}

export function bookingDate(date: Date) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: bookingTimeZone, dateStyle: 'short' }).format(date);
}

export function validBookingDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
}

export async function getCalRescheduleSlots(booking: CalBooking, date: string) {
  if (!validBookingDate(date)) return { notice: 'Choose a valid date to see available times.' };
  const settings = bookingSettings();
  if ('notice' in settings) return { notice: settings.notice };
  // Philippine time is UTC+08:00. Use both ends of the selected local day for Cal.com's UTC query.
  const start = new Date(`${date}T00:00:00+08:00`);
  const end = new Date(`${date}T23:59:59.999+08:00`);
  const url = new URL('https://api.cal.com/v2/slots');
  url.search = new URLSearchParams({
    eventTypeId: settings.eventTypeId, bookingUidToReschedule: booking.uid,
    start: start.toISOString(), end: end.toISOString(), timeZone: bookingTimeZone,
  }).toString();

  try {
    const response = await bookingRequest(url, settings.apiKey, providerApiVersions.calSlots);
    if (response.status === 401 || response.status === 403) return { notice: deniedNotice };
    const data: { status?: string; data?: Record<string, { start: string }[]> } | null = response.ok ? await response.json() : null;
    if (data?.status !== 'success' || !data.data) throw new Error('Invalid Cal.com slots.');
    const now = Date.now();
    const original = Date.parse(booking.start);
    const slots = Object.values(data.data).flat().map((slot) => Date.parse(slot.start))
      .filter((time) => time > now && time !== original && time >= start.getTime() && time <= end.getTime());
    return { slots: [...new Set(slots)].sort((a, b) => a - b).map((time) => new Date(time).toISOString()) };
  } catch {
    return { notice: 'Available times could not be loaded. Try again or reschedule in Cal.com.' };
  }
}

const actionPaths: Record<BookingAction, string> = {
  approve: 'confirm', decline: 'decline', reschedule: 'reschedule', invite: 'guests', cancel: 'cancel',
};

function attendeeEmails(booking: CalBooking) {
  return [...(booking.guests ?? []), ...(booking.attendees ?? []).map((person) => person.email)]
    .flatMap((email) => email ? [email.toLowerCase()] : []);
}

function attendeeAddress(email: string) {
  const [localPart, domain] = email.toLowerCase().split('@');
  // Cal.com strips plus tags when checking whether an attendee is already on the booking.
  return `${localPart.split('+')[0]}@${domain}`;
}

function inviteConflict(booking: CalBooking, email: string) {
  const attendees = attendeeEmails(booking);
  const hostEmails = booking.hosts?.map((host) => host.email?.toLowerCase()) ?? [];
  if (attendees.includes(email.toLowerCase()) || hostEmails.includes(email.toLowerCase())) {
    return 'That email is already on this booking.';
  }
  if (attendees.some((address) => attendeeAddress(address) === attendeeAddress(email))) {
    return 'Cal.com treats this address and an existing attendee’s +alias as the same inbox. Enter a different guest email.';
  }
}

async function appliedBookingChange(booking: CalBooking, change: BookingChange) {
  switch (change.action) {
    case 'approve': return booking.status === 'accepted' ? 'upcoming' : undefined;
    case 'decline': return booking.status === 'rejected' || booking.status === 'declined' ? 'unconfirmed' : undefined;
    case 'cancel': return booking.status === 'cancelled' ? 'cancelled' : undefined;
    case 'invite': return undefined;
    case 'reschedule': {
      if (!booking.rescheduledToUid) return undefined;
      const { booking: replacement } = await getCalBooking(booking.rescheduledToUid);
      if (!replacement || Date.parse(replacement.start) !== Date.parse(change.start)) return undefined;
      return replacement.status === 'accepted' ? 'upcoming' : 'unconfirmed';
    }
  }
}

export async function changeCalBooking(uid: string, change: BookingChange): Promise<{ view: BookingView } | { notice: string }> {
  const settings = bookingSettings();
  if ('notice' in settings) return settings;
  const target = await getCalBooking(uid);
  if (!target.booking) return { notice: target.notice ?? unavailableNotice };
  const { booking } = target;
  if (change.action === 'invite') {
    const conflict = inviteConflict(booking, change.email);
    if (conflict) return { notice: conflict };
  }
  const applied = await appliedBookingChange(booking, change);
  if (applied) return { view: applied };
  if (!canChangeCalBooking(booking, change.action)) return { notice: 'This action is no longer available for this booking. Refresh the list to see its current status.' };

  let body: object = {};
  switch (change.action) {
    case 'approve': break;
    case 'decline': body = { reason: change.reason || undefined }; break;
    case 'cancel': {
      // Cal.com has rejected requests without a reason on rescheduled bookings.
      body = { cancellationReason: change.reason.trim() || defaultCancellationReason, cancelSubsequentBookings: false };
      break;
    }
    case 'invite': body = { guests: [{ email: change.email }] }; break;
    case 'reschedule': {
      const start = new Date(change.start);
      // Passing the verified event host as the rescheduler preserves manual approval for customer requests.
      const hostEmail = booking.hosts?.[0]?.email;
      if (!hostEmail) return { notice: 'Cal.com did not return the booking host. Open Cal.com to reschedule.' };
      if (!Number.isFinite(start.getTime()) || start.toISOString() !== change.start ||
        start.getTime() <= Date.now() || start.getTime() === Date.parse(booking.start)) {
        return { notice: 'Choose a different future time for the booking.' };
      }
      body = { start: start.toISOString(), rescheduledBy: hostEmail, reschedulingReason: change.reason || undefined };
      break;
    }
  }

  try {
    const response = await bookingRequest(`${bookingsApi}/${uid}/${actionPaths[change.action]}`, settings.apiKey,
      change.action === 'invite' ? providerApiVersions.calInvite : detailVersion, body);
    if (response.status === 401 || response.status === 403) return { notice: deniedNotice };
    const result: { status?: string; data?: CalBooking } | null = response.ok ? await response.json() : null;
    if (result?.status === 'success') {
      if (change.action === 'cancel') return { view: 'cancelled' };
      if (change.action === 'decline' || (change.action === 'reschedule' && result.data?.status !== 'accepted')) {
        return { view: 'unconfirmed' };
      }
      if (change.action !== 'invite' || (result.data && attendeeEmails(result.data).includes(change.email.toLowerCase()))) {
        return { view: 'upcoming' };
      }
    }
  } catch {
    // A network error can occur after Cal.com has already saved the change.
  }
  const current = await getCalBooking(uid);
  if (change.action === 'invite') {
    if (current.booking && attendeeEmails(current.booking).includes(change.email.toLowerCase())) {
      return { notice: 'Cal.com added the guest. Email delivery is unconfirmed.' };
    }
    return { notice: 'Cal.com could not confirm the invitation. Check the guest list before trying again.' };
  }
  const recovered = current.booking && await appliedBookingChange(current.booking, change);
  if (recovered) return { view: recovered };
  if (change.action === 'reschedule') return { notice: 'Cal.com could not move the booking to that time. Check availability again before retrying.' };
  return { notice: 'Cal.com could not confirm the change. Check the booking status before trying again.' };
}
