import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { checkPayload, securityCheckReport } from './publish-security-audit.mjs';

async function bundle(entry, mock = false) {
  const result = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'esm',
    ...(mock ? { plugins: [{ name: 'no-real-monitor-providers', setup(build) {
      build.onResolve({ filter: /^@netlify\/blobs$/ }, () => ({ path: 'blobs', namespace: 'monitor-fixture' }));
      build.onResolve({ filter: /netlify\/lib\/owner-notification\.mjs$/ }, () => ({ path: 'mail', namespace: 'monitor-fixture' }));
      build.onLoad({ filter: /.*/, namespace: 'monitor-fixture' }, ({ path }) => ({ contents: path === 'blobs'
        ? 'export function getStore() { throw new Error("Actual store not permitted in tests"); }'
        : 'export const publishedProduction = (context, flag) => process.env[flag] === "1" && context?.deploy?.context === "production" && context.deploy.published === true; export function sendOwnerNotification() { throw new Error("Actual mail not permitted in tests"); }' }));
    } }] } : {}),
  });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
}

const { getSystemUpdateAttention } = await bundle('src/lib/system-update-monitor.ts');
const { loadSystemUpdateSecurityAudit, runSystemUpdateMonitorWithDependencies, renderSystemUpdateEmail } = await bundle('src/editor/system-update-monitor.ts', true);
const sha = 'a'.repeat(40);
const runId = 42;
const runAttempt = 1;
const checkedAt = new Date().toISOString();
const security = { state: 'blocked', sha, checkedAt, exception: 'active', production: 1, accepted: 1, blocking: 0, other: 0,
  findings: [{ category: 'production', name: 'example-package', severity: 'critical' }, { category: 'accepted', name: 'zod', severity: 'high' }] };

function status(overrides = {}) {
  return { checkedAt,
    packages: [{ name: 'tinacms', kind: 'Direct', state: 'available', installed: ['3.0.0'], latest: '4.0.0' }],
    v4: { state: 'available', releases: [{ name: 'tinacms', version: '4.0.0' }] },
    openRequests: [{ number: 12, sha, title: 'Version update', state: 'open', stageEligible: false, requiresMigrationReview: true, qa: { state: 'passed' }, migrationReason: 'Review major update' }],
    githubState: 'available', staging: { state: 'available', mainFreshness: 'current', qa: { state: 'passed' } }, batch: { state: 'not-run' },
    ...overrides,
  };
}

test('current review signals include v4 once, candidates, and urgent security without re-counting accepted risk', () => {
  const queue = getSystemUpdateAttention(status(), security);
  assert.equal(queue.count, 3);
  assert.equal(queue.incomplete, false);
  assert.equal(queue.items.find(item => item.href === '#request-12').state, 'review');
  assert.equal(queue.items.find(item => item.href === '#request-12').detail, 'Review major update');
  assert.ok(queue.items.every(item => !item.label.includes('zod')));
  assert.equal(getSystemUpdateAttention(undefined, { state: 'unverified' }).count, null);
  assert.equal(getSystemUpdateAttention(status(), { state: 'unverified' }).incomplete, true);
});

function rawAudit(passed = false) {
  return { checkedAt, passed,
    production: { findings: passed ? [] : [{ name: 'example-package', severity: 'critical' }] },
    development: { accepted: [{ name: 'zod', severity: 'high' }], blocking: [], other: [] },
    exception: { id: 'GHSA-mrhx-c7xc-m3w5', status: 'active' },
  };
}

test('trusted workflow serializes comprehensive sanitized exact-SHA audit data', () => {
  const report = securityCheckReport(rawAudit(), { sha, runId, runAttempt });
  const check = checkPayload(report);
  assert.equal(check.conclusion, 'failure');
  assert.equal(check.head_sha, sha);
  assert.equal(JSON.parse(check.output.text).findings.length, 2);
  assert.equal(securityCheckReport(undefined, { sha, runId, runAttempt }).state, 'unverified');
  assert.equal(securityCheckReport({ ...rawAudit(), passed: true }, { sha, runId, runAttempt }).state, 'unverified');
});

function auditFetcher({ app = 'github-actions', runSha = sha, checkSha = sha, runEvent = 'push', path = '.github/workflows/security-advisory-monitor.yml', stale = false } = {}) {
  const report = securityCheckReport(stale ? { ...rawAudit(), checkedAt: new Date(Date.now() - 4 * 24 * 60 * 60_000).toISOString() } : rawAudit(), { sha, runId, runAttempt });
  const check = checkPayload(report);
  const repository = { full_name: 'dalayonwebsite-continuum/company-portfolio' };
  return async input => {
    const url = String(input);
    if (url.includes('/branches/main')) return Response.json({ name: 'main', commit: { sha } });
    if (url.includes('/check-runs?')) return Response.json({ check_runs: [{ ...check, id: 50, app: { slug: app }, head_sha: checkSha }] });
    if (url.includes('/actions/runs/42/attempts/1')) return Response.json({ id: runId, run_attempt: runAttempt,
      head_branch: 'main', head_sha: runSha, name: 'Security Advisory Monitor', path, status: 'completed', conclusion: 'failure',
      head_repository: repository, repository, event: runEvent });
    throw new Error('unexpected request');
  };
}

test('security data requires an exact trusted GitHub check and immutable matching main workflow run', async () => {
  const audit = await loadSystemUpdateSecurityAudit(sha, auditFetcher());
  assert.equal(audit.state, 'blocked');
  assert.equal(audit.production, 1);
  assert.equal(audit.accepted, 1);
  assert.equal(audit.findings[0].severity, 'critical');
  assert.equal(audit.sha, sha);
  assert.deepEqual(audit, await loadSystemUpdateSecurityAudit(undefined, auditFetcher()));
  for (const options of [{ app: 'unknown-app' }, { checkSha: 'b'.repeat(40) }, { runSha: 'b'.repeat(40) }, { runEvent: 'pull_request' }, { path: '.github/workflows/other.yml' }, { stale: true }]) {
    assert.equal((await loadSystemUpdateSecurityAudit(sha, auditFetcher(options))).state, 'unverified');
  }
  assert.equal((await loadSystemUpdateSecurityAudit(sha, async () => new Response(null, { status: 404 }))).state, 'unverified');
});

function fixture() {
  let ledger;
  let version = 0;
  let candidate = status();
  let outcome = 'sent';
  let sends = [];
  let reads = 0;
  const deps = {
    clock: () => new Date(checkedAt),
    scan: async () => { reads++; return candidate; }, audit: async () => security,
    read: async () => ledger && { ledger: structuredClone(ledger), etag: String(version) },
    write: async (data, etag) => {
      if (ledger ? etag !== String(version) : etag !== undefined) return { modified: false };
      ledger = structuredClone(data);
      return { modified: true, etag: String(++version) };
    },
    send: async (key, body) => { sends.push({ key, body }); return outcome; },
  };
  return { deps, get ledger() { return ledger; }, get reads() { return reads; }, get sends() { return sends; },
    fail(value) { outcome = value; }, change(value) { candidate = value; } };
}

test('disabled monitoring never opens providers or sends; durable keys prevent repeated delivery', async () => {
  const test = fixture();
  assert.equal(await runSystemUpdateMonitorWithDependencies(false, test.deps), 'disabled');
  assert.equal(test.reads, 0);
  assert.equal(await runSystemUpdateMonitorWithDependencies(true, test.deps), 'sent');
  assert.equal(test.ledger.keys.length, 3);
  assert.equal(test.ledger.history.length, 1);
  assert.equal(test.ledger.security.production, 1);
  assert.match(test.sends[0].body.html, /Review System Updates/);
  assert.match(test.sends[0].body.html, /admin\/index\.html#\/~\/_cms\/system-updates/);
  assert.equal(await runSystemUpdateMonitorWithDependencies(true, test.deps), 'not-needed');
  assert.equal(test.sends.length, 1);
  assert.equal(test.ledger.history.length, 2);
  assert.equal(test.ledger.lastNotificationAt, checkedAt);
});

test('confirmed rejection can retry; ambiguous delivery preserves individual claims across new signals', async () => {
  const rejected = fixture();
  rejected.fail('rejected');
  assert.equal(await runSystemUpdateMonitorWithDependencies(true, rejected.deps), 'failed');
  assert.equal(rejected.ledger.keys.length, 0);
  rejected.fail('sent');
  assert.equal(await runSystemUpdateMonitorWithDependencies(true, rejected.deps), 'sent');
  const uncertain = fixture();
  uncertain.fail('unknown');
  assert.equal(await runSystemUpdateMonitorWithDependencies(true, uncertain.deps), 'unknown');
  assert.equal(uncertain.ledger.keys.length, 3);
  assert.equal(await runSystemUpdateMonitorWithDependencies(true, uncertain.deps), 'unknown');
  assert.equal(uncertain.sends.length, 1);
  uncertain.fail('sent');
  uncertain.change(status({ packages: [{ name: 'example-new', state: 'available', latest: '1.2.3' }] }));
  assert.equal(await runSystemUpdateMonitorWithDependencies(true, uncertain.deps), 'sent');
  assert.equal(uncertain.sends.length, 2);
  assert.match(uncertain.sends[1].body.text, /example-new/);
  assert.doesNotMatch(uncertain.sends[1].body.text, /tinacms 4\.0\.0 migration/);
});
