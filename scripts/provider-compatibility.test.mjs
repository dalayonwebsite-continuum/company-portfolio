import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkProviderAccount, klaviyoRevisionLifecycle, providerApiVersions,
  providerReviewSignals, readPublicProviderCompatibility,
} from '../src/lib/provider-compatibility.mjs';

const now = new Date('2026-12-28T12:00:00Z');
const response = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers });

test('Klaviyo lifecycle warns before deprecation and retirement', () => {
  assert.deepEqual(klaviyoRevisionLifecycle('2026-10-15', now), {
    state: 'supported', reviewOn: '2027-07-17', retireOn: '2028-10-15',
  });
  assert.equal(klaviyoRevisionLifecycle('2026-10-15', new Date('2027-07-17')).state, 'review');
  assert.equal(klaviyoRevisionLifecycle('2026-10-15', new Date('2027-10-15')).state, 'deprecated');
  assert.equal(klaviyoRevisionLifecycle('2026-10-15', new Date('2028-10-15')).state, 'retired');
  assert.equal(klaviyoRevisionLifecycle('2026-02-31', now).state, 'unknown');
  assert.equal(klaviyoRevisionLifecycle('2027-10-15', now).state, 'unknown');
});

test('public monitor distinguishes official outages, unrelated incidents, unknown and manual checks', async () => {
  const seen = [];
  const fetcher = async (url, options) => {
    seen.push(url);
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(Object.keys(options.headers).length, 1);
    if (url.includes('klaviyo')) return response({ status: { indicator: 'major' } });
    if (url.includes('netlify')) return response({ status: { indicator: 'none' } });
    if (url.includes('githubstatus')) return response({ message: 'unexpected' });
    if (url.includes('appsstatus')) return response([{ begin: '2026-12-28T09:00:00Z', affected_products: [{ title: 'Drive' }] }]);
    if (url.includes('status.cloud.google')) return response([{ begin: '2026-12-28T09:00:00Z', affected_products: [{ title: 'Cloud Run' }] }]);
    throw new Error('Unexpected URL');
  };
  const report = await readPublicProviderCompatibility({ now, fetcher });
  const states = Object.fromEntries(report.providers.map(provider => [provider.name, provider.serviceState]));
  assert.deepEqual(states, { TinaCloud: 'manual', Netlify: 'operational', Klaviyo: 'disrupted',
    'Cal.com': 'manual', Gmail: 'operational', 'Google Cloud': 'disrupted', GitHub: 'unknown' });
  assert.equal(seen.length, 5);
  assert.ok(report.providers.every(provider => provider.connectionState === 'manual'));
  assert.deepEqual(providerReviewSignals(report).map(item => item.key), ['provider:Klaviyo:disrupted', 'provider:Google Cloud:disrupted', 'provider:GitHub:unknown']);
});

test('public provider feed errors are unknown; ended incidents are operational', async () => {
  const fetcher = async url => {
    if (url.includes('appsstatus')) return response([{ begin: '2026-12-27', end: '2026-12-28T09:00:00Z', affected_products: [{ title: 'Gmail' }] }]);
    if (url.includes('cloud.google')) return response([{ affected_products: [{ title: 'Cloud Run' }] }]);
    if (url.includes('klaviyo')) throw new Error('network unavailable');
    return response({ status: { indicator: 'none' } });
  };
  const report = await readPublicProviderCompatibility({ now, fetcher });
  const providers = new Map(report.providers.map(p => [p.name, p]));
  assert.equal(providers.get('Klaviyo').serviceState, 'unknown');
  assert.equal(providers.get('Google Cloud').serviceState, 'unknown');
  assert.equal(providers.get('Gmail').serviceState, 'operational');
});

test('owner account check uses fixed read-only metadata endpoints and exact provider contract', async () => {
  const fetcher = async (url, options) => {
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(options.body, undefined);
    if (url === 'https://api.netlify.com/api/v1/sites/example-site/forms') {
      assert.equal(options.headers.Authorization, 'Bearer netlify-test');
      return response([{ id: 'form-test' }]);
    }
    if (url === 'https://a.klaviyo.com/api/lists/list-test') {
      assert.equal(options.headers.revision, providerApiVersions.klaviyo);
      return response({ data: { id: 'list-test', type: 'list' } }, 200, { Sunset: 'date' });
    }
    if (url === 'https://api.cal.com/v2/event-types/123') {
      assert.equal(options.headers['cal-api-version'], providerApiVersions.calEventMetadata);
      return response({ status: 'success', data: { id: 123 } });
    }
    if (url === 'https://gmail.googleapis.com/gmail/v1/users/me/profile') {
      return response({ emailAddress: 'test@dalayon.example' });
    }
    throw new Error('Unexpected endpoint');
  };
  assert.deepEqual(await checkProviderAccount('Netlify', { token: 'netlify-test', siteId: 'example-site' }, fetcher), { state: 'verified', deprecation: false });
  assert.deepEqual(await checkProviderAccount('Klaviyo', { apiKey: 'klaviyo-test', listId: 'list-test' }, fetcher), { state: 'verified', deprecation: true });
  assert.deepEqual(await checkProviderAccount('Cal.com', { apiKey: 'cal-test', eventTypeId: '123' }, fetcher), { state: 'verified', deprecation: false });
  assert.deepEqual(await checkProviderAccount('Gmail', { token: 'gmail-test', mailbox: 'test@dalayon.example' }, fetcher), { state: 'verified', deprecation: false });
  assert.equal((await checkProviderAccount('Gmail', { token: 'gmail-test', mailbox: 'other@dalayon.example' }, fetcher)).state, 'unavailable');
});

test('unconfigured identifiers cannot redirect credentialed checks, and denial is unavailable', async () => {
  let calls = 0;
  const fetcher = async () => { calls++; return response({}, 403); };
  assert.equal((await checkProviderAccount('Netlify', { token: 'test', siteId: '../malicious' }, fetcher)).state, 'unconfigured');
  assert.equal((await checkProviderAccount('Klaviyo', { apiKey: 'test', listId: 'bad/path' }, fetcher)).state, 'unconfigured');
  assert.equal((await checkProviderAccount('Cal.com', { apiKey: 'disabled', eventTypeId: '123' }, fetcher)).state, 'unconfigured');
  assert.equal((await checkProviderAccount('Gmail', { token: '', mailbox: 'test@example.com' }, fetcher)).state, 'unconfigured');
  assert.equal(calls, 0);
  assert.equal((await checkProviderAccount('Netlify', { token: 'test', siteId: 'valid' }, fetcher)).state, 'unavailable');
  assert.equal(calls, 1);
});
