export type BookingView = 'unconfirmed' | 'upcoming' | 'cancelled';

const bookingsApi = 'https://api.cal.com/v2/bookings';
const detailVersion = '2026-02-25';
const deniedNotice = 'Cal.com denied access. Check the server-side API key.';
const unavailableNotice = 'Bookings are temporarily unavailable. Refresh to try again or open Cal.com.';
export const cancellationReasonLimit = 400;

type CalBooking = {
  uid: string;
  title: string;
  start: string;
  end: string;
  eventTypeId: number;
  status?: string;
  attendees?: { name?: string; email?: string }[];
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

function bookingRequest(url: string | URL, apiKey: string, version: string, body?: object) {
  const headers = new Headers({ Authorization: `Bearer ${apiKey}`, 'cal-api-version': version });
  if (body) headers.set('Content-Type', 'application/json');
  return fetch(url, {
    headers,
    method: body ? 'POST' : 'GET',
    body: body && JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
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
    const response = await bookingRequest(url, apiKey, '2026-05-01');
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

export async function getCalCancellationTarget(uid: string) {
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

export function canCancelCalBooking(booking: CalBooking) {
  return ['accepted', 'pending', 'awaiting_host'].includes(booking.status ?? '');
}

export async function cancelCalBooking(uid: string, reason: string) {
  const settings = bookingSettings();
  if ('notice' in settings) return { notice: settings.notice };
  const target = await getCalCancellationTarget(uid);
  if (!target.booking) return { notice: target.notice };
  if (target.booking.status === 'cancelled') return { cancelled: true };
  if (!canCancelCalBooking(target.booking)) return { notice: 'This booking is no longer eligible for cancellation.' };

  const failedNotice = 'Cal.com could not confirm the cancellation. Check the booking status before trying again.';
  try {
    const response = await bookingRequest(`${bookingsApi}/${uid}/cancel`, settings.apiKey, detailVersion, {
      cancellationReason: reason || undefined,
      cancelSubsequentBookings: false,
    });
    if (response.status === 401 || response.status === 403) return { notice: deniedNotice };
    if (response.ok && (await response.json())?.status === 'success') return { cancelled: true };
  } catch {
    // Cal.com may have completed the cancellation even when the response was lost.
  }
  const current = await getCalCancellationTarget(uid);
  return current.booking?.status === 'cancelled' ? { cancelled: true } : { notice: failedNotice };
}
