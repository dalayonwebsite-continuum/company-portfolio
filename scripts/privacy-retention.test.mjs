import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

async function bundle(entry, staging = false) {
  const result = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'esm',
    define: { 'import.meta.env.DEV': 'false', 'import.meta.env.PUBLIC_DALAYON_UPDATE_PREVIEW': staging ? '"1"' : 'undefined' } });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
}

const { fixtureRetentionInventory, latestRetentionActivity, makeRetentionCandidate, newsletterConsentDisposition,
  retentionReviewDate } = await bundle('src/lib/privacy-retention.ts');
const { getRetentionFormRecords, getRetentionNewsletterConsent } = await bundle('src/editor/website-activity.ts');
const { getCalRetentionBookings } = await bundle('src/editor/cal-bookings.ts');
const { getRetentionInventory } = await bundle('src/editor/privacy-retention-inventory.ts');
const { getRetentionInventory: getStagingRetentionInventory } = await bundle('src/editor/privacy-retention-inventory.ts', true);

test('twelve calendar months clamps leap day; newsletter review adds exactly 90 days', () => {
  assert.equal(retentionReviewDate('inquiries', '2024-02-29T12:34:56Z'), '2025-02-28T12:34:56.000Z');
  assert.equal(retentionReviewDate('bookings', '2023-03-01T12:34:56Z'), '2024-03-01T12:34:56.000Z');
  assert.equal(retentionReviewDate('newsletter', '2024-02-29T12:34:56Z'), '2024-05-29T12:34:56.000Z');
  assert.equal(retentionReviewDate('newsletter', 'unavailable'), undefined);
  assert.equal(retentionReviewDate('inquiries', '2024-02-30T00:00:00Z'), undefined);
});

test('recent activity excludes candidates; uncertain activity cannot authorize deletion', () => {
  const now = new Date('2026-12-25T10:00:00Z');
  const latest = latestRetentionActivity('2024-11-01T15:00:00Z', '2026-01-01T00:00:00Z', 'invalid');
  assert.equal(makeRetentionCandidate('inquiries', 'synthetic', latest, now, 'example'), undefined);
  assert.equal(makeRetentionCandidate('inquiries', 'synthetic', '2025-12-25T10:00:01Z', now, 'example'), undefined);
  assert.equal(makeRetentionCandidate('inquiries', 'synthetic', '2025-12-25T10:00:00Z', now, 'example').certainty, 'verify');
  const uncertain = makeRetentionCandidate('newsletter', 'synthetic', undefined, now, 'example', 'review');
  assert.equal(uncertain.certainty, 'verify');
  assert.equal(uncertain.reviewAt, undefined);
  assert.equal(makeRetentionCandidate('inquiries', 'private@example.invalid', undefined, now, 'example'), undefined);
});

test('preserve subscriptions and opt-out/suppression evidence; missing consent remains uncertain', () => {
  const unconfirmed = { consent: 'NEVER_SUBSCRIBED', can_receive_email_marketing: true, suppression: [], list_suppressions: [] };
  assert.equal(newsletterConsentDisposition([unconfirmed]), 'unconfirmed');
  assert.equal(newsletterConsentDisposition([]), 'unknown');
  assert.equal(newsletterConsentDisposition([{ consent: 'NEVER_SUBSCRIBED' }]), 'unknown');
  assert.equal(newsletterConsentDisposition([{ ...unconfirmed, consent: 'SUBSCRIBED' }]), 'preserve');
  assert.equal(newsletterConsentDisposition([{ ...unconfirmed, consent: 'UNSUBSCRIBED' }]), 'preserve');
  assert.equal(newsletterConsentDisposition([{ ...unconfirmed, suppression: [{ reason: 'bounce' }] }]), 'preserve');
  assert.equal(newsletterConsentDisposition([{ ...unconfirmed, list_suppressions: [{ list_id: 'other-list' }] }]), 'preserve');
});

test('synthetic inventory is deterministic and holds only example references', () => {
  const now = new Date('2026-12-25T00:00:00Z');
  const fixture = fixtureRetentionInventory('qa', now);
  assert.deepEqual(fixture, fixtureRetentionInventory('qa', now));
  assert.equal(fixture.mode, 'qa');
  assert.equal(fixture.sources.length, 3);
  assert.ok(fixture.sources.every(source => source.candidates.every(record => record.reference.startsWith('example-'))));
  assert.equal(fixtureRetentionInventory('isolated', now).mode, 'isolated');
});

test('explicit hosted QA and staging return synthetic inventory without external reads', async () => {
  await withProviders({ NETLIFY_FORMS_API_TOKEN: 'synthetic-token', NETLIFY_FORMS_SITE_ID: 'test-site',
    CALCOM_API_KEY: 'synthetic-token', CALCOM_EVENT_TYPE_ID: '42', KLAVIYO_PRIVATE_API_KEY: 'synthetic-token',
    KLAVIYO_LIST_ID: 'example-list' }, async () => assert.fail('Synthetic mode must not contact a provider.'), async () => {
    assert.equal((await getRetentionInventory({ qa: true })).mode, 'qa');
    assert.equal((await getStagingRetentionInventory()).mode, 'isolated');
    assert.equal((await getStagingRetentionInventory({ qa: true })).mode, 'isolated');
  });
});

async function withProviders(values, mockFetch, action) {
  const previous = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  Object.assign(process.env, values);
  globalThis.fetch = async (raw, request) => {
    assert.ok(!request?.method || request.method === 'GET');
    assert.equal(request?.redirect, 'error');
    return mockFetch(new URL(raw), request);
  };
  try { await action(); }
  finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const response = (data, options = {}) => new Response(JSON.stringify(data), options);

test('Netlify retention reads are bounded, scoped and flag invalid references and partial pages', async () => {
  const requests = [];
  await withProviders({ NETLIFY_FORMS_API_TOKEN: 'synthetic-token', NETLIFY_FORMS_SITE_ID: 'test-site' }, async url => {
    requests.push(url);
    assert.equal(url.hostname, 'api.netlify.com');
    if (url.pathname.endsWith('/sites/test-site/forms')) return response([
      { id: 'contact-form', name: 'contact' }, { id: 'newsletter-form', name: 'newsletter-home' },
      { id: 'ignored-form', name: 'other' }, { id: 'bad/path', name: 'contact-old' },
    ]);
    assert.ok(/\/forms\/(contact-form|newsletter-form)\/submissions$/.test(url.pathname));
    if (url.searchParams.get('state') === 'spam') return response([]);
    return response([
      { id: url.pathname.includes('contact') ? 'qa-inquiry' : 'qa-signup', created_at: '2024-01-01T00:00:00Z', data: { email: 'sample@example.invalid' } },
      { id: '../../private', created_at: '2024-01-01T00:00:00Z' },
    ], { headers: { link: '<https://untrusted.example.invalid/>; rel="next"' } });
  }, async () => {
    const scan = await getRetentionFormRecords(AbortSignal.timeout(5_000));
    assert.equal(scan.inquiries.status, 'partial');
    assert.equal(scan.newsletter.status, 'partial');
    assert.equal(scan.inquiries.records.length, 1);
    assert.equal(scan.newsletter.records.length, 1);
    assert.equal(requests.length, 7);
  });
});

test('Cal.com booking history preserves later modifications, scopes events and rejects unsafe cursors', async () => {
  const requests = [];
  await withProviders({ CALCOM_API_KEY: 'synthetic-token', CALCOM_EVENT_TYPE_ID: '42' }, async url => {
    requests.push(url);
    assert.equal(url.hostname, 'api.cal.com');
    assert.equal(url.pathname, '/v2/bookings');
    assert.equal(url.searchParams.get('eventTypeId'), '42');
    if (url.searchParams.get('status') === 'cancelled') return response({ status: 'success', data: [], pagination: { hasMore: false, nextCursor: null } });
    return response({ status: 'success', data: [
      { uid: 'safe-uid', eventTypeId: 42, status: 'accepted', end: '2024-03-09T12:00:00Z', updatedAt: '2026-12-20T00:00:00Z' },
      { uid: 'other-event', eventTypeId: 43, status: 'accepted' },
    ], pagination: { hasMore: true, nextCursor: 'x'.repeat(2050) } });
  }, async () => {
    const scan = await getCalRetentionBookings(AbortSignal.timeout(5_000));
    assert.equal(scan.status, 'partial');
    assert.deepEqual(scan.records, [{ id: 'safe-uid', lastActivity: '2026-12-20T00:00:00.000Z', hasUpdate: true, rescheduled: false }]);
    assert.equal(requests.length, 2);
  });
});

test('Klaviyo exact consent lookup rejects missing/foreign profiles, incomplete pages and provider failure', async () => {
  const profile = consent => ({ attributes: { email: 'sample@example.invalid', subscriptions: { email: { marketing: {
    consent, can_receive_email_marketing: true, suppression: [], list_suppressions: [],
  } } } } });
  let consentResponse;
  await withProviders({ KLAVIYO_PRIVATE_API_KEY: 'synthetic-token', KLAVIYO_LIST_ID: 'example-list' }, async url => {
    assert.equal(url.host, 'a.klaviyo.com');
    assert.equal(url.pathname, '/api/profiles');
    assert.equal(url.searchParams.get('filter'), 'equals(email,"sample@example.invalid")');
    return consentResponse;
  }, async () => {
    const check = () => getRetentionNewsletterConsent('sample@example.invalid', AbortSignal.timeout(5_000));
    consentResponse = response({ data: [profile('NEVER_SUBSCRIBED')] });
    assert.equal(await check(), 'unconfirmed');
    consentResponse = response({ data: [profile('SUBSCRIBED')] });
    assert.equal(await check(), 'preserve');
    consentResponse = response({ data: [] });
    assert.equal(await check(), 'unknown');
    consentResponse = response({ data: [{ attributes: { email: 'foreign@example.invalid' } }] });
    assert.equal(await check(), 'unknown');
    consentResponse = response({ data: [profile('NEVER_SUBSCRIBED')], links: { next: 'https://untrusted.invalid' } });
    assert.equal(await check(), 'unknown');
    consentResponse = response({ data: [profile('SUBSCRIBED')], links: { next: 'https://untrusted.invalid' } });
    assert.equal(await check(), 'preserve');
    consentResponse = response({}, { status: 403 });
    assert.equal(await check(), 'unknown');
  });
});
