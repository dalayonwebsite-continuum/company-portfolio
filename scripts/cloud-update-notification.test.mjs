import assert from 'node:assert/strict';
import test from 'node:test';
import { cloudNotificationKey, createCloudUpdateNotificationSender, renderCloudUpdateNotification,
  sampleCloudNotificationEvent, verifyCloudUpdateNotificationConfiguration } from './cloud-update-notification.mjs';

const event = {
  grantId: '52751396826-1', kind: 'applied', runId: 52751400000, at: '2027-01-02T00:00:00Z',
  targets: [{ name: 'astro', from: '7.5.3', to: '7.5.5' }, { name: '@tinacms/mdx', from: '2.4.2', to: '2.4.3' }],
};
const environment = { DALAYON_CLOUD_EMAIL_ENABLED: '1', DALAYON_CLOUD_EMAIL_CLIENT_ID: 'fixture.apps.googleusercontent.com',
  DALAYON_CLOUD_EMAIL_CLIENT_SECRET: 'fixture-client-secret', DALAYON_CLOUD_EMAIL_REFRESH_TOKEN: 'fixture-refresh-token' };
const sendScope = 'https://www.googleapis.com/auth/gmail.send';
const oauth = () => Response.json({ access_token: 'fixture-access-token', scope: sendScope, token_type: 'Bearer' });

test('one immutable owner grant and lifecycle phase has a stable notification key', () => {
  const key = cloudNotificationKey(event);
  assert.match(key, /^[a-f\d]{64}$/);
  assert.equal(cloudNotificationKey({ ...event, runId: 52751400001, at: '2027-01-02T01:00:00Z', targets: [...event.targets].reverse(), reason: 'retry' }), key);
  for (const historical of ['started', 'applying', 'blocked']) assert.notEqual(cloudNotificationKey({ ...event, kind: historical }), key);
  assert.notEqual(cloudNotificationKey({ ...event, grantId: '52751396827-1' }), key);
  assert.notEqual(cloudNotificationKey({ ...event, targets: [event.targets[0]] }), key);
  for (const invalid of [{ ...event, kind: 'published' }, { ...event, grantId: 'unverified' }, { ...event, targets: [] },
    { ...event, targets: [{ ...event.targets[0], to: 'latest' }] }, { ...event, targets: [{ ...event.targets[0], name: 'x\nBcc:bad' }] }]) {
    assert.throws(() => cloudNotificationKey(invalid), /Invalid cloud update notification scope/);
  }
});

test('the branded completion email lists implemented versions, exact verified workflow and publication hold', () => {
  const { subject, body } = renderCloudUpdateNotification({ ...event, reason: 'secret fixture <https://attacker.example/>', url: 'https://attacker.example/' });
  assert.equal(subject, '[DALAYON System Updates] Updates implemented');
  assert.match(body.text, /approved updates were implemented successfully/);
  assert.match(body.text, /final compatibility, security and private deployment checks passed/);
  assert.match(body.text, /Implemented updates/);
  assert.match(body.text, /astro: 7\.5\.3 → 7\.5\.5/);
  assert.match(body.text, /@tinacms\/mdx: 2\.4\.2 → 2\.4\.3/);
  assert.match(body.text, /https:\/\/github.com\/dalayonwebsite-continuum\/company-portfolio\/actions\/runs\/52751400000/);
  assert.match(body.text, /Website publication requires your separate approval/);
  assert.match(body.html, /DALAYON SYSTEM|SYSTEM UPDATES/);
  assert.match(body.html, /Review update results/);
  assert.doesNotMatch(body.text + body.html, /secret fixture|attacker\.example/);
});

test('pre-completion and blocked events cannot render or send email even if a legacy caller submits them', async () => {
  let network = 0;
  const send = createCloudUpdateNotificationSender(environment, async () => { network++; return oauth(); });
  for (const kind of ['started', 'applying', 'blocked']) {
    const historical = { ...event, kind };
    assert.throws(() => renderCloudUpdateNotification(historical), /Only a verified implemented update/);
    assert.equal(await send(historical), 'rejected');
  }
  assert.equal(network, 0);
});

test('Gmail sending is disabled unless the cloud owner explicitly enables and fully configures it', () => {
  for (const input of [{}, { ...environment, DALAYON_CLOUD_EMAIL_ENABLED: '0' }, { ...environment, DALAYON_CLOUD_EMAIL_REFRESH_TOKEN: '' },
    { ...environment, DALAYON_CLOUD_EMAIL_CLIENT_ID: 'other.example' }]) {
    assert.equal(createCloudUpdateNotificationSender(input, () => { throw new Error('Disabled notifications must not fetch.'); }), undefined);
  }
});

test('Gmail sender verifies send-only authorization, exact owner recipient and deterministic message reference', async () => {
  const requests = [];
  const send = createCloudUpdateNotificationSender(environment, async (url, options) => {
    requests.push({ url, options });
    return requests.length === 1 ? oauth() : Response.json({ id: 'verified-message-id' });
  });
  assert.equal(await send(event), 'sent');
  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, 'https://oauth2.googleapis.com/token');
  assert.equal(requests[0].options.body.get('grant_type'), 'refresh_token');
  assert.equal(requests[0].options.body.get('refresh_token'), 'fixture-refresh-token');
  assert.equal(requests[1].url, 'https://gmail.googleapis.com/gmail/v1/users/dalayonwebsite%40gmail.com/messages/send');
  assert.equal(requests[1].options.headers.Authorization, 'Bearer fixture-access-token');
  const raw = JSON.parse(requests[1].options.body).raw;
  const mime = Buffer.from(raw, 'base64url').toString('utf8');
  assert.match(mime, /^From: DALAYON <dalayonwebsite@gmail\.com>\r\nTo: dalayonwebsite@gmail\.com\r\n/);
  assert.match(mime, new RegExp('Message-ID: <dalayon-cloud-update-' + cloudNotificationKey(event) + '@dalayon-website-continuum\\.netlify\\.app>'));
  assert.match(mime, /Content-Type: text\/plain; charset=UTF-8/);
  assert.match(mime, /Content-Type: text\/html; charset=UTF-8/);
  assert.doesNotMatch(mime, /fixture-client-secret|fixture-refresh-token|fixture-access-token|\r\nBcc:/);
});

test('broader OAuth access or invalid event never attempts to send mail', async () => {
  let requests = 0;
  const send = createCloudUpdateNotificationSender(environment, async () => {
    requests++;
    return Response.json({ access_token: 'fixture-access-token', scope: sendScope + ' https://www.googleapis.com/auth/gmail.readonly' });
  });
  assert.equal(await send({ ...event, runId: -1 }), 'rejected');
  assert.equal(requests, 0);
  assert.equal(await send(event), 'rejected');
  assert.equal(requests, 1);
});

test('explicit rejections and uncertain delivery never cause an internal retry', async () => {
  for (const [outcome, response] of [['rejected', () => new Response(null, { status: 403 })], ['unknown', () => new Response(null, { status: 503 })],
    ['unknown', () => Response.json({ unexpected: true })], ['unknown', () => { throw new Error('Lost network after send.'); }]]) {
    let requests = 0;
    const send = createCloudUpdateNotificationSender(environment, async () => ++requests === 1 ? oauth() : response());
    assert.equal(await send(event), outcome);
    assert.equal(requests, 2);
  }
  let requests = 0;
  const send = createCloudUpdateNotificationSender(environment, async () => { requests++; throw new Error('Uncertain OAuth preflight.'); });
  assert.equal(await send(event), 'rejected');
  assert.equal(requests, 1);
});

test('read-only notification setup checks only the send-only OAuth scope', async () => {
  const urls = [];
  const fetcher = async url => { urls.push(url); return oauth(); };
  assert.equal(await verifyCloudUpdateNotificationConfiguration({}, fetcher), 'unconfigured');
  assert.deepEqual(urls, []);
  assert.equal(await verifyCloudUpdateNotificationConfiguration(environment, fetcher), 'ready');
  assert.deepEqual(urls, ['https://oauth2.googleapis.com/token']);
  assert.equal(await verifyCloudUpdateNotificationConfiguration(environment, async () => Response.json({ access_token: 'fixture', scope: sendScope + ' https://www.googleapis.com/auth/gmail.modify' })), 'rejected');
  assert.equal(await verifyCloudUpdateNotificationConfiguration(environment, async () => { throw new Error('Network unavailable'); }), 'rejected');
});

test('sample notification is clearly fictional, owner-dispatched only and keeps the same key when rerun', async () => {
  const setup = { ...environment, SEND_NOTIFICATION_SAMPLE: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main',
    GITHUB_REPOSITORY: 'dalayonwebsite-continuum/company-portfolio', GITHUB_ACTOR: 'dalayonwebsite-continuum',
    GITHUB_TRIGGERING_ACTOR: 'dalayonwebsite-continuum', GITHUB_SHA: 'a'.repeat(40), GITHUB_RUN_ID: '52751400000', GITHUB_RUN_ATTEMPT: '1' };
  const now = Date.parse(event.at);
  const sample = sampleCloudNotificationEvent(setup, now);
  assert.ok(sample);
  assert.equal(cloudNotificationKey(sample), cloudNotificationKey(sampleCloudNotificationEvent({ ...setup, GITHUB_RUN_ATTEMPT: '2' }, now + 10_000)));
  const { subject, body } = renderCloudUpdateNotification(sample);
  assert.equal(subject, '[TEST] DALAYON System Updates implemented notification sample');
  assert.match(body.text, /fictional example/);
  assert.match(body.text, /Example implemented version/);
  assert.match(body.text, /No real update was started or applied/);
  assert.match(body.text, /@dalayon\/example-package/);
  let requested = 0;
  for (const invalid of [{ ...setup, GITHUB_EVENT_NAME: 'schedule' }, { ...setup, SEND_NOTIFICATION_SAMPLE: 'false' },
    { ...setup, GITHUB_REF: 'refs/heads/another-branch' }, { ...setup, GITHUB_ACTOR: 'other-admin' }, { ...setup, GITHUB_TRIGGERING_ACTOR: 'other-admin' }]) {
    assert.equal(sampleCloudNotificationEvent(invalid, now), undefined);
    const send = createCloudUpdateNotificationSender(invalid, async () => { requested++; return oauth(); });
    assert.equal(await send(sample), 'rejected');
  }
  assert.equal(requested, 0);
  const permitted = createCloudUpdateNotificationSender(setup, async () => ++requested === 1 ? oauth() : Response.json({ id: 'sample-only' }));
  assert.equal(await permitted({ ...sample, targets: event.targets }), 'rejected');
  assert.equal(requested, 0);
  assert.equal(await permitted(sample), 'sent');
  assert.equal(requested, 2);
});
