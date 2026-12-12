export type BookingView = 'unconfirmed' | 'upcoming';

type CalBooking = {
  uid: string;
  title: string;
  start: string;
  end: string;
  eventTypeId: number;
  attendees?: { name?: string; email?: string }[];
};

type CalBookingPage = {
  status?: string;
  data?: CalBooking[];
  pagination?: { hasMore?: boolean; nextCursor?: string | null };
};

export async function getCalBookings(view: BookingView, cursor?: string) {
  const apiKey = process.env.CALCOM_API_KEY?.trim();
  const eventTypeId = process.env.CALCOM_EVENT_TYPE_ID?.trim();
  if (!apiKey || apiKey === 'disabled' || !eventTypeId) return { notice: 'Connect DALAYON’s Cal.com account to view bookings.' };
  if (!/^[1-9]\d*$/.test(eventTypeId)) return { notice: 'Check the Cal.com Link ID configured in Netlify.' };

  const url = new URL('https://api.cal.com/v2/bookings');
  url.searchParams.set('status', view);
  url.searchParams.set('eventTypeId', eventTypeId);
  url.searchParams.set('limit', '25');
  if (cursor) url.searchParams.set('cursor', cursor);

  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}`, 'cal-api-version': '2026-05-01' },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 401 || response.status === 403) {
      return { notice: 'Cal.com denied access. Check the server-side API key.' };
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
    return { notice: 'Bookings are temporarily unavailable. Refresh to try again or open Cal.com.' };
  }
}
