import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

async function bundle(entry, options = {}) {
  const result = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'esm', ...options });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
}

const { sampleRetentionReminder, formatRetentionSampleDigest, formatRetentionSampleEmail, sendRetentionSampleDigest } =
  await bundle('src/editor/privacy-retention-automation.ts');
const { runRetentionSampleWithDependencies: run, getRetentionSampleStatusWithDependencies: status } =
  await bundle('src/editor/privacy-retention-sample.ts');
const date = new Date('2026-12-26T02:00:00Z');
const previewOrigin = 'https://000000000000000000000001--dalayon-website-continuum.netlify.app';
const sampleReviewUrl = previewOrigin + '/admin/index.html#/~/_cms/privacy-retention?qa=1';

function harness(delivery = 'sent', configured = true) {
  let clock = date;
  let attempt;
  let etag;
  let sequence = 0;
  const sent = [];
  const deps = {
    configured,
    clock: () => clock,
    store: {
      async read() { return attempt ? { attempt: structuredClone(attempt), etag } : undefined; },
      async write(next, expected) {
        if (expected !== etag) return { modified: false };
        attempt = structuredClone(next);
        etag = String(++sequence);
        return { modified: true, etag };
      },
    },
    async send(id, now) {
      assert.equal(attempt?.id, id);
      assert.equal(attempt?.state, 'sending');
      sent.push({ id, now });
      return delivery;
    },
  };
  return { deps, sent, attempt: () => attempt, advance: ms => { clock = new Date(clock.valueOf() + ms); } };
}

test('sample planner produces exactly one fictional due signup with a valid 90-day date', () => {
  const { candidate, summary } = sampleRetentionReminder(date);
  assert.equal(candidate.reference, 'QA-newsletter-sample-01');
  assert.equal(Date.parse(candidate.reviewAt) - Date.parse(candidate.lastActivity), 90 * 86_400_000);
  assert.ok(Date.parse(candidate.reviewAt) < date.valueOf());
  assert.equal(summary.newCandidates, 1);
  assert.equal(summary.totalCandidates, 1);
  assert.equal(summary.newCases + summary.newVerification + summary.newWarnings, 0);
  assert.equal(summary.sources.reduce((sum, source) => sum + source.scanned, 0), 1);
  const digest = formatRetentionSampleDigest(date);
  assert.match(digest, /\[TEST\] Fictional/);
  assert.match(digest, /Sample reference: QA-newsletter-sample-01/);
  assert.match(digest, new RegExp(`Last activity: ${candidate.lastActivity.slice(0, 10)}`));
  assert.match(digest, new RegExp(`Review date: ${candidate.reviewAt.slice(0, 10)}`));
  assert.match(digest, /New records due for review: 1/);
  assert.match(digest, /No records were changed or deleted/);
  const email = formatRetentionSampleEmail(date, previewOrigin);
  assert.ok(email.text.includes(sampleReviewUrl));
  assert.match(email.html, /Review Records/);
  assert.ok(email.html.includes(`href="${sampleReviewUrl}"`));
});

test('sample send claims atomically before transport and is limited to one attempt per 24 hours', async () => {
  const h = harness();
  assert.deepEqual(await status(h.deps), { available: true, state: 'available' });
  const results = await Promise.all([run(h.deps), run(h.deps), run(h.deps)]);
  assert.equal(results.filter(result => result.outcome === 'claimed').length, 1);
  assert.equal(results.filter(result => result.outcome === 'duplicate').length, 2);
  assert.equal(h.sent.length, 1);
  const after = await status(h.deps);
  assert.equal(after.state, 'sent');
  assert.equal(after.available, false);
  assert.equal(after.nextAvailableAt, '2026-12-27T02:00:00.000Z');
  h.advance(86_399_999);
  assert.equal((await run(h.deps)).outcome, 'duplicate');
  h.advance(1);
  assert.deepEqual(await status(h.deps), { available: true, state: 'available', attemptedAt: date.toISOString() });
  assert.equal((await run(h.deps)).outcome, 'claimed');
  assert.equal(h.sent.length, 2);
});

test('rejected, unknown and failed outcome persistence never cause a second delivery', async () => {
  for (const delivery of ['rejected', 'unknown']) {
    const h = harness(delivery);
    const result = await run(h.deps);
    assert.equal(result.status.state, delivery === 'rejected' ? 'failed' : 'unknown');
    assert.equal((await run(h.deps)).outcome, 'duplicate');
    assert.equal(h.sent.length, 1);
  }
  const h = harness();
  const original = h.deps.store.write;
  h.deps.store.write = (next, etag) => next.state === 'sent' ? Promise.reject(new Error('state response lost')) : original(next, etag);
  assert.equal((await run(h.deps)).status.state, 'unknown');
  h.advance(30_000);
  assert.equal((await status(h.deps)).state, 'unknown');
  assert.equal((await run(h.deps)).outcome, 'duplicate');
  assert.equal(h.sent.length, 1);
});

test('missing transport and failed claim never deliver sample mail', async () => {
  const missing = harness('sent', false);
  assert.equal((await status(missing.deps)).available, false);
  assert.equal((await run(missing.deps)).outcome, 'unavailable');
  assert.equal(missing.attempt(), undefined);
  const failed = harness();
  failed.deps.store.write = () => Promise.resolve({ modified: true });
  await assert.rejects(run(failed.deps), /claim unconfirmed/);
  assert.equal(failed.sent.length, 0);
});

test('the branded sample uses its own journal without overwriting the previous plain-text attempt', async () => {
  const previous = { version: 1, id: '00000000-0000-4000-8000-000000000001', attemptedAt: new Date().toISOString(), state: 'sent' };
  const journal = new Map([['one-sample-v1', { data: previous, etag: 'v1' }]]);
  globalThis.__brandedSampleJournal = journal;
  globalThis.__brandedSampleSends = [];
  try {
    const branded = await bundle('src/editor/privacy-retention-sample.ts', {
      plugins: [{
        name: 'mock-branded-sample-journal',
        setup(build) {
          build.onResolve({ filter: /^(?:@netlify\/blobs|\.\/contact-reply-settings|\.\/privacy-retention-automation)$/ },
            ({ path }) => ({ path, namespace: 'branded-sample-test' }));
          build.onLoad({ filter: /.*/, namespace: 'branded-sample-test' }, ({ path }) => {
            if (path === '@netlify/blobs') return { contents: `
              export function getStore(options) {
                if (options.name !== 'dalayon-privacy-retention-sample' || options.consistency !== 'strong') throw new Error('Wrong sample store.');
                const journal = globalThis.__brandedSampleJournal;
                return {
                  async getWithMetadata(key) { return journal.get(key); },
                  async setJSON(key, data, options) {
                    const entry = journal.get(key);
                    if (options.onlyIfNew ? Boolean(entry) : options.onlyIfMatch !== entry?.etag) return { modified: false };
                    const etag = String((Number(entry?.etag) || 0) + 1);
                    journal.set(key, { data: structuredClone(data), etag });
                    return { modified: true, etag };
                  },
                };
              }
            ` };
            if (path.endsWith('contact-reply-settings')) return { contents: 'export function contactReplySettings() { return {}; }' };
            return { contents: `
              export function enabledForHostedRun() { return true; }
              export async function bounded(operation) { return operation(); }
              export async function sendRetentionSampleDigest(id, date, signal, origin) {
                globalThis.__brandedSampleSends.push(origin);
                return 'sent';
              }
            ` };
          });
        },
      }],
    });
    assert.deepEqual(await branded.getRetentionSampleStatus(previewOrigin), { available: true, state: 'available' });
    assert.equal((await branded.runRetentionSample(previewOrigin)).status.state, 'sent');
    assert.equal((await branded.runRetentionSample(previewOrigin)).outcome, 'duplicate');
    assert.deepEqual(journal.get('one-sample-v1'), { data: previous, etag: 'v1' });
    assert.equal(journal.get('one-sample-branded-v2').data.state, 'sent');
    assert.deepEqual(globalThis.__brandedSampleSends, [previewOrigin]);
  } finally {
    delete globalThis.__brandedSampleJournal;
    delete globalThis.__brandedSampleSends;
  }
});

test('same Gmail send transport includes branded HTML and plain text with the exact preview button', async () => {
  const env = {
    DALAYON_RETENTION_AUTOMATION_ENABLED: '1', CONTEXT: 'production', PUBLIC_DALAYON_UPDATE_PREVIEW: '0', NETLIFY_DEV: 'false',
    GMAIL_CONTACT_CLIENT_ID: 'synthetic.apps.googleusercontent.com', GMAIL_CONTACT_CLIENT_SECRET: 'synthetic-secret',
    GMAIL_CONTACT_REFRESH_TOKEN: 'synthetic-refresh',
  };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  const requests = [];
  try {
    Object.assign(process.env, env);
    globalThis.fetch = async (raw, options) => {
      const url = String(raw);
      requests.push(url);
      if (url === 'https://oauth2.googleapis.com/token') {
        assert.equal(options.method, 'POST');
        return Response.json({ access_token: 'synthetic-token', scope: 'https://www.googleapis.com/auth/gmail.send' });
      }
      assert.match(url, /^https:\/\/gmail\.googleapis\.com\/gmail\/v1\/users\/dalayonwebsite%40gmail\.com\/messages\/send$/);
      const rawMime = Buffer.from(JSON.parse(options.body).raw, 'base64url').toString();
      const headerEnd = rawMime.indexOf('\r\n\r\n');
      const headers = rawMime.slice(0, headerEnd);
      const mimeBody = rawMime.slice(headerEnd + 4);
      assert.match(headers, /From: DALAYON <dalayonwebsite@gmail\.com>/);
      assert.match(headers, /To: dalayonwebsite@gmail\.com/);
      assert.match(headers, /Subject: \[TEST\] DALAYON retention records need review/);
      const boundary = headers.match(/Content-Type: multipart\/alternative; boundary="([^"]+)"/)?.[1];
      assert.ok(boundary);
      const [empty, plain, html, closing] = mimeBody.split(`--${boundary}`);
      assert.equal(empty, '');
      assert.equal(closing, '--\r\n');
      const decodePart = (part, contentType) => {
        const [partHeaders, encoded] = part.trim().split('\r\n\r\n');
        assert.ok(partHeaders.includes(`Content-Type: ${contentType}; charset=UTF-8`));
        assert.match(partHeaders, /Content-Transfer-Encoding: base64/);
        assert.ok(encoded.split('\r\n').every(line => line.length <= 76));
        return Buffer.from(encoded.replace(/\r\n/g, ''), 'base64').toString();
      };
      const rendered = formatRetentionSampleEmail(date, previewOrigin);
      assert.equal(decodePart(plain, 'text/plain'), rendered.text);
      assert.equal(decodePart(html, 'text/html'), rendered.html);
      assert.ok(rendered.text.includes(sampleReviewUrl));
      assert.ok(rendered.html.includes(`href="${sampleReviewUrl}"`));
      assert.match(rendered.html, /Review Records/);
      assert.match(rendered.html, /QA-newsletter-sample-01/);
      assert.doesNotMatch(rendered.html, /<img\b|<script\b/);
      return Response.json({ id: 'mock-sent' });
    };
    assert.equal(await sendRetentionSampleDigest('synthetic-id', date, AbortSignal.timeout(5_000), previewOrigin), 'sent');
    assert.equal(requests.length, 2);
    for (const origin of ['https://private-editor.example.invalid', previewOrigin + '.example.invalid', previewOrigin.replace('https:', 'http:')]) {
      assert.equal(await sendRetentionSampleDigest('synthetic-id', date, AbortSignal.timeout(5_000), origin), 'rejected');
    }
    assert.equal(await sendRetentionSampleDigest('invalid\r\nBcc:other@example.invalid', date, AbortSignal.timeout(5_000), previewOrigin), 'rejected');
    assert.equal(requests.length, 2);
    process.env.CONTEXT = 'branch-deploy';
    assert.equal(await sendRetentionSampleDigest('synthetic-id', date, AbortSignal.timeout(5_000), previewOrigin), 'rejected');
    assert.equal(requests.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

async function sampleEndpoint({ dev = false, staging = false } = {}) {
  return bundle('src/editor/privacy-retention-sample-api.ts', {
    define: { 'import.meta.env.DEV': String(dev), 'import.meta.env.PUBLIC_DALAYON_UPDATE_PREVIEW': staging ? '"1"' : 'undefined' },
    plugins: [{
      name: 'mock-sample-owner-and-service',
      setup(build) {
        build.onResolve({ filter: /^\.\/(cloud-preview-auth|privacy-retention-sample)$/ }, ({ path }) => ({ path, namespace: 'sample-api-test' }));
        build.onLoad({ filter: /.*/, namespace: 'sample-api-test' }, ({ path }) => ({ contents: path.endsWith('cloud-preview-auth') ? `
          export const previewCookie = '__Host-dalayon-editor';
          export async function getPreviewUser(token) {
            return token === 'Bearer owner' ? { id: 'owner-id', role: 'admin', verified: true }
              : token === 'Bearer admin' ? { id: 'other-id', role: 'admin', verified: true }
              : token === 'Bearer disabled' ? { id: 'owner-id', role: 'admin', verified: true, enabled: false } : undefined;
          }
        ` : `
          export async function getRetentionSampleStatus(origin) { globalThis.__retentionSampleTestCalls++; globalThis.__retentionSampleTestOrigins.push(origin); return { available: true, state: 'available' }; }
          export async function runRetentionSample(origin) { globalThis.__retentionSampleTestCalls++; globalThis.__retentionSampleTestOrigins.push(origin); return { outcome: 'claimed', status: { available: false, state: 'sent' } }; }
        ` }));
      },
    }],
  });
}

function context({ auth, qa = true, crossSite = false, method = 'GET', origin = true, siteOrigin = previewOrigin, body = '{}' } = {}) {
  const url = new URL(siteOrigin + '/_cms/privacy-retention/automation/sample' + (qa ? '?qa=1' : ''));
  const request = new Request(url, { method, headers: {
    ...(crossSite && { 'Sec-Fetch-Site': 'cross-site' }),
    ...(method === 'POST' && { 'Content-Type': 'application/json', Origin: origin ? url.origin : 'https://other.example.invalid' }),
  }, ...(method === 'POST' && { body }) });
  return { url, request, cookies: { get: () => auth ? { value: auth } : undefined } };
}

test('sample endpoint requires hosted owner QA and rejects cross-origin or caller-supplied sample data', async () => {
  const env = { DALAYON_RETENTION_AUTOMATION_ENABLED: '1', CONTEXT: 'production', PUBLIC_DALAYON_UPDATE_PREVIEW: '0', NETLIFY_DEV: 'false', TINA_FOLDER_OWNER_ID: 'owner-id' };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  try {
    Object.assign(process.env, env);
    globalThis.__retentionSampleTestCalls = 0;
    globalThis.__retentionSampleTestOrigins = [];
    const hosted = await sampleEndpoint();
    for (const method of ['GET', 'POST']) {
      assert.equal((await hosted[method](context({ method }))).status, 401);
      assert.equal((await hosted[method](context({ method, auth: 'admin' }))).status, 403);
      assert.equal((await hosted[method](context({ method, auth: 'disabled' }))).status, 401);
      assert.equal((await hosted[method](context({ method, auth: 'owner', qa: false }))).status, 403);
      assert.equal((await hosted[method](context({ method, auth: 'owner', crossSite: true }))).status, 403);
      for (const siteOrigin of ['https://private-editor.example.invalid', 'https://cms-updates--dalayon-website-continuum.netlify.app', previewOrigin + '.example.invalid']) {
        assert.equal((await hosted[method](context({ method, auth: 'owner', siteOrigin }))).status, 403);
      }
    }
    assert.equal((await hosted.POST(context({ method: 'POST', auth: 'owner', origin: false }))).status, 403);
    assert.equal((await hosted.POST(context({ method: 'POST', auth: 'owner', body: '{"recipient":"other@example.invalid"}' }))).status, 400);
    const staging = await sampleEndpoint({ staging: true });
    const dev = await sampleEndpoint({ dev: true });
    for (const isolated of [staging, dev]) {
      assert.equal((await isolated.GET(context({ auth: 'owner' }))).status, 403);
      assert.equal((await isolated.POST(context({ method: 'POST', auth: 'owner' }))).status, 403);
    }
    process.env.DALAYON_RETENTION_AUTOMATION_ENABLED = '0';
    assert.equal((await hosted.GET(context({ auth: 'owner' }))).status, 403);
    process.env.DALAYON_RETENTION_AUTOMATION_ENABLED = '1';
    assert.equal(globalThis.__retentionSampleTestCalls, 0);
    const get = await hosted.GET(context({ auth: 'owner' }));
    assert.equal(get.status, 200);
    assert.match(get.headers.get('cache-control'), /no-store/);
    assert.deepEqual(await get.json(), { available: true, state: 'available' });
    const post = await hosted.POST(context({ auth: 'owner', method: 'POST' }));
    assert.equal(post.status, 200);
    assert.deepEqual(await post.json(), { available: false, state: 'sent' });
    assert.equal(globalThis.__retentionSampleTestCalls, 2);
    assert.deepEqual(globalThis.__retentionSampleTestOrigins, [previewOrigin, previewOrigin]);
  } finally {
    delete globalThis.__retentionSampleTestCalls;
    delete globalThis.__retentionSampleTestOrigins;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});
