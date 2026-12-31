import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import handle from '../netlify/functions/klaviyo-subscriber-notification.mjs';

const production = { deploy: { context: 'production', published: true } };
const secret = 'fixture-webhook-secret-at-least-32-characters';
const profileId = '01DEMO1234567890NEWSLETTER';
const listId = 'FixtureList';
const subscriber = 'fictional-subscriber@example.test';
const initialJoined = '2026-01-04T03:00:00.000Z';

function request(options = {}) {
  return new Request('https://dalayon-website-continuum.netlify.app/.netlify/functions/klaviyo-subscriber-notification', {
    method: options.method ?? 'POST',
    headers: {
      'Content-Type': options.contentType ?? 'application/json',
      'X-Klaviyo-Flow-ID': options.flowId ?? 'TFzCPt',
      'X-Dalayon-Webhook-Secret': options.secret ?? secret,
    },
    body: options.method === 'GET' ? undefined : options.raw ?? JSON.stringify(options.payload ?? { profileId, listId }),
  });
}

function mimeParts(raw) {
  const mime = Buffer.from(raw, 'base64url').toString();
  const boundary = mime.match(/boundary="([^"]+)"/)[1];
  const parts = mime.split(`--${boundary}`).slice(1, -1).map(part => {
    const [header, body] = part.split('\r\n\r\n');
    return { header, body: Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString() };
  });
  return { mime, parts };
}

async function withProviders(run) {
  const environment = { ...process.env };
  const originalFetch = globalThis.fetch;
  const marketing = { consent: 'SUBSCRIBED', can_receive_email_marketing: true, suppression: [], list_suppressions: [] };
  const fixture = { calls: [], blobs: new Map(), automation: new Map(), sends: [], marketing, joinedAt: initialJoined,
    includeMember: true, resultProfileId: profileId, status: 200, providerStatus: 200, sendLost: false, email: subscriber };
  Object.assign(process.env, {
    DALAYON_BRANDED_NEWSLETTER_NOTIFICATIONS_ENABLED: '1', DALAYON_KLAVIYO_WEBHOOK_SECRET: secret,
    CONTEXT: 'production', NETLIFY_DEV: 'false', PUBLIC_DALAYON_UPDATE_PREVIEW: '0',
    KLAVIYO_LIST_ID: listId, KLAVIYO_PRIVATE_API_KEY: 'fixture-read-key', GMAIL_CONTACT_CLIENT_ID: 'fixture.apps.googleusercontent.com',
    GMAIL_CONTACT_CLIENT_SECRET: 'fixture-secret', GMAIL_CONTACT_REFRESH_TOKEN: 'fixture-send',
    NETLIFY_BLOBS_CONTEXT: Buffer.from(JSON.stringify({ siteID: 'fixture', token: 'fixture',
      edgeURL: 'https://fixture-blobs.invalid', uncachedEdgeURL: 'https://fixture-blobs.invalid' })).toString('base64'),
  });
  try {
    globalThis.fetch = async (input, init = {}) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const headers = new Headers(init.headers);
      fixture.calls.push(url.hostname);
      if (url.hostname === 'a.klaviyo.com') {
        assert.equal(init.redirect, 'error');
        assert.equal(headers.get('authorization'), 'Klaviyo-API-Key fixture-read-key');
        assert.equal(headers.get('revision'), '2026-10-15');
        if (fixture.providerStatus !== 200) return new Response(null, { status: fixture.providerStatus });
        if (url.pathname === `/api/profiles/${profileId}`) {
          assert.equal(url.searchParams.get('fields[profile]'), 'email');
          return Response.json({ data: { type: 'profile', id: profileId, attributes: { email: fixture.email } } });
        }
        assert.equal(url.pathname, `/api/lists/${listId}/profiles`);
        assert.equal(url.searchParams.get('filter'), `equals(email,${JSON.stringify(subscriber)})`);
        assert.equal(url.searchParams.get('fields[profile]'), 'joined_group_at,subscriptions');
        assert.equal(url.searchParams.get('additional-fields[profile]'), 'subscriptions');
        return Response.json({ data: fixture.includeMember ? [{ type: 'profile', id: fixture.resultProfileId,
          attributes: { joined_group_at: fixture.joinedAt, subscriptions: { email: { marketing: fixture.marketing } } } }] : [],
        links: { next: null } });
      }
      if (url.hostname === 'fixture-blobs.invalid') {
        const path = decodeURIComponent(url.pathname);
        const automation = path.includes('dalayon-automation-runtime/');
        assert.match(path, /dalayon-(?:branded-newsletter-notifications\/[a-f0-9]{64}$|automation-runtime\/)/);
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
      if (url.hostname === 'oauth2.googleapis.com') {
        assert.equal(url.pathname, '/token');
        return Response.json({ access_token: 'fixture-sender', scope: 'https://www.googleapis.com/auth/gmail.send' });
      }
      if (url.hostname === 'gmail.googleapis.com') {
        assert.equal(url.pathname, '/gmail/v1/users/dalayonwebsite%40gmail.com/messages/send');
        assert.equal(headers.get('authorization'), 'Bearer fixture-sender');
        assert.equal(init.method, 'POST');
        const payload = JSON.parse(init.body);
        assert.deepEqual(Object.keys(payload), ['raw']);
        fixture.sends.push(payload.raw);
        if (fixture.sendLost) throw new Error('Fixture Gmail response lost.');
        return new Response(null, { status: fixture.status });
      }
      throw new Error(`Unexpected provider hostname: ${url.hostname}`);
    };
    return await run(fixture);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in environment)) delete process.env[key];
    Object.assign(process.env, environment);
  }
}

test('newsletter notification is disabled on unsigned, unpublished, local and update-preview contexts', async () => {
  await withProviders(async fixture => {
    for (const context of [undefined, { deploy: { context: 'production', published: false } },
      { deploy: { context: 'branch-deploy', published: true } }, { deploy: { context: 'deploy-preview', published: true } }]) {
      assert.equal((await handle(request(), context)).status, 404);
    }
    process.env.NETLIFY_DEV = 'true';
    assert.equal((await handle(request(), production)).status, 404);
    process.env.NETLIFY_DEV = 'false';
    process.env.PUBLIC_DALAYON_UPDATE_PREVIEW = '1';
    assert.equal((await handle(request(), production)).status, 404);
    process.env.PUBLIC_DALAYON_UPDATE_PREVIEW = '0';
    delete process.env.DALAYON_BRANDED_NEWSLETTER_NOTIFICATIONS_ENABLED;
    assert.equal((await handle(request(), production)).status, 404);
    assert.equal(fixture.calls.length, 0);
  });
});

test('only authenticated correct Klaviyo flow and configured list can request a notification', async () => {
  await withProviders(async fixture => {
    for (const options of [{ secret: '' }, { secret: 'wrong' }, { flowId: 'WrongFlow' }]) {
      assert.equal((await handle(request(options), production)).status, 403);
    }
    assert.equal((await handle(request({ method: 'GET' }), production)).status, 405);
    assert.equal((await handle(request({ contentType: 'text/plain' }), production)).status, 415);
    assert.equal((await handle(request({ raw: '{' }), production)).status, 400);
    assert.equal((await handle(request({ raw: 'x'.repeat(1025) }), production)).status, 413);
    for (const payload of [{ profileId, listId: 'AnotherList' }, { profileId: '../a', listId },
      { profileId, listId, email: subscriber }, { listId }, []]) {
      assert.equal((await handle(request({ payload }), production)).status, 400);
    }
    process.env.DALAYON_KLAVIYO_WEBHOOK_SECRET = 'short';
    assert.equal((await handle(request({ secret: 'short' }), production)).status, 403);
    assert.equal(fixture.calls.length, 0);
  });
});

test('verify exact current list membership, deliverable consent and valid membership date before delivering', async () => {
  await withProviders(async fixture => {
    fixture.includeMember = false;
    assert.equal((await handle(request(), production)).status, 204);
    fixture.includeMember = true;
    fixture.resultProfileId = 'AnotherProfile';
    assert.equal((await handle(request(), production)).status, 204);
    fixture.resultProfileId = profileId;
    fixture.marketing.consent = 'NEVER_SUBSCRIBED';
    assert.equal((await handle(request(), production)).status, 204);
    fixture.marketing.consent = 'UNSUBSCRIBED';
    assert.equal((await handle(request(), production)).status, 204);
    fixture.marketing.consent = 'SUBSCRIBED';
    fixture.marketing.can_receive_email_marketing = false;
    assert.equal((await handle(request(), production)).status, 204);
    fixture.marketing.can_receive_email_marketing = true;
    fixture.marketing.suppression.push({ reason: 'USER_SUPPRESSED' });
    assert.equal((await handle(request(), production)).status, 204);
    fixture.marketing.suppression = [];
    fixture.marketing.list_suppressions.push({ list_id: listId });
    assert.equal((await handle(request(), production)).status, 204);
    fixture.marketing.list_suppressions = [];
    fixture.joinedAt = null;
    assert.equal((await handle(request(), production)).status, 503);
    fixture.joinedAt = initialJoined;
    delete fixture.marketing.list_suppressions;
    assert.equal((await handle(request(), production)).status, 503);
    fixture.providerStatus = 429;
    assert.equal((await handle(request(), production)).status, 503);
    assert.equal(fixture.sends.length, 0);
    assert.equal(fixture.blobs.size, 0);
  });
});

test('render the branded fixed-owner notification with exact authenticated Review Subscribers link and no subscriber details', async () => {
  await withProviders(async fixture => {
    assert.equal((await handle(request(), production)).status, 204);
    assert.equal(fixture.sends.length, 1);
    const { mime, parts } = mimeParts(fixture.sends[0]);
    assert.match(mime, /To: dalayonwebsite@gmail\.com/);
    assert.match(mime, /From: DALAYON <dalayonwebsite@gmail\.com>/);
    assert.match(mime, /multipart\/alternative/);
    assert.equal(parts.length, 2);
    const reviewUrl = 'https://dalayon-website-continuum.netlify.app/admin/index.html#/~/_cms/apps/klaviyo';
    assert.ok(parts[0].body.includes(reviewUrl));
    assert.ok(parts[1].body.includes(`href="${reviewUrl}"`));
    assert.match(parts[1].body, /Review Subscribers/);
    assert.match(parts[1].body, /#10372e/);
    assert.match(parts[1].body, /#b5e781/);
    for (const part of [{ body: mime }, ...parts]) {
      assert.ok(!part.body.includes(subscriber));
      assert.ok(!part.body.includes(profileId));
      assert.ok(!part.body.includes(secret));
    }
    assert.equal(fixture.blobs.size, 1);
    assert.ok([...fixture.blobs.values()].every(entry => entry.body === 'sent'));
  });
});

test('concurrent/repeated deliveries share the same membership key; a later rejoin receives at most one new notice', async () => {
  await withProviders(async fixture => {
    const deliveries = await Promise.all([handle(request(), production), handle(request(), production), handle(request(), production)]);
    assert.ok(deliveries.every(result => result.status === 204));
    assert.equal((await handle(request(), production)).status, 204);
    assert.equal(fixture.sends.length, 1);
    fixture.marketing.consent_timestamp = '2026-01-05T00:00:00.000Z';
    assert.equal((await handle(request(), production)).status, 204);
    assert.equal(fixture.sends.length, 1);
    fixture.joinedAt = '2026-01-06T03:00:00.000Z';
    assert.equal((await handle(request(), production)).status, 204);
    assert.equal((await handle(request(), production)).status, 204);
    assert.equal(fixture.sends.length, 2);
    assert.equal(fixture.blobs.size, 2);
  });
});

test('retry a definitely rejected Gmail send; never resend after an uncertain delivery', async () => {
  await withProviders(async fixture => {
    fixture.status = 429;
    assert.equal((await handle(request(), production)).status, 503);
    fixture.status = 200;
    assert.equal((await handle(request(), production)).status, 204);
    assert.equal((await handle(request(), production)).status, 204);
    assert.equal(fixture.sends.length, 2);
    fixture.joinedAt = '2026-01-07T03:00:00.000Z';
    fixture.sendLost = true;
    assert.equal((await handle(request(), production)).status, 204);
    fixture.sendLost = false;
    assert.equal((await handle(request(), production)).status, 204);
    assert.equal(fixture.sends.length, 3);
    assert.ok([...fixture.blobs.values()].some(entry => entry.body === 'unknown'));
  });
});
