import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { notifyVerifiedContact, renderInquiryNotification } from '../netlify/lib/branded-inquiry.mjs';
import submissionCreated from '../netlify/functions/submission-created.mjs';

const production = { deploy: { context: 'production', published: true } };
const inquiry = {
  id: 'fixture-inquiry-1', form_name: 'contact', created_at: '2026-12-26T02:00:00Z',
  data: { name: 'Fixture private name', email: 'fixture-person@example.invalid', message: 'Fixture private message', phone: '555-0100' },
};

function event(payload) {
  return new Request('https://event.example.invalid/.netlify/functions/submission-created', {
    method: 'POST', body: JSON.stringify({ payload }),
  });
}

function hash(id) { return createHash('sha256').update(id).digest('hex'); }

function smtpParts(raw) {
  const mime = Buffer.from(raw, 'base64url').toString();
  const boundary = mime.match(/boundary="([^"]+)"/)[1];
  const parts = mime.split(`--${boundary}`).slice(1, -1).map(part => {
    const [header, body] = part.split('\r\n\r\n');
    return { header, body: Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString() };
  });
  return { mime, parts };
}

async function withProviders(run) {
  const original = globalThis.fetch;
  const environment = { ...process.env };
  const fixture = { blobs: new Map(), automation: new Map(), sends: [], requests: 0, status: 200, authStatus: 200, failRead: false, failCheckpoint: false,
    networkFailure: false };
  Object.assign(process.env, {
    DALAYON_BRANDED_INQUIRY_NOTIFICATIONS_ENABLED: '1', CONTEXT: 'production', NETLIFY_DEV: 'false', PUBLIC_DALAYON_UPDATE_PREVIEW: '0',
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
        assert.match(path, /dalayon-(?:branded-inquiry-notifications|automation-runtime)\//);
        const blobs = automation ? fixture.automation : fixture.blobs;
        const previous = blobs.get(path);
        if ((init.method ?? 'GET').toUpperCase() === 'GET') {
          if (fixture.failRead) return new Response(null, { status: 403 });
          return previous ? new Response(previous.body, { headers: { ETag: previous.etag } }) : new Response(null, { status: 404 });
        }
        assert.equal(init.method.toUpperCase(), 'PUT');
        if ((headers.get('if-none-match') === '*' && previous) || (headers.has('if-match') && headers.get('if-match') !== previous?.etag)) {
          return new Response(null, { status: 412 });
        }
        if (fixture.failCheckpoint && headers.has('if-match') && init.body === 'sent') return new Response(null, { status: 412 });
        const etag = `"${randomUUID()}"`;
        blobs.set(path, { body: init.body, etag });
        return new Response(null, { status: 200, headers: { ETag: etag } });
      }
      if (url.hostname === 'oauth2.googleapis.com') {
        assert.equal(url.pathname, '/token');
        return Response.json({ access_token: 'fixture-sender', scope: 'https://www.googleapis.com/auth/gmail.send' }, { status: fixture.authStatus });
      }
      if (url.hostname === 'gmail.googleapis.com') {
        assert.equal(url.pathname, '/gmail/v1/users/dalayonwebsite%40gmail.com/messages/send');
        assert.equal(headers.get('authorization'), 'Bearer fixture-sender');
        assert.equal(init.method, 'POST');
        const payload = JSON.parse(init.body);
        assert.deepEqual(Object.keys(payload), ['raw']);
        fixture.sends.push(payload.raw);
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

test('brand notification is fail-closed in unpublished builds, staging, local development and when disabled', async () => {
  await withProviders(async fixture => {
    for (const context of [undefined, { deploy: { context: 'production', published: false } },
      { deploy: { context: 'deploy-preview', published: true } }, { deploy: { context: 'branch-deploy', published: true } }]) {
      assert.equal(await notifyVerifiedContact(inquiry, context), 'ignored');
    }
    process.env.NETLIFY_DEV = 'true';
    assert.equal(await notifyVerifiedContact(inquiry, production), 'ignored');
    process.env.NETLIFY_DEV = 'false';
    process.env.PUBLIC_DALAYON_UPDATE_PREVIEW = '1';
    assert.equal(await notifyVerifiedContact(inquiry, production), 'ignored');
    process.env.PUBLIC_DALAYON_UPDATE_PREVIEW = '0';
    delete process.env.DALAYON_BRANDED_INQUIRY_NOTIFICATIONS_ENABLED;
    assert.equal((await submissionCreated(event(inquiry), production)).status, 204);
    assert.equal(fixture.requests, 0);
  });
});

test('only complete, canonical verified contact form events are eligible', async () => {
  await withProviders(async fixture => {
    for (const payload of [undefined, { ...inquiry, form_name: 'contact-' }, { ...inquiry, form_name: 'contact-other form' },
      { ...inquiry, form_name: 'newsletter' }, { ...inquiry, id: '' }, { ...inquiry, id: '../unsafe' },
      { ...inquiry, data: null }, { ...inquiry, data: { 'bot-field': 'spam' } }]) {
      assert.equal(await notifyVerifiedContact(payload, production), 'ignored');
    }
    assert.equal(fixture.requests, 0);
  });
});

test('a verified inquiry is delivered once with DALAYON branding, a direct Inquiries button and no submission PII', async () => {
  await withProviders(async fixture => {
    // Concurrent provider replays race on the durable atomic send claim.
    await Promise.all(Array.from({ length: 6 }, () => notifyVerifiedContact(inquiry, production)));
    assert.equal(await notifyVerifiedContact(inquiry, production), 'duplicate');
    assert.equal(fixture.sends.length, 1);
    assert.equal(fixture.blobs.size, 1);
    assert.match([...fixture.blobs.keys()][0], new RegExp(hash(inquiry.id)));
    const { mime, parts } = smtpParts(fixture.sends[0]);
    assert.match(mime, /From: DALAYON <dalayonwebsite@gmail\.com>/);
    assert.match(mime, /\r\nTo: dalayonwebsite@gmail\.com\r\n/);
    assert.match(mime, /Subject: New DALAYON Contact Inquiry \[[A-F0-9]{12}\]/);
    assert.match(mime, new RegExp(`Message-ID: <dalayon-inquiry-${hash(inquiry.id)}@dalayon-website-continuum\\.netlify\\.app>`));
    assert.equal(parts.length, 2);
    assert.match(parts[0].header, /text\/plain/);
    assert.match(parts[1].header, /text\/html/);
    for (const { body } of parts) {
      assert.match(body, /Review Inquiry/);
      assert.match(body, /https:\/\/dalayon-website-continuum\.netlify\.app\/admin\/index\.html#\/~\/_cms\/apps\/website-activity/);
      assert.match(body, /DALAYON CONTINUUM OPC/);
      assert.match(body, /PHT/);
      for (const value of [inquiry.id, ...Object.values(inquiry.data)]) assert.ok(!body.includes(value));
    }
    assert.match(parts[1].body, /#10372e/);
    assert.match(parts[1].body, /#b5e781/);
    const second = { ...inquiry, id: 'fixture-inquiry-2', form_name: 'contact-work-2' };
    assert.equal((await submissionCreated(event(second), production)).status, 204);
    assert.equal(fixture.sends.length, 2);
  });
});

test('a rejected send may retry, but ambiguous provider outcomes and failed checkpoints never send twice', async () => {
  await withProviders(async fixture => {
    fixture.status = 403;
    assert.equal((await submissionCreated(event(inquiry), production)).status, 503);
    fixture.status = 200;
    assert.equal(await notifyVerifiedContact(inquiry, production), 'sent');
    assert.equal(fixture.sends.length, 2);
    const ambiguous = { ...inquiry, id: 'fixture-inquiry-timeout' };
    fixture.networkFailure = true;
    assert.equal(await notifyVerifiedContact(ambiguous, production), 'unknown');
    fixture.networkFailure = false;
    assert.equal(await notifyVerifiedContact(ambiguous, production), 'unknown');
    assert.equal(fixture.sends.length, 3);
    const serverError = { ...inquiry, id: 'fixture-inquiry-server-error' };
    fixture.status = 503;
    assert.equal(await notifyVerifiedContact(serverError, production), 'unknown');
    fixture.status = 200;
    assert.equal(await notifyVerifiedContact(serverError, production), 'unknown');
    assert.equal(fixture.sends.length, 4);
    const checkpoint = { ...inquiry, id: 'fixture-inquiry-checkpoint' };
    fixture.failCheckpoint = true;
    assert.equal(await notifyVerifiedContact(checkpoint, production), 'unknown');
    fixture.failCheckpoint = false;
    assert.equal(await notifyVerifiedContact(checkpoint, production), 'unknown');
    assert.equal(fixture.sends.length, 5);
  });
});

test('authorization and Blob failures cannot send an unclaimed notification', async () => {
  await withProviders(async fixture => {
    fixture.authStatus = 401;
    assert.equal(await notifyVerifiedContact(inquiry, production), 'rejected');
    assert.equal(fixture.blobs.size, 0);
    fixture.authStatus = 200;
    fixture.failRead = true;
    assert.equal(await notifyVerifiedContact(inquiry, production), 'rejected');
    assert.equal(fixture.sends.length, 0);
    fixture.failRead = false;
    assert.equal(await notifyVerifiedContact(inquiry, production), 'sent');
    assert.throws(() => renderInquiryNotification('invalid'), /reference/);
  });
});
