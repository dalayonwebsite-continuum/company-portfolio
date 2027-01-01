import assert from 'node:assert/strict';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import test from 'node:test';
import handler from '../netlify/functions/cal-booking-notification.mjs';

const secret = 'fictional-booking-secret-1234567890';
const production = { deploy: { context: 'production', published: true } };
const baseEvent = {
  triggerEvent: 'BOOKING_REQUESTED', createdAt: new Date().toISOString(),
  payload: { eventTypeId: 123, bookingId: 321, uid: 'fixture-booking-uid', status: 'PENDING',
    title: 'Fixture private meeting', attendees: [{ name: 'Fixture private guest', email: 'fixture-person@example.invalid' }],
    additionalNotes: 'Fixture private notes', location: 'https://meeting.example.invalid/private' },
};

function bookingEvent(triggerEvent, status, uid = baseEvent.payload.uid) {
  return { ...baseEvent, createdAt: new Date().toISOString(), triggerEvent, payload: { ...baseEvent.payload, status, uid } };
}

function signed(event = baseEvent, options = {}) {
  const body = typeof event === 'string' ? event : JSON.stringify(event);
  const signature = createHmac('sha256', options.secret ?? secret).update(body).digest('hex');
  return new Request('https://fixture.example.invalid/.netlify/functions/cal-booking-notification', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Cal-Signature-256': signature, ...options.headers },
    body: options.body ?? body,
  });
}

async function withProviders(run) {
  const original = globalThis.fetch;
  const environment = { ...process.env };
  const fixture = { blobs: new Map(), automation: new Map(), sends: [], requests: 0, status: 200, networkFailure: false };
  Object.assign(process.env, {
    DALAYON_BRANDED_BOOKING_NOTIFICATIONS_ENABLED: '1', CONTEXT: 'production', NETLIFY_DEV: 'false', PUBLIC_DALAYON_UPDATE_PREVIEW: '0',
    CALCOM_EVENT_TYPE_ID: '123', CALCOM_BOOKING_WEBHOOK_SECRET: secret,
    GMAIL_CONTACT_CLIENT_ID: 'fixture.apps.googleusercontent.com', GMAIL_CONTACT_CLIENT_SECRET: 'fixture-secret',
    GMAIL_CONTACT_REFRESH_TOKEN: 'fixture-send', NETLIFY_BLOBS_CONTEXT: Buffer.from(JSON.stringify({ siteID: 'fixture', token: 'fixture',
      edgeURL: 'https://fixture-blobs.invalid', uncachedEdgeURL: 'https://fixture-blobs.invalid' })).toString('base64'),
  });
  try {
    globalThis.fetch = async (input, init = {}) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const headers = new Headers(init.headers);
      fixture.requests++;
      if (url.hostname === 'fixture-blobs.invalid') {
        const path = decodeURIComponent(url.pathname);
        const automation = path.includes('dalayon-automation-runtime/');
        assert.match(path, /dalayon-(?:branded-booking-notifications|automation-runtime)\//);
        const blobs = automation ? fixture.automation : fixture.blobs;
        const previous = blobs.get(path);
        if ((init.method ?? 'GET').toUpperCase() === 'GET') {
          return previous ? new Response(previous.body, { headers: { ETag: previous.etag } }) : new Response(null, { status: 404 });
        }
        assert.equal(init.method.toUpperCase(), 'PUT');
        if ((headers.get('if-none-match') === '*' && previous) || (headers.has('if-match') && headers.get('if-match') !== previous?.etag)) {
          return new Response(null, { status: 412 });
        }
        const etag = `"${randomUUID()}"`;
        blobs.set(path, { body: init.body, etag });
        return new Response(null, { status: 200, headers: { ETag: etag } });
      }
      if (url.hostname === 'oauth2.googleapis.com') return Response.json({ access_token: 'fixture-sender', scope: 'https://www.googleapis.com/auth/gmail.send' });
      if (url.hostname === 'gmail.googleapis.com') {
        assert.equal(url.pathname, '/gmail/v1/users/dalayonwebsite%40gmail.com/messages/send');
        assert.equal(headers.get('authorization'), 'Bearer fixture-sender');
        assert.equal(init.method, 'POST');
        fixture.sends.push(JSON.parse(init.body).raw);
        if (fixture.networkFailure) throw new Error('Fixture response lost.');
        return new Response(null, { status: fixture.status });
      }
      throw new Error(`Unexpected provider request: ${url.hostname}`);
    };
    return await run(fixture);
  } finally {
    globalThis.fetch = original;
    for (const key of Object.keys(process.env)) if (!(key in environment)) delete process.env[key];
    Object.assign(process.env, environment);
  }
}

test('booking webhook remains disabled on unpublished builds and when not explicitly enabled', async () => {
  await withProviders(async fixture => {
    for (const context of [undefined, { deploy: { context: 'production', published: false } },
      { deploy: { context: 'deploy-preview', published: true } }, { deploy: { context: 'branch-deploy', published: true } }]) {
      assert.equal((await handler(signed(), context)).status, 404);
    }
    process.env.NETLIFY_DEV = 'true';
    assert.equal((await handler(signed(), production)).status, 404);
    process.env.NETLIFY_DEV = 'false';
    process.env.PUBLIC_DALAYON_UPDATE_PREVIEW = '1';
    assert.equal((await handler(signed(), production)).status, 404);
    process.env.PUBLIC_DALAYON_UPDATE_PREVIEW = '0';
    delete process.env.DALAYON_BRANDED_BOOKING_NOTIFICATIONS_ENABLED;
    assert.equal((await handler(signed(), production)).status, 404);
    assert.equal(fixture.requests, 0);
  });
});

test('signature, scope, event shape and bounded replay checks reject malformed or irrelevant events before any provider request', async () => {
  await withProviders(async fixture => {
    assert.equal((await handler(new Request('https://fixture.example.invalid'), production)).status, 405);
    assert.equal((await handler(signed(baseEvent, { secret: 'untrusted' }), production)).status, 401);
    assert.equal((await handler(signed(baseEvent, { body: JSON.stringify({ ...baseEvent, createdAt: '2020-01-01T00:00:00Z' }) }), production)).status, 401);
    assert.equal((await handler(signed(baseEvent, { headers: { 'X-Cal-Signature-256': 'not-a-signature' } }), production)).status, 401);
    assert.equal((await handler(signed(baseEvent, { headers: { 'Content-Type': 'text/plain' } }), production)).status, 415);
    assert.equal((await handler(signed(' '.repeat(256 * 1024 + 1)), production)).status, 413);
    assert.equal((await handler(signed('not-json'), production)).status, 400);
    assert.equal((await handler(signed({ ...baseEvent, triggerEvent: 'MEETING_ENDED' }), production)).status, 204);
    assert.equal((await handler(signed({ ...baseEvent, payload: { ...baseEvent.payload, eventTypeId: 999 } }), production)).status, 204);
    for (const payload of [{ ...baseEvent.payload, eventTypeId: '123' }, { ...baseEvent.payload, bookingId: null },
      { ...baseEvent.payload, uid: '../unsafe' }, { ...baseEvent.payload, status: 'ACCEPTED' }, null]) {
      assert.equal((await handler(signed({ ...baseEvent, payload }), production)).status, 400);
    }
    const eightDaysAgo = new Date(Date.now() - 8 * 86400000).toISOString();
    const future = new Date(Date.now() + 6 * 60000).toISOString();
    for (const createdAt of ['bad', eightDaysAgo, future]) {
      assert.equal((await handler(signed({ ...baseEvent, createdAt }), production)).status, 400);
    }
    delete process.env.CALCOM_BOOKING_WEBHOOK_SECRET;
    assert.equal((await handler(signed(), production)).status, 503);
    assert.equal(fixture.requests, 0);
  });
});

test('all five documented lifecycle events produce branded internal owner alerts with secure Review Bookings links', async () => {
  await withProviders(async fixture => {
    const requested = bookingEvent('BOOKING_REQUESTED', 'PENDING');
    // A legitimate delayed retry, within the seven-day window, is still eligible.
    requested.createdAt = new Date(Date.now() - 2 * 86400000).toISOString();
    const events = [requested, bookingEvent('BOOKING_CREATED', 'ACCEPTED'), bookingEvent('BOOKING_RESCHEDULED', 'ACCEPTED', 'replacement-uid'),
      bookingEvent('BOOKING_RESCHEDULED', 'PENDING', 'second-replacement-uid'), bookingEvent('BOOKING_CANCELLED', 'CANCELLED', 'replacement-uid'),
      bookingEvent('BOOKING_REJECTED', 'REJECTED', 'second-replacement-uid')];
    for (const event of events) assert.equal((await handler(signed(event), production)).status, 204);
    assert.equal(fixture.sends.length, events.length);
    assert.equal(fixture.blobs.size, events.length);
    const expectedStatuses = ['Pending', 'Confirmed', 'Rescheduled', 'Rescheduled', 'Canceled', 'Declined'];
    for (const [index, raw] of fixture.sends.entries()) {
      const event = events[index];
      const key = createHash('sha256').update(`${event.triggerEvent}\n123\n${event.payload.uid}`).digest('hex');
      const mime = Buffer.from(raw, 'base64url').toString();
      assert.match(mime, /\r\nTo: dalayonwebsite@gmail\.com\r\n/);
      assert.match(mime, new RegExp(`Subject: DALAYON Booking ${expectedStatuses[index]} \\[[A-F0-9]{12}\\]`));
      assert.match(mime, new RegExp(`Message-ID: <dalayon-booking-${key}@dalayon-website-continuum\\.netlify\\.app>`));
      const boundary = mime.match(/boundary="([^"]+)"/)[1];
      const parts = mime.split(`--${boundary}`).slice(1, -1).map(part => Buffer.from(part.split('\r\n\r\n')[1], 'base64').toString());
      assert.equal(parts.length, 2);
      for (const body of parts) {
        assert.match(body, /Review Bookings/);
        assert.match(body, /https:\/\/dalayon-website-continuum\.netlify\.app\/admin\/index\.html#\/~\/_cms\/apps\/bookings/);
        assert.match(body, /DALAYON CONTINUUM OPC/);
        assert.match(body, /PHT/);
        for (const value of [event.payload.uid, event.payload.title, event.payload.attendees[0].name, event.payload.attendees[0].email,
          event.payload.additionalNotes, event.payload.location]) assert.ok(!body.includes(value));
      }
      assert.match(parts[1], /#10372e/);
      assert.match(parts[1], /#b5e781/);
    }
    // The same event re-delivered with a changed webhook timestamp does not send again.
    await Promise.all(Array.from({ length: 5 }, () => handler(signed({ ...requested, createdAt: new Date().toISOString() }), production)));
    assert.equal(fixture.sends.length, events.length);
  });
});

test('concurrent booking deliveries and ambiguous Gmail outcomes cannot duplicate an owner alert', async () => {
  await withProviders(async fixture => {
    await Promise.all(Array.from({ length: 6 }, () => handler(signed(), production)));
    assert.equal(fixture.sends.length, 1);
    const canceled = bookingEvent('BOOKING_CANCELLED', 'CANCELLED');
    fixture.status = 403;
    assert.equal((await handler(signed(canceled), production)).status, 503);
    fixture.status = 200;
    assert.equal((await handler(signed(canceled), production)).status, 204);
    assert.equal(fixture.sends.length, 3);
    const approved = bookingEvent('BOOKING_CREATED', 'ACCEPTED');
    fixture.networkFailure = true;
    assert.equal((await handler(signed(approved), production)).status, 204);
    fixture.networkFailure = false;
    assert.equal((await handler(signed(approved), production)).status, 204);
    assert.equal(fixture.sends.length, 4);
  });
});
