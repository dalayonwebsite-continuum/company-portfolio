import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { crc32, deflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';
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

const { loadAutomaticTypeScriptCandidate } = await bundle('src/editor/system-updates.ts');
const { getSystemUpdateAttention } = await bundle('src/lib/system-update-monitor.ts');
const { githubSystemUpdateReadFetcher } = await bundle('src/editor/system-update-read.ts');
const { readSecurityArtifactZip } = await bundle('src/editor/system-security-artifact.ts');
const { loadSystemUpdateSecurityAudit, runSystemUpdateMonitorWithDependencies } = await bundle('src/editor/system-update-monitor.ts', true);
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

test('full-stack release signals are grouped and avoid duplicate compiler and exact PR reviews', () => {
  const dependencies = [
    { name: 'astro', installed: '7.1.0', latest: '8.0.0', change: 'major', path: 'major', state: 'available' },
    { name: 'react', installed: '19.0.0', latest: '19.1.0', change: 'minor', path: 'batch', state: 'available' },
    { name: '@netlify/blobs', installed: '11.1.15', latest: '11.1.16', change: 'patch', path: 'batch', state: 'available' },
    { name: 'typescript', installed: '6.0.3', latest: '7.1.2', change: 'major', path: 'typescript', state: 'available' },
    { name: 'tinacms', installed: '3.15.4', latest: '4.0.0', change: 'major', path: 'tina', state: 'available' },
  ];
  const technologyStack = { dependencies, incomplete: false, node: { state: 'available', configured: ['Netlify build: 22'], latest: '24.10.0' },
    actions: [{ name: 'actions/checkout', state: 'available', latest: '7.1.0' }] };
  const currentMain = 'b'.repeat(40);
  const openRequests = [{ title: 'Bump astro from 7.1.0 to 8.0.0', number: 12, sha, state: 'open', candidateType: 'technology-major', migrationEligible: true, qa: { state: 'passed' },
    dependencyScopeState: 'verified', dependencyScope: { baseSha: currentMain, changes: [{ name: 'astro', from: '7.1.0', to: '8.0.0' }] } }];
  const queue = getSystemUpdateAttention(status({ technologyStack, openRequests, currentMain }), security);
  assert.equal(queue.items.filter(item => item.href === '#technology-stack-title').length, 3);
  assert.equal(queue.items.find(item => item.key.startsWith('stack:batch:')).label, '2 stable npm updates to review');
  assert.ok(!queue.items.some(item => item.key.startsWith('stack:major:')));
  assert.equal(queue.items.find(item => item.href === '#request-12').state, 'ready');
  assert.equal(queue.items.filter(item => item.key.startsWith('v4:')).length, 1);
  assert.equal(getSystemUpdateAttention(status({ technologyStack: { ...technologyStack, incomplete: true } }), security).incomplete, true);
});

test('partial or stale grouped requests cannot hide newer or uncovered package releases', () => {
  const currentMain = 'b'.repeat(40);
  const technologyStack = { dependencies: [
    { name: '@fontsource-variable/inter', latest: '6.0.1', state: 'available', path: 'major' },
    { name: '@fontsource-variable/lora', latest: '6.0.0', state: 'available', path: 'major' },
    { name: '@fontsource-variable/roboto', latest: '6.0.1', state: 'available', path: 'major' },
  ], node: { state: 'current', configured: [] }, actions: [], incomplete: false };
  const request = { number: 12, sha, state: 'open', title: 'Bump fontsource-major group', candidateType: 'technology-major', dependencyScopeState: 'verified',
    dependencyScope: { baseSha: currentMain, changes: [{ name: '@fontsource-variable/inter', from: '5.3.2', to: '6.0.0' }, { name: '@fontsource-variable/lora', from: '5.3.1', to: '6.0.0' }] } };
  const value = status({ currentMain, technologyStack, packages: [], v4: { state: 'not-released' }, openRequests: [request] });
  const covered = getSystemUpdateAttention(value, security).items.find(item => item.key.startsWith('stack:major:'));
  assert.equal(covered.label, '2 stable npm major upgrades to review');
  assert.doesNotMatch(covered.key, /lora/);
  for (const requestWithoutExactScope of [{ ...request, dependencyScopeState: 'unverified' }, { ...request, dependencyScope: { ...request.dependencyScope, baseSha: 'c'.repeat(40) } }]) {
    assert.equal(getSystemUpdateAttention({ ...value, openRequests: [requestWithoutExactScope] }, security).items.find(item => item.key.startsWith('stack:major:')).label, '3 stable npm major upgrades to review');
  }
});

test('the pending TypeScript compatibility signal alerts again when a supported checker becomes available', () => {
  const request = { number: 8, sha, title: 'Major TypeScript update', state: 'open', stageEligible: false, qa: { state: 'failed' },
    reviewReason: 'Major dependency update requires separate review.' };
  const current = status({ packages: [], v4: { state: 'not-released' }, openRequests: [{ ...request,
    compatibility: { state: 'waiting', reason: 'Astro checker excludes TypeScript 7.' } }] });
  const supported = { ...current, openRequests: [{ ...request, compatibility: { state: 'review', reason: 'A checker declares support. Rerun full QA.' } }] };
  const before = getSystemUpdateAttention(current);
  const after = getSystemUpdateAttention(supported);
  assert.equal(before.count, 1);
  assert.equal(after.count, 1);
  assert.equal(before.items[0].href, after.items[0].href);
  assert.notEqual(before.items[0].key, after.items[0].key);
  assert.match(before.items[0].detail, /excludes/);
  assert.match(after.items[0].detail, /Rerun full QA/);
  assert.equal(after.items[0].state, 'warning');
});

test('ecosystem revision changes keep TypeScript review grouped and also monitor when Dependabot has no request', () => {
  const request = { number: 8, sha, title: 'TypeScript 7', state: 'open', stageEligible: false, typescriptTarget: '7.1.2', qa: { state: 'failed' },
    compatibility: { state: 'waiting', reason: 'Dependency toolchain waiting.' } };
  const compiler = { installed: '6.0.3', target: '7.1.2', state: 'waiting', revision: 'before', guidance: 'Review coordinated dependency support.', incomplete: false };
  const base = status({ packages: [], v4: { state: 'not-released' }, typescriptMigration: compiler, openRequests: [request] });
  const first = getSystemUpdateAttention(base);
  const changed = getSystemUpdateAttention({ ...base, typescriptMigration: { ...compiler, revision: 'after' } });
  assert.equal(first.count, 1);
  assert.equal(changed.count, 1);
  assert.notEqual(first.items[0].key, changed.items[0].key);
  const migration = { ...request, number: 12, sha: '4'.repeat(40), candidateType: 'typescript-7', migrationEligible: true, qa: { state: 'passed' } };
  const grouped = getSystemUpdateAttention({ ...base, openRequests: [request, migration] });
  assert.equal(grouped.count, 1);
  assert.equal(grouped.items[0].href, '#request-12');
  assert.equal(grouped.items[0].state, 'ready');
  const without = getSystemUpdateAttention({ ...base, openRequests: [] });
  assert.equal(without.count, 1);
  assert.equal(without.items[0].href, '#typescript-migration-title');
  assert.equal(getSystemUpdateAttention({ ...base, typescriptMigration: { ...compiler, installed: '7.1.2' }, openRequests: [] }).count, 0);
});

test('an exact passing combined batch replaces only its included compatible requests in the review count', () => {
  const main = 'b'.repeat(40);
  const candidate = 'c'.repeat(40);
  const staged = 'd'.repeat(40);
  const second = 'e'.repeat(40);
  const requests = [
    { number: 6, sha, title: 'Compatible dependency update', state: 'open', stageEligible: true, qa: { state: 'passed' } },
    { number: 7, sha: second, title: 'Compatible dependency update', state: 'open', stageEligible: true, qa: { state: 'passed' } },
    { number: 8, sha, title: 'Major TypeScript update', state: 'open', stageEligible: false, reviewReason: 'Major dependency update requires separate review.', qa: { state: 'passed' } },
  ];
  const batch = { state: 'ready', sha: candidate, qa: { state: 'passed' }, report: {
    mainSha: main, included: requests.slice(0, 2), excluded: [requests[2]], blocked: [],
  } };
  const acceptedOnly = { ...security, state: 'passed', production: 0, findings: security.findings.filter(finding => finding.category === 'accepted') };
  const base = status({ currentMain: main, packages: [], v4: { state: 'not-released', releases: [] }, openRequests: requests,
    staging: { state: 'available', sha: staged, mainSha: main, mainFreshness: 'behind', qa: { state: 'passed' } }, batch });
  const queue = getSystemUpdateAttention(base, acceptedOnly);
  assert.equal(queue.count, 2);
  assert.deepEqual(queue.items.map(item => item.href), ['#request-8', '#batch-title']);
  assert.equal(queue.items[0].state, 'review');
  assert.equal(queue.items[1].state, 'ready');
  for (const [qa, preview, state] of [[{ state: 'running' }, 'unverified', 'warning'], [{ state: 'passed' }, 'verified', 'ready']]) {
    const promoted = getSystemUpdateAttention({ ...base, batch: { ...batch, state: 'staged' }, staging: { ...base.staging, mainFreshness: 'current', qa, preview } }, acceptedOnly);
    assert.equal(promoted.count, 2);
    assert.deepEqual(promoted.items.map(item => item.href), ['#request-8', '#staging-title']);
    assert.equal(promoted.items[1].state, state);
  }
  const changed = getSystemUpdateAttention({ ...base, openRequests: [requests[0], { ...requests[1], sha: 'f'.repeat(40) }, requests[2]] }, acceptedOnly);
  assert.equal(changed.count, 3);
  assert.ok(changed.items.some(item => item.href === '#request-7'));
  const older = getSystemUpdateAttention({ ...base, currentMain: '1'.repeat(40) }, acceptedOnly);
  assert.equal(older.incomplete, true);
  assert.deepEqual(older.items.slice(0, 3).map(item => item.href), ['#request-6', '#request-7', '#request-8']);
});

test('a verified dependency-only batch consolidates package attention into owner approval', () => {
  const main = 'b'.repeat(40), candidate = 'c'.repeat(40);
  const pkg = { name: '@tinacms/graphql', kind: 'Transitive', state: 'available', installed: ['4.1.2'], latest: '4.2.0', maintenanceEligible: true };
  const report = { mainSha: main, included: [], blocked: [], excluded: [], maintenanceMode: 'all',
    prepared: [{ name: pkg.name, from: pkg.installed[0], to: pkg.latest, kind: 'transitive' }] };
  const acceptedOnly = { ...security, state: 'passed', production: 0, findings: security.findings.filter(finding => finding.category === 'accepted') };
  const base = status({ currentMain: main, packages: [pkg], v4: { state: 'not-released', releases: [] }, openRequests: [],
    batch: { state: 'ready', sha: candidate, qa: { state: 'passed' }, report } });
  const queue = getSystemUpdateAttention(base, acceptedOnly);
  assert.deepEqual(queue.items.map(item => item.href), ['#batch-title']);
  assert.equal(queue.items[0].state, 'ready');
  const changed = getSystemUpdateAttention({ ...base, currentMain: 'd'.repeat(40) }, acceptedOnly);
  assert.ok(changed.items.some(item => item.label.includes(pkg.name)));
  assert.equal(changed.items.find(item => item.href === '#batch-title').state, 'warning');
});

test('applied private staging does not prompt another review but genuine new requests and stale batches remain visible', () => {
  const request = { number: 8, sha, title: 'Major TypeScript update', state: 'open', stageEligible: false, reviewReason: 'Major dependency update requires separate review.' };
  const acceptedOnly = { ...security, state: 'passed', production: 0, findings: security.findings.filter(finding => finding.category === 'accepted') };
  const staged = { state: 'available', sha, mainFreshness: 'behind', qa: { state: 'passed' }, appliedRelease: { sha: 'b'.repeat(40) } };
  const current = status({ packages: [], v4: { state: 'not-released' }, openRequests: [request], staging: staged, batch: { state: 'released' } });
  assert.deepEqual(getSystemUpdateAttention(current, acceptedOnly).items.map(item => item.href), ['#request-8']);
  const fresh = { ...current, batch: { state: 'stale' }, openRequests: [...current.openRequests, { ...request, number: 9, title: 'New update' }] };
  assert.deepEqual(getSystemUpdateAttention(fresh, acceptedOnly).items.map(item => item.href), ['#request-8', '#request-9', '#batch-title']);
});

test('GitHub read credential is isolated to the exact HTTPS repository and only safe read methods', async () => {
  const calls = [];
  const fake = async (input, init) => {
    calls.push({ url: String(input), headers: new Headers(init?.headers), method: init?.method ?? 'GET', redirect: init?.redirect });
    return Response.json({ ok: true });
  };
  const token = 'fixture-repository-credential';
  const reader = githubSystemUpdateReadFetcher(fake, { DALAYON_SYSTEM_UPDATE_ACTIONS_TOKEN: token });
  const base = 'https://api.github.com/repos/dalayonwebsite-continuum/company-portfolio';
  await reader(`${base}/branches/main`);
  await reader(new URL(`${base}/actions/runs/42/attempts/1`), { method: 'HEAD' });
  const destinations = [
    `${base}-untrusted/branches/main`, 'https://api.github.com/repos/other/company-portfolio/actions/runs',
    `http://api.github.com/repos/dalayonwebsite-continuum/company-portfolio/branches/main`,
    `https://api.github.com.evil.invalid/repos/dalayonwebsite-continuum/company-portfolio/branches/main`,
    'https://registry.npmjs.org/tinacms/latest', `${base}/%2e%2e%2fother/branches/main`,
    'https://user@api.github.com/repos/dalayonwebsite-continuum/company-portfolio/branches/main',
  ];
  for (const destination of destinations) await reader(destination, { headers: { Authorization: `Bearer ${token}` } });
  await reader(`${base}/actions/runs`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  for (const call of calls.slice(0, 2)) {
    assert.equal(call.headers.get('authorization'), `Bearer ${token}`);
    assert.equal(call.headers.get('x-github-api-version'), '2022-11-28');
    assert.equal(call.redirect, 'error');
  }
  for (const call of calls.slice(2)) assert.equal(call.headers.get('authorization'), null);
  const credentialFree = githubSystemUpdateReadFetcher(fake, {});
  await credentialFree(`${base}/branches/main`);
  assert.equal(calls.at(-1).headers.get('authorization'), null);
});

test('restricted exact repo reads retry publicly without carrying credentials or permitting redirects', async () => {
  const path = 'https://api.github.com/repos/dalayonwebsite-continuum/company-portfolio/commits/main/check-runs';
  for (const restricted of [401, 403, 404, 429]) {
    const calls = [];
    const fake = async (input, init) => {
      calls.push({ input, auth: new Headers(init?.headers).get('authorization'), redirect: init?.redirect });
      return calls.length === 1 ? new Response(null, { status: restricted }) : Response.json({ ok: true });
    };
    const reader = githubSystemUpdateReadFetcher(fake, { DALAYON_SYSTEM_UPDATE_ACTIONS_TOKEN: 'test-token' });
    const response = await reader(path);
    assert.equal(calls[0].auth, 'Bearer test-token');
    if (restricted === 429) {
      assert.equal(response.status, 429);
      assert.equal(calls.length, 1);
    } else {
      assert.equal(response.status, 200);
      assert.deepEqual(calls[1], { input: path, auth: null, redirect: 'error' });
    }
  }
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
  assert.deepEqual(audit, await loadSystemUpdateSecurityAudit(sha, auditFetcher({ path: '.github/workflows/security-advisory-monitor.yml@refs/heads/main' })));
  for (const options of [{ app: 'unknown-app' }, { checkSha: 'b'.repeat(40) }, { runSha: 'b'.repeat(40) }, { runEvent: 'pull_request' }, { path: '.github/workflows/other.yml' }, { stale: true }]) {
    assert.equal((await loadSystemUpdateSecurityAudit(sha, auditFetcher(options))).state, 'unverified');
  }
  assert.equal((await loadSystemUpdateSecurityAudit(sha, async () => new Response(null, { status: 404 }))).state, 'unverified');
});

test('the default audit loader attaches the configured server credential and retries unverified cache entries after thirty seconds', async () => {
  const previousFetch = globalThis.fetch;
  const previousToken = process.env.DALAYON_SYSTEM_UPDATE_ACTIONS_TOKEN;
  const originalNow = Date.now;
  const calls = [];
  const transientSha = '9'.repeat(40);
  let clock = originalNow();
  try {
    process.env.DALAYON_SYSTEM_UPDATE_ACTIONS_TOKEN = 'fixture-audit-token';
    globalThis.fetch = async (input, init) => {
      calls.push({ url: String(input), auth: new Headers(init?.headers).get('authorization') });
      if (String(input).includes(transientSha)) return new Response(null, { status: 404 });
      return auditFetcher()(input);
    };
    const actual = await loadSystemUpdateSecurityAudit(sha);
    assert.equal(actual.state, 'blocked');
    assert.equal(calls.length, 3);
    assert.ok(calls.every(call => call.auth === 'Bearer fixture-audit-token'));
    Date.now = () => clock;
    assert.equal((await loadSystemUpdateSecurityAudit(transientSha)).state, 'unverified');
    const afterFirst = calls.length;
    assert.equal(afterFirst, 7);
    assert.deepEqual(calls.slice(3).map(call => call.auth), ['Bearer fixture-audit-token', null, 'Bearer fixture-audit-token', null]);
    clock += 10_000;
    await loadSystemUpdateSecurityAudit(transientSha);
    assert.equal(calls.length, afterFirst);
    clock += 21_000;
    await loadSystemUpdateSecurityAudit(transientSha);
    assert.equal(calls.length, afterFirst + 4);
    assert.ok(calls.every(call => call.url.startsWith('https://api.github.com/repos/dalayonwebsite-continuum/company-portfolio/')));
  } finally {
    globalThis.fetch = previousFetch;
    Date.now = originalNow;
    if (previousToken === undefined) delete process.env.DALAYON_SYSTEM_UPDATE_ACTIONS_TOKEN;
    else process.env.DALAYON_SYSTEM_UPDATE_ACTIONS_TOKEN = previousToken;
  }
});

function zipFixture(text, { name = 'security-audit-v1.json', descriptor = true, method = 8 } = {}) {
  const file = Buffer.from(name);
  const raw = Buffer.from(text, 'utf8');
  const compressed = method === 8 ? deflateRawSync(raw) : raw;
  const checksum = crc32(raw);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(descriptor ? 8 : 0, 6);
  local.writeUInt16LE(method, 8);
  local.writeUInt16LE(file.length, 26);
  const sizes = Buffer.alloc(descriptor ? 16 : 0);
  if (descriptor) {
    sizes.writeUInt32LE(0x08074b50, 0);
    sizes.writeUInt32LE(checksum, 4);
    sizes.writeUInt32LE(compressed.length, 8);
    sizes.writeUInt32LE(raw.length, 12);
  } else {
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
  }
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(descriptor ? 8 : 0, 8);
  central.writeUInt16LE(method, 10);
  central.writeUInt32LE(checksum, 16);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(raw.length, 24);
  central.writeUInt16LE(file.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + file.length, 12);
  end.writeUInt32LE(local.length + file.length + compressed.length + sizes.length, 16);
  return Buffer.concat([local, file, compressed, sizes, central, file, end]);
}

test('archive decoder permits one bounded JSON entry and rejects paths, CRC changes, malformed archives and inflated bombs', () => {
  const text = '{"version":1}';
  for (const method of [0, 8]) for (const descriptor of [true, false]) {
    assert.equal(readSecurityArtifactZip(zipFixture(text, { method, descriptor })), text);
  }
  assert.equal(readSecurityArtifactZip(zipFixture(text, { name: '../security-audit-v1.json' })), undefined);
  assert.equal(readSecurityArtifactZip(zipFixture('a'.repeat(55_001))), undefined);
  const corrupt = zipFixture(text, { descriptor: false, method: 0 });
  corrupt[30 + 'security-audit-v1.json'.length] ^= 1;
  assert.equal(readSecurityArtifactZip(corrupt), undefined);
  const multiple = zipFixture(text);
  multiple.writeUInt16LE(2, multiple.length - 12);
  assert.equal(readSecurityArtifactZip(multiple), undefined);
  assert.equal(readSecurityArtifactZip(zipFixture(text).subarray(0, 50)), undefined);
});

function artifactFetcher({ candidate = '8'.repeat(40), runState = 'completed', reportAttempt = 2, artifactName = 'dalayon-security-audit-v1-2', artifactHead,
  expired = false, badDigest = false, corruptArchive = false, redirectHost = 'productionresultssa15.blob.core.windows.net' } = {}, calls = []) {
  const monitorId = 84;
  const attempt = 2;
  const artifactId = 7;
  const repo = 'https://api.github.com/repos/dalayonwebsite-continuum/company-portfolio';
  const repository = { full_name: 'dalayonwebsite-continuum/company-portfolio' };
  const run = { id: monitorId, run_attempt: attempt, head_branch: 'main', head_sha: candidate, repository, head_repository: repository, event: 'push',
    name: 'Security Advisory Monitor', path: '.github/workflows/security-advisory-monitor.yml', status: runState, conclusion: 'success' };
  const report = securityCheckReport(rawAudit(true), { sha: candidate, runId: monitorId, runAttempt: reportAttempt });
  const archive = corruptArchive ? Buffer.from('not a zip') : zipFixture(JSON.stringify(report));
  const digest = `sha256:${badDigest ? '0'.repeat(64) : createHash('sha256').update(archive).digest('hex')}`;
  const signed = `https://${redirectHost}/actions-results/test/artifact.zip?sig=fixture-signed-value&se=2026-12-31`;
  return async (input, init) => {
    const url = String(input);
    calls.push({ url, auth: new Headers(init?.headers).get('Authorization'), redirect: init?.redirect, credentials: init?.credentials });
    if (url.startsWith(`${repo}/actions/workflows/security-advisory-monitor.yml/runs?`)) return Response.json({ total_count: 1, workflow_runs: [run] });
    if (url.startsWith(`${repo}/actions/runs/${monitorId}/artifacts?`)) return Response.json({ total_count: 1, artifacts: [{ id: artifactId,
      name: artifactName, size_in_bytes: archive.length, expired, digest, archive_download_url: `${repo}/actions/artifacts/${artifactId}/zip`,
      workflow_run: { id: monitorId, head_sha: artifactHead ?? candidate, head_branch: 'main' } }] });
    if (url === `${repo}/actions/artifacts/${artifactId}/zip`) return new Response(null, { status: 302, headers: { Location: signed } });
    if (url === signed) return new Response(archive);
    if (url.includes('/check-runs?')) return new Response(null, { status: 403 });
    return new Response(null, { status: 404 });
  };
}

test('Actions-only authenticated artifact fallback verifies the latest exact report without forwarding credentials to signed storage', async () => {
  const candidate = '8'.repeat(40);
  const calls = [];
  const previousFetch = globalThis.fetch;
  const previousToken = process.env.DALAYON_SYSTEM_UPDATE_ACTIONS_TOKEN;
  try {
    globalThis.fetch = artifactFetcher({ candidate }, calls);
    process.env.DALAYON_SYSTEM_UPDATE_ACTIONS_TOKEN = 'fixture-actions-only-token';
    const result = await loadSystemUpdateSecurityAudit(candidate);
    assert.equal(result.state, 'passed');
    assert.equal(result.sha, candidate);
    assert.equal(result.production, 0);
    assert.equal(result.accepted, 1);
    assert.equal(result.url, 'https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/84');
    assert.equal(calls.length, 4);
    assert.ok(calls.slice(0, 3).every(call => call.auth === 'Bearer fixture-actions-only-token'));
    assert.equal(calls[2].redirect, 'manual');
    assert.equal(calls[3].auth, null);
    assert.equal(calls[3].credentials, 'omit');
    assert.equal(calls[3].redirect, 'error');
    assert.doesNotMatch(JSON.stringify(result), /fixture-signed-value|fixture-actions-only-token/);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousToken === undefined) delete process.env.DALAYON_SYSTEM_UPDATE_ACTIONS_TOKEN;
    else process.env.DALAYON_SYSTEM_UPDATE_ACTIONS_TOKEN = previousToken;
  }
});

test('artifact reader fails closed for a wrong attempt, report SHA, name, expiry, digest, ZIP or unapproved redirect and newer in-progress run', async () => {
  for (const options of [{ reportAttempt: 1 }, { artifactHead: 'b'.repeat(40) }, { artifactName: 'dalayon-security-audit-v1-1' },
    { expired: true }, { badDigest: true }, { corruptArchive: true }, { redirectHost: 'unapproved.example.invalid' }, { runState: 'in_progress' }]) {
    const calls = [];
    const result = await loadSystemUpdateSecurityAudit('8'.repeat(40), artifactFetcher(options, calls));
    assert.equal(result.state, 'unverified', JSON.stringify(options));
    assert.ok(result.reason);
    assert.doesNotMatch(JSON.stringify(result), /fixture-signed-value/);
    assert.ok(calls.every(call => !call.url.startsWith('https://unapproved.example.invalid')));
    if (options.runState) assert.equal(calls.length, 1);
  }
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

test('provider service interruptions produce stable review notices without duplicate mail', async () => {
  const test = fixture();
  let providerReads = 0;
  test.deps.providers = async () => {
    providerReads++;
    return { checkedAt, providers: [{ name: 'Netlify', apiVersion: 'v1', serviceState: 'disrupted', connectionState: 'manual', detail: 'Provider service status', url: 'https://netlify.com/' }] };
  };
  assert.equal(await runSystemUpdateMonitorWithDependencies(false, test.deps), 'disabled');
  assert.equal(providerReads, 0);
  assert.equal(await runSystemUpdateMonitorWithDependencies(true, test.deps), 'sent');
  assert.match(test.sends[0].body.text, /Netlify reports a service interruption/);
  assert.equal(test.ledger.keys.length, 4);
  assert.equal(await runSystemUpdateMonitorWithDependencies(true, test.deps), 'not-needed');
  assert.equal(test.sends.length, 1);
  assert.equal(providerReads, 2);
});

test('a due temporary security exception is a distinct owner review without converting accepted findings into blocking advisories', () => {
  const result = getSystemUpdateAttention(status(), { ...security, reviewDueAt: '2020-01-01T00:00:00.000Z', reviewOverdue: true });
  assert.equal(result.items.filter(item => item.key.startsWith('exception:review-due')).length, 1);
  assert.ok(!result.items.some(item => item.label.includes('zod')));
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

test('automatic ready migration replaces the historical compiler request with one notification keyed to the exact candidate', () => {
  const compiler = { installed: '6.0.3', target: '7.1.2', state: 'review', revision: 'observed', guidance: 'Review.' };
  const candidate = { state: 'ready', sha, reason: 'Full QA passed.', qa: { state: 'passed' } };
  const request = { number: 8, sha, title: 'TypeScript 7', state: 'open', stageEligible: false, typescriptTarget: '7.1.2', qa: { state: 'failed' } };
  const base = status({ packages: [], v4: { state: 'not-released' }, typescriptMigration: compiler,
    automaticTypeScript: candidate, openRequests: [request] });
  const queue = getSystemUpdateAttention(base);
  assert.equal(queue.count, 1);
  assert.equal(queue.items[0].state, 'ready');
  assert.equal(queue.items[0].href, '#typescript-migration-title');
  assert.match(queue.items[0].key, new RegExp(sha));
  assert.equal(getSystemUpdateAttention({ ...base, openRequests: [] }).items[0].key, queue.items[0].key);
  assert.notEqual(getSystemUpdateAttention({ ...base, automaticTypeScript: { ...candidate, sha: 'c'.repeat(40) } }).items[0].key, queue.items[0].key);
  const stageSha = 'd'.repeat(40);
  const currentMain = 'e'.repeat(40);
  const staged = { ...base, currentMain, automaticTypeScript: { ...candidate, state: 'staged', stageSha },
    staging: { state: 'available', sha: stageSha, mainSha: currentMain, mainFreshness: 'current', preview: 'verified', qa: { state: 'passed' } } };
  const stageQueue = getSystemUpdateAttention(staged);
  assert.equal(stageQueue.count, 1);
  assert.equal(stageQueue.items[0].state, 'ready');
  assert.equal(getSystemUpdateAttention({ ...staged, staging: { ...staged.staging, sha: 'f'.repeat(40) } }).count, 2);
});

test('automatic migration dashboard requires the exact current candidate, artifact and every matching QA check', async () => {
  const main = 'b'.repeat(40);
  const prep = 'c'.repeat(40);
  const mainTree = 'd'.repeat(40);
  const candidateTree = 'e'.repeat(40);
  const revision = 'f'.repeat(64);
  const version = '7.1.2';
  const branch = 'cms-migration/typescript-7-' + version + '-' + main + '-auto-' + revision.slice(0, 16);
  const ecosystem = { state: 'review', target: version, revision, prepareAllowed: true, incomplete: true };
  const repository = { full_name: 'dalayonwebsite-continuum/company-portfolio' };
  const publication = { mainSha: main, version, branch, preparationSha: prep, runId: 700, runAttempt: 1, artifactDigest: '9'.repeat(64), observationRevision: revision };
  const preparation = { mode: 'automatic', mainSha: main, version, observationRevision: revision, runId: 700, runAttempt: 1 };
  const origin = { name: 'Automatic TypeScript 7 migration candidate', head_sha: main, head_branch: 'main', id: 700, run_attempt: 1,
    workflow_id: 701, event: 'workflow_run', head_repository: repository, status: 'completed', conclusion: 'success' };
  const tests = { id: 702, run_attempt: 1, workflow_id: 703, name: 'System Updates QA', event: 'workflow_dispatch',
    head_sha: sha, head_branch: branch, head_repository: repository, status: 'completed', conclusion: 'success', created_at: checkedAt };
  const steps = ['Verify checked-out revision', 'Install locked dependencies', 'Test the security policy', 'Test the staging policy',
    'Evaluate production and development advisories', 'Install Chromium for browser checks', 'Run isolated update compatibility tests'];
  const signed = 'https://productionresultssa15.blob.core.windows.net/actions-results/test/artifact.zip?sig=fixture';
  const result = data => ({ state: 'ok', data });
  const find = async (options = {}) => {
    const proof = { ...publication, headSha: options.artifactMismatch ? prep : sha };
    const archive = zipFixture(JSON.stringify(proof), { name: 'publication.json' });
    const digest = 'sha256:' + createHash('sha256').update(archive).digest('hex');
    const read = async input => {
      const path = new URL(input).pathname;
      if (path.endsWith('/branches/' + branch)) return options.noBranch ? { state: 'missing' } : result({ name: branch, commit: { sha } });
      if (path.endsWith('/actions/workflows/auto-typescript-7.yml')) return result({ id: 701, name: origin.name, path: '.github/workflows/auto-typescript-7.yml' });
      if (path.endsWith('/actions/workflows/auto-typescript-7.yml/runs')) return result({ total_count: 1, workflow_runs: [{ ...origin, ...options.origin }] });
      if (path.endsWith('/commits/' + sha)) return result({ sha, parents: [{ sha: prep }], commit: { tree: { sha: candidateTree },
        message: 'DALAYON_TYPESCRIPT7_AUTOMATIC_CANDIDATE_V1: ' + JSON.stringify(publication) } });
      if (path.endsWith('/commits/' + main)) return result({ sha: main, commit: { tree: { sha: mainTree } } });
      if (path.includes('/compare/')) return result({ status: 'ahead', behind_by: 0, total_commits: 2,
        base_commit: { sha: main }, merge_base_commit: { sha: main }, commits: [
          { sha: prep, parents: [{ sha: main }], commit: { tree: { sha: mainTree },
            message: 'DALAYON_TYPESCRIPT7_PREPARATION_V1: ' + JSON.stringify(preparation) } }, { sha }
        ], files: ['package.json', 'package-lock.json', ...(options.protectedPath ? ['src/editor/SystemUpdatesApp.astro'] : [])].map(filename => ({ filename, status: 'modified' })) });
      if (path.endsWith('/contents/package.json')) {
        const file = Buffer.from(JSON.stringify({ devDependencies: { typescript: version } }));
        return result({ type: 'file', path: 'package.json', encoding: 'base64', size: file.length, content: file.toString('base64') });
      }
      if (path.endsWith('/actions/runs/700/attempts/1')) return result({ ...origin, ...options.origin });
      if (path.endsWith('/actions/runs/700/attempts/1/jobs')) return result({ jobs: [{ name: 'Publish guarded review branch',
        steps: ['Validate candidate artifact and publish guarded branch', 'Upload publication receipt'].map(name => ({ name, conclusion: options.failedPublication ? 'failure' : 'success' })) }] });
      if (path.endsWith('/actions/runs/700/artifacts')) return result({ total_count: 1, artifacts: [{ id: 704, name: 'typescript7-publication-700-1',
        digest, size_in_bytes: archive.length, expired: Boolean(options.expired),
        archive_download_url: 'https://api.github.com/repos/dalayonwebsite-continuum/company-portfolio/actions/artifacts/704/zip',
        workflow_run: { id: 700, head_sha: main, head_branch: 'main' } }] });
      if (path.endsWith('/actions/workflows/system-updates.yml')) return result({ id: 703, name: 'System Updates QA', path: '.github/workflows/system-updates.yml' });
      if (path.endsWith('/actions/workflows/system-updates.yml/runs')) return result({ total_count: 1, workflow_runs: [{ ...tests, ...options.qa }] });
      if (path.endsWith('/actions/runs/702/attempts/1/jobs')) return result({ jobs: [{ name: 'Compatibility and security', conclusion: 'success',
        steps: steps.map((name, index) => ({name, conclusion: options.missingStep && index === 6 ? 'skipped' : 'success'})) }] });
      throw Error('Unexpected fixture URL ' + input);
    };
    const fetcher = async (input, init) => {
      assert.equal(new Headers(init?.headers).has('Authorization'), false);
      if (String(input).endsWith('/actions/artifacts/704/zip')) return new Response(null, { status: 302, headers: { Location: signed } });
      assert.equal(input, signed);
      return new Response(archive);
    };
    return loadAutomaticTypeScriptCandidate(ecosystem, main, { state: 'missing' }, read, fetcher);
  };
  const ready = await find();
  assert.equal(ready.state, 'ready');
  assert.equal(ready.sha, sha);
  assert.match(ready.compareUrl, new RegExp(main + '\.\.\.' + sha));
  assert.equal((await find({ noBranch: true, origin: { status: 'in_progress' } })).state, 'preparing');
  assert.equal((await find({ noBranch: true, origin: { conclusion: 'failure' } })).state, 'failed');
  assert.equal((await find({ qa: { status: 'in_progress', conclusion: null } })).state, 'testing');
  assert.equal((await find({ qa: { conclusion: 'failure' } })).state, 'failed');
  assert.equal((await find({ failedPublication: true })).state, 'failed');
  for (const check of [{ expired: true }, { artifactMismatch: true }, { protectedPath: true }, { missingStep: true }]) {
    assert.equal((await find(check)).state, 'unverified');
  }
  const waiting = await loadAutomaticTypeScriptCandidate({ ...ecosystem, state: 'waiting', prepareAllowed: false }, main, { state: 'missing' }, async () => { throw Error('No candidate read while waiting'); });
  assert.equal(waiting.state, 'waiting');
});
