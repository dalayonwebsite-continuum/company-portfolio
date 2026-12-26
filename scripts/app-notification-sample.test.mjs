import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { renderInquiryNotification } from '../netlify/lib/branded-inquiry.mjs';
import { renderBookingNotification } from '../netlify/lib/branded-booking.mjs';
import { renderNewsletterNotification } from '../netlify/lib/branded-newsletter.mjs';

const previewOrigin = 'https://000000000000000000000001--dalayon-website-continuum.netlify.app';
const liveOrigin = 'https://dalayon-website-continuum.netlify.app';
const endpoint = '/_cms/privacy-retention/automation/app-samples';
const kinds = ['inquiry', 'booking', 'newsletter'];
const actions = {
  inquiry: ['Review Inquiry', '/_cms/apps/website-activity'],
  booking: ['Review Bookings', '/_cms/apps/bookings'],
  newsletter: ['Review Subscribers', '/_cms/apps/klaviyo'],
};

async function bundle({ dev = false, staging = false, buildOrigin = previewOrigin } = {}) {
  const result = await build({
    entryPoints: ['src/editor/app-notification-sample-api.ts'], bundle: true, write: false, platform: 'node', format: 'esm',
    define: {
      'import.meta.env.DEV': String(dev), 'import.meta.env.PUBLIC_DALAYON_UPDATE_PREVIEW': staging ? '"1"' : 'undefined',
      __DALAYON_APP_NOTIFICATION_SAMPLE_ORIGIN__: JSON.stringify(buildOrigin),
    },
    plugins: [{
      name: 'app-sample-owner-authorization-and-journal',
      setup(build) {
        build.onResolve({ filter: /^(@netlify\/blobs|\.\/cloud-preview-auth)$/ }, ({ path }) => ({ path, namespace: 'app-sample-fixture' }));
        build.onLoad({ filter: /.*/, namespace: 'app-sample-fixture' }, ({ path }) => ({ contents: path === '@netlify/blobs' ? `
          export function getStore({name, consistency}) {
            if (name !== 'dalayon-app-notification-samples' || consistency !== 'strong') throw new Error('Unexpected sample store.');
            const fixture = globalThis.__appNotificationSampleFixture;
            return {
              async getWithMetadata(key) { return fixture.journal.get(key) },
              async setJSON(key, data, options) {
                fixture.writes++;
                const current = fixture.journal.get(key);
                if (options.onlyIfNew ? Boolean(current) : options.onlyIfMatch !== current?.etag) return { modified: false };
                if (fixture.failCheckpoint && data.state === 'sent') return { modified: false };
                const etag = String(fixture.writes);
                fixture.journal.set(key, { data: structuredClone(data), etag });
                return { modified: true, etag };
              },
            };
          }
        ` : `
          export const previewCookie = '__Host-dalayon-editor';
          export async function getPreviewUser(token) {
            return token === 'Bearer owner' ? { id: 'owner-id', verified: true }
              : token === 'Bearer admin' ? { id: 'different-id', role: 'admin', verified: true }
              : token === 'Bearer disabled' ? { id: 'owner-id', verified: true, enabled: false }
              : token === 'Bearer unverified' ? { id: 'owner-id', verified: false } : undefined;
          }
        ` }));
      },
    }],
  });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
}

function context({ auth = 'owner', qa = true, crossSite = false, method = 'GET', sameOrigin = true, siteOrigin = previewOrigin, body = '{"kind":"inquiry"}', contentType = 'application/json' } = {}) {
  const url = new URL(siteOrigin + endpoint + (qa ? '?qa=1' : ''));
  const request = new Request(url, { method, headers: {
    ...(crossSite && { 'Sec-Fetch-Site': 'cross-site' }),
    ...(method === 'POST' && { 'Content-Type': contentType, Origin: sameOrigin ? url.origin : 'https://other.example.invalid' }),
  }, ...(method === 'POST' && { body }) });
  return { request, url, cookies: { get: () => auth ? { value: auth } : undefined } };
}

async function withFixture(run) {
  const env = {
    DALAYON_RETENTION_AUTOMATION_ENABLED: '1', CONTEXT: 'production', PUBLIC_DALAYON_UPDATE_PREVIEW: '0', NETLIFY_DEV: 'false',
    GMAIL_CONTACT_CLIENT_ID: 'fixture.apps.googleusercontent.com', GMAIL_CONTACT_CLIENT_SECRET: 'fixture-secret', GMAIL_CONTACT_REFRESH_TOKEN: 'fixture-refresh',
    TINA_FOLDER_OWNER_ID: 'owner-id',
  };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  const fixture = { journal: new Map(), requests: [], sends: [], writes: 0, networkFailure: false, rejectSend: false, failCheckpoint: false };
  globalThis.__appNotificationSampleFixture = fixture;
  Object.assign(process.env, env);
  globalThis.fetch = async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    fixture.requests.push(url.href);
    if (url.href === 'https://oauth2.googleapis.com/token') {
      assert.equal(options.method, 'POST');
      return Response.json({ access_token: 'fixture-sender', scope: 'https://www.googleapis.com/auth/gmail.send' });
    }
    assert.equal(url.href, 'https://gmail.googleapis.com/gmail/v1/users/dalayonwebsite%40gmail.com/messages/send');
    assert.equal(options.method, 'POST');
    assert.equal(new Headers(options.headers).get('authorization'), 'Bearer fixture-sender');
    const { raw } = JSON.parse(options.body);
    assert.ok([...fixture.journal.values()].some(entry => entry.data.state === 'sending'), 'No send before the isolated claim.');
    fixture.sends.push(raw);
    if (fixture.networkFailure) throw new Error('Fixture delivery response lost.');
    return new Response(null, { status: fixture.rejectSend ? 400 : 200 });
  };
  try { return await run(fixture); }
  finally {
    globalThis.fetch = originalFetch;
    delete globalThis.__appNotificationSampleFixture;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
}

function mimeParts(raw) {
  const mime = Buffer.from(raw, 'base64url').toString();
  const boundary = mime.match(/boundary="([^"\r\n]+)"/)[1];
  const parts = mime.split(`--${boundary}`).slice(1, -1).map(part => {
    const [header, content] = part.split('\r\n\r\n');
    return { header, content: Buffer.from(content.replace(/\r\n/g, ''), 'base64').toString() };
  });
  return { mime, parts };
}

test('owner notifications and sample emails share templates but sample actions require a precise DALAYON preview', () => {
  const key = 'a'.repeat(64), now = '2026-12-26T02:00:00Z';
  const formats = [
    (origin) => renderInquiryNotification(key, now, origin),
    (origin) => renderBookingNotification(key, 'BOOKING_CREATED', now, origin),
    (origin) => renderNewsletterNotification(key, now, origin),
  ];
  for (const [index, format] of formats.entries()) {
    const [label, path] = actions[kinds[index]];
    const actual = format();
    assert.match(actual.html, /DALAYON CONTINUUM OPC/);
    assert.ok(actual.html.includes(`href="${liveOrigin}/admin/index.html#/~${path}"`));
    assert.doesNotMatch(actual.text, /\[TEST\]|fictional/);
    const sample = format(previewOrigin);
    assert.match(sample.text, /\[TEST\].*fictional/);
    assert.match(sample.html, /SAMPLE/);
    assert.ok(sample.html.includes(`href="${previewOrigin}/admin/index.html#/~${path}"`));
    assert.ok(sample.text.includes(`${previewOrigin}/admin/index.html#/~${path}`));
    assert.ok(sample.html.includes(label));
    assert.doesNotMatch(sample.html, /<script\b|<img\b|https:\/\/dalayon-website-continuum\.netlify\.app\/admin/);
    for (const invalid of [liveOrigin, 'http:' + previewOrigin.slice(6), previewOrigin + '.invalid', 'https://cms-updates--dalayon-website-continuum.netlify.app']) {
      assert.throws(() => format(invalid), /private sample preview/);
    }
  }
});

test('owner-only preview access, explicit QA and exact kind are required before accessing the journal or providers', async () => withFixture(async fixture => {
  const api = await bundle();
  const get = (options) => api.GET(context(options));
  const post = (options) => api.POST(context({ method: 'POST', ...options }));
  assert.equal((await get({ auth: '' })).status, 401);
  assert.equal((await get({ auth: 'admin' })).status, 403);
  assert.equal((await get({ auth: 'disabled' })).status, 401);
  assert.equal((await get({ auth: 'unverified' })).status, 401);
  assert.equal((await get({ qa: false })).status, 403);
  assert.equal((await get({ crossSite: true })).status, 403);
  assert.equal((await post({ sameOrigin: false })).status, 403);
  assert.equal((await post({ contentType: 'text/plain' })).status, 400);
  for (const body of ['{}', '{"kind":"all"}', '{"kind":"inquiry","recipient":"someone@example.invalid"}', '{"kind":"booking","url":"https://other.invalid"}', '{"kind":"__proto__"}', 'invalid']) {
    assert.equal((await post({ body })).status, 400);
  }
  for (const siteOrigin of [liveOrigin, 'https://cms-updates--dalayon-website-continuum.netlify.app', previewOrigin.replace('000001--', '000002--')]) {
    assert.equal((await get({ siteOrigin })).status, 403);
    assert.equal((await post({ siteOrigin })).status, 403);
  }
  for (const isolated of [await bundle({ dev: true }), await bundle({ staging: true }), await bundle({ buildOrigin: '' })]) {
    assert.equal((await isolated.GET(context())).status, 403);
    assert.equal((await isolated.POST(context({ method: 'POST' }))).status, 403);
  }
  process.env.DALAYON_RETENTION_AUTOMATION_ENABLED = '0';
  assert.equal((await post()).status, 403);
  process.env.DALAYON_RETENTION_AUTOMATION_ENABLED = '1';
  process.env.CONTEXT = 'branch-deploy';
  assert.equal((await post()).status, 403);
  process.env.CONTEXT = 'production';
  assert.equal(fixture.journal.size, 0);
  assert.equal(fixture.requests.length, 0);
  const response = await get();
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.deepEqual((await response.json()).samples, Object.fromEntries(kinds.map(kind => [kind, { available: true, state: 'available' }])));
}));

test('one isolated strong claim per notification kind delivers actual branded HTML and plain text only to the owner', async () => withFixture(async fixture => {
  const api = await bundle();
  const post = kind => api.POST(context({ method: 'POST', body: JSON.stringify({ kind }) }));
  const requested = await Promise.all([post('inquiry'), post('inquiry'), post('booking'), post('newsletter')]);
  assert.deepEqual(requested.map(item => item.status).sort(), [200, 200, 200, 409]);
  assert.equal(fixture.sends.length, 3);
  assert.equal(fixture.requests.length, 6);
  assert.equal(fixture.journal.size, 3);
  assert.deepEqual([...fixture.journal.keys()].sort(), kinds.map(kind => 'one-sample-v1-' + kind).sort());
  assert.ok([...fixture.journal.values()].every(entry => entry.data.state === 'sent'));
  const delivered = new Set();
  for (const raw of fixture.sends) {
    const { mime, parts } = mimeParts(raw);
    assert.match(mime, /From: DALAYON <dalayonwebsite@gmail\.com>/);
    assert.match(mime, /To: dalayonwebsite@gmail\.com/);
    const kind = mime.match(/Subject: \[TEST\] DALAYON sample (inquiry|booking|newsletter) notification/)[1];
    delivered.add(kind);
    assert.equal(parts.length, 2);
    assert.match(parts[0].header, /text\/plain; charset=UTF-8/);
    assert.match(parts[1].header, /text\/html; charset=UTF-8/);
    for (const { content } of parts) {
      assert.match(content, /\[TEST\].*fictional/);
      assert.ok(content.includes(previewOrigin + '/admin/index.html#/~' + actions[kind][1]));
      assert.ok(content.includes(actions[kind][0]));
    }
  }
  assert.deepEqual([...delivered].sort(), [...kinds].sort());
  const status = (await (await api.GET(context())).json()).samples;
  assert.ok(kinds.every(kind => status[kind].state === 'sent' && status[kind].available === false));
  assert.equal((await post('inquiry')).status, 409);
  assert.equal(fixture.sends.length, 3);
}));

test('unknown or rejected delivery and lost final checkpoint do not send another test email during the window', async () => withFixture(async fixture => {
  const api = await bundle();
  const post = kind => api.POST(context({ method: 'POST', body: JSON.stringify({ kind }) }));
  fixture.networkFailure = true;
  assert.equal((await (await post('inquiry')).json()).samples.inquiry.state, 'unknown');
  fixture.networkFailure = false;
  fixture.rejectSend = true;
  assert.equal((await (await post('booking')).json()).samples.booking.state, 'failed');
  fixture.rejectSend = false;
  fixture.failCheckpoint = true;
  assert.equal((await (await post('newsletter')).json()).samples.newsletter.state, 'unknown');
  fixture.failCheckpoint = false;
  for (const kind of kinds) assert.equal((await post(kind)).status, 409);
  assert.equal(fixture.sends.length, 3);
  assert.equal(fixture.journal.get('one-sample-v1-newsletter').data.state, 'sending');
}));

test('an unconfigured owner mailbox cannot claim or send a sample', async () => withFixture(async fixture => {
  delete process.env.GMAIL_CONTACT_REFRESH_TOKEN;
  const api = await bundle();
  const result = await api.POST(context({ method: 'POST' }));
  assert.equal(result.status, 503);
  const { samples } = await result.json();
  assert.equal(samples.inquiry.available, false);
  assert.match(samples.inquiry.message, /not configured/);
  assert.equal(fixture.writes, 0);
  assert.equal(fixture.sends.length, 0);
}));
