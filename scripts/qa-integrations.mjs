import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { forwardNewsletterSignup } from '../netlify/lib/newsletter.mjs';
import newsletterStatus from '../netlify/functions/newsletter-status.mjs';
import submissionCreated from '../netlify/functions/submission-created.mjs';

// Fixed fictitious credentials, intercepted requests and a closed set of provider URLs.
// Neither the caller's account credentials nor outbound provider requests enter this fixture.
Object.assign(process.env, {
  NETLIFY_FORMS_SITE_ID: 'fixture-site', NETLIFY_FORMS_API_TOKEN: 'fixture-forms-token',
  CALCOM_API_KEY: 'fixture-cal-token', CALCOM_EVENT_TYPE_ID: '123',
  KLAVIYO_LIST_ID: 'fixture-list', KLAVIYO_PRIVATE_API_KEY: 'fixture-klaviyo-key',
  GMAIL_CONTACT_CLIENT_ID: 'fixture.apps.googleusercontent.com', GMAIL_CONTACT_CLIENT_SECRET: 'fixture-secret',
  GMAIL_CONTACT_READ_REFRESH_TOKEN: 'fixture-gmail-read',
  NETLIFY_BLOBS_CONTEXT: Buffer.from(JSON.stringify({ siteID: 'fixture', token: 'fixture', edgeURL: 'https://qa-blobs.invalid',
    uncachedEdgeURL: 'https://qa-blobs.invalid' })).toString('base64'),
});

const contact = { id: 'fixture-contact', created_at: '2026-01-01T00:00:00Z', data: { name: 'QA Customer',
  email: 'customer@example.invalid', message: 'Fixture message', 'shopify-store-url': 'https://store.example.invalid' } };
const formList = [{ id: 'fixture-form', name: 'contact', fields: [{ name: 'name', type: 'text' }, { name: 'shopify-store-url', type: 'url' }] },
  { id: 'qa-newsletter-form', name: 'newsletter', fields: [{ name: 'email', type: 'email' }] }];
const activeProfile = { attributes: { email: 'subscribed@example.invalid', first_name: 'QA', last_name: 'Subscriber',
  subscriptions: { email: { marketing: { consent: 'SUBSCRIBED', can_receive_email_marketing: true } } } } };
const suppressedProfile = { attributes: { email: 'suppressed@example.invalid', subscriptions: { email: { marketing: {
  consent: 'UNSUBSCRIBED', can_receive_email_marketing: false, suppression: [{}] } } } } };
const booking = { uid: 'fixture-booking', title: 'QA meeting', eventTypeId: 123, status: 'pending', start: '2099-01-01T04:00:00Z',
  end: '2099-01-01T05:00:00Z', attendees: [{ name: 'QA Customer', email: 'customer@example.invalid' }] };
const message = { id: 'fixture-mail', internalDate: '1767225600000', labelIds: ['INBOX'], snippet: 'Fixture reply',
  payload: { headers: [{ name: 'From', value: 'QA Customer <customer@example.invalid>' }, { name: 'X-Other', value: 'discard' }] } };
const blobs = new Map();
let newsletterPosts = 0;
let bookingPosts = 0;
let gmailReads = 0;
let denyCal = false;
let failNewsletter = false;
let suppressedLookup = false;

function mockBlob(url, request, headers) {
  const method = (request.method ?? 'GET').toUpperCase();
  const path = decodeURIComponent(url.pathname).replace(/\/$/, '');
  const existing = blobs.get(path);
  if (method === 'GET') {
    if (/(?:contact-inquiry-conversations|contact-gmail-previews)$/.test(path)) {
      const prefix = url.searchParams.get('prefix') ?? '';
      return Response.json({ blobs: [...blobs].filter(([key]) => key.startsWith(`${path}/${prefix}`))
        .map(([key, entry]) => ({ key: key.slice(path.length + 1), etag: entry.etag })), directories: [] });
    }
    return existing ? new Response(existing.body, { headers: { ETag: existing.etag } }) : new Response(null, { status: 404 });
  }
  if (method === 'PUT') {
    if ((headers.get('if-none-match') === '*' && existing) || (headers.has('if-match') && headers.get('if-match') !== existing?.etag)) {
      return new Response(null, { status: 412 });
    }
    const etag = `"${randomUUID()}"`;
    blobs.set(path, { body: request.body, etag });
    return new Response(null, { status: 200, headers: { ETag: etag } });
  }
  throw new Error('Unexpected fixture Blob operation');
}

globalThis.fetch = async (input, request = {}) => {
  const url = new URL(input instanceof Request ? input.url : input);
  const headers = new Headers(request.headers);
  if (url.hostname === 'qa-blobs.invalid') return mockBlob(url, request, headers);
  if (url.hostname === 'api.netlify.com') {
    assert.equal(headers.get('authorization'), 'Bearer fixture-forms-token');
    if (url.pathname.endsWith('/forms')) return Response.json(formList);
    if (url.pathname.endsWith('/fixture-form/submissions')) return Response.json(url.searchParams.get('state') === 'spam' ? [] : [contact]);
    if (url.pathname.endsWith('/qa-newsletter-form/submissions')) return Response.json([]);
  }
  if (url.hostname === 'a.klaviyo.com') {
    if (url.pathname.endsWith('/lists/fixture-list')) return Response.json({ data: { attributes: { name: 'QA list' } } });
    if (url.pathname.endsWith('/lists/fixture-list/profiles')) return Response.json({ data: [activeProfile, suppressedProfile] });
    if (url.pathname.endsWith('/profiles/')) return Response.json({ data: suppressedLookup ? [suppressedProfile] : [] });
    if (url.pathname.endsWith('/relationships/profiles')) return Response.json({ data: [] });
    if (url.pathname.endsWith('/profile-subscription-bulk-create-jobs/')) {
      assert.equal(request.method, 'POST');
      assert.equal(JSON.parse(request.body).data.relationships.list.data.id, 'fixture-list');
      newsletterPosts++;
      return new Response(null, { status: failNewsletter ? 503 : 202 });
    }
  }
  if (url.hostname === 'api.cal.com') {
    assert.equal(headers.get('authorization'), 'Bearer fixture-cal-token');
    if (denyCal) return new Response(null, { status: 403 });
    if (url.pathname === '/v2/bookings') return Response.json({ status: 'success', data: [booking, { ...booking, eventTypeId: 999 }] });
    if (url.pathname.endsWith('/fixture-booking')) return Response.json({ status: 'success', data: booking });
    if (url.pathname.endsWith('/fixture-booking/confirm')) {
      assert.equal(request.method, 'POST');
      booking.status = 'accepted'; bookingPosts++;
      return Response.json({ status: 'success', data: booking });
    }
  }
  if (url.hostname === 'oauth2.googleapis.com') return Response.json({ access_token: 'qa-reader', scope: 'https://www.googleapis.com/auth/gmail.readonly' });
  if (url.hostname === 'gmail.googleapis.com') {
    assert.equal(headers.get('authorization'), 'Bearer qa-reader');
    if (url.pathname.endsWith('/profile')) return Response.json({ historyId: '101' });
    if (url.pathname.endsWith('/threads/fixture-thread')) {
      gmailReads++;
      return Response.json({ historyId: '101', messages: [message] });
    }
  }
  throw new Error(`Unexpected network request in QA fixture: ${url.hostname}${url.pathname}`);
};

// Compile the actual provider entrypoints from the repository using the installed
// Astro/Zod dependencies. Keep the generated test module inside the sandbox only.
await mkdir('.netlify', { recursive: true });
const providerModule = join(process.cwd(), '.netlify/qa-integrations.mjs');
await build({
  stdin: { contents: `
    export * from './src/editor/cal-bookings.ts';
    export * from './src/editor/contact-gmail-sync.ts';
    export * from './src/editor/contact-reply-thread.ts';
    export * from './src/editor/contact-gmail-cache.ts';
    export * from './src/editor/website-activity.ts';
    export { GET as klaviyoStatus } from './src/editor/klaviyo-status.ts';
  `, resolveDir: process.cwd(), sourcefile: 'qa-provider-entries.ts' },
  outfile: providerModule, format: 'esm', bundle: true, platform: 'node', packages: 'external', target: 'node24',
});
const provider = await import(pathToFileURL(providerModule));

function post(data) {
  return new Request('https://qa.example.invalid', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
}

const netlify = await provider.getContactOverview();
assert.equal(netlify.inbox?.length, 1);
assert.equal(netlify.inbox[0].storeUrl, 'https://store.example.invalid');
assert.deepEqual(netlify.spam, []);
assert.equal((await provider.getVerifiedContact(contact.id)).record?.email, contact.data.email);
const allForms = await provider.getWebsiteFormSubmissions('fixture-form', false, null);
assert.equal(allForms.records?.[0]?.formName, 'contact');
assert.ok(allForms.records[0].details.some(({ label, value }) => label === 'Shopify store URL' && value === contact.data['shopify-store-url']));
console.log('[QA] Netlify form discovery, inbox storage URL and verified contact lookup passed.');

assert.deepEqual(await (await provider.klaviyoStatus()).json(), { state: 'verified', message: 'QA list' });
assert.deepEqual((await provider.getNewsletterActivity()).records.map(({ email }) => email), ['subscribed@example.invalid']);
const firstStatus = await newsletterStatus(post({ email: 'subscribed@example.invalid', reserve: true }));
const secondStatus = await newsletterStatus(post({ email: 'new@example.invalid', reserve: true }));
const firstBody = await firstStatus.json();
const secondBody = await secondStatus.json();
assert.equal(firstBody.status, secondBody.status);
assert.notEqual(firstBody.attemptId, secondBody.attemptId);
assert.equal((await newsletterStatus(post({ email: 'new@example.invalid', attemptId: secondBody.attemptId }))).status, 200);
assert.equal((await newsletterStatus(post({ email: 'invalid' }))).status, 400);
assert.equal((await submissionCreated(post({ payload: { form_name: 'contact', data: { email: 'new@example.invalid' } } }))).status, 204);
assert.equal((await submissionCreated(post({ payload: { form_name: 'newsletter', data: { email: 'new@example.invalid', 'bot-field': 'bot' } } }))).status, 204);

const requests = new Map();
const settings = { listId: 'fixture-list', headers: {}, previousConfirmations: new Set(), requests: {
  async getWithMetadata(key) { return requests.get(key); },
  async set(key, data, options) {
    const current = requests.get(key);
    if ((options.onlyIfNew && current) || (options.onlyIfMatch && options.onlyIfMatch !== current?.etag)) return { modified: false };
    const entry = { data, etag: randomUUID(), metadata: options.metadata };
    requests.set(key, entry);
    return { modified: true, etag: entry.etag };
  },
} };
assert.equal(await forwardNewsletterSignup('new@example.invalid', settings, secondBody.attemptId, 'verified-fixture'), 'requested');
assert.equal(await forwardNewsletterSignup('new@example.invalid', settings, secondBody.attemptId, 'verified-fixture'), 'pending');
assert.equal(newsletterPosts, 1, 'A repeated verified event queued a duplicate newsletter confirmation.');
suppressedLookup = true;
assert.equal(await forwardNewsletterSignup('suppressed@example.invalid', settings, randomUUID(), 'suppressed-fixture'), 'unavailable');
assert.equal(newsletterPosts, 1, 'Suppressed profile was resubscribed.');
suppressedLookup = false; failNewsletter = true;
const failedAttempt = randomUUID();
await assert.rejects(forwardNewsletterSignup('api-error@example.invalid', settings, failedAttempt, 'api-error-fixture'), /503/);
assert.equal(await forwardNewsletterSignup('api-error@example.invalid', settings, failedAttempt, 'api-error-fixture'), 'processing');
assert.equal(newsletterPosts, 2, 'An ambiguous upstream failure was immediately retried.');
console.log('[QA] Newsletter list verification, privacy-neutral preflight, consent filtering, bot rejection, deduplication and upstream retry guard passed.');

assert.equal((await provider.getCalBookings('unconfirmed')).bookings?.length, 1);
assert.deepEqual(await provider.changeCalBooking(booking.uid, { action: 'approve' }), { view: 'upcoming' });
assert.deepEqual(await provider.changeCalBooking(booking.uid, { action: 'approve' }), { view: 'upcoming' });
assert.equal(bookingPosts, 1, 'Cal.com approval was repeated.');
denyCal = true;
assert.match((await provider.getCalBookings('upcoming')).notice, /denied/i);
console.log('[QA] Booking event filter, approval, retry idempotency and denied access passed.');

const conversation = provider.contactConversation(contact.id, contact.data.email);
await conversation.write([{ requestId: randomUUID(), message: 'Fixture reply', date: '2026-01-01T00:00:00.000Z',
  state: 'sent', threadId: 'fixture-thread' }]);
await provider.syncContactGmail('101');
const cached = await provider.getGmailThreadSnapshot('fixture-thread');
assert.equal(cached?.messages?.[0]?.id, 'fixture-mail');
assert.deepEqual(cached.messages[0].payload.headers.map(({ name }) => name), ['From']);
assert.equal((await provider.getGmailSyncCursor()).data, '101');
await provider.syncContactGmail('101');
assert.equal(gmailReads, 1, 'A repeated Gmail notification reread an already processed thread.');
console.log('[QA] Gmail synchronization linked-thread fixture, preview filtering and notification cursor deduplication passed.');
