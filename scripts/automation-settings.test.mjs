import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

async function bundle(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'esm',
    plugins: [{ name: 'no-live-automation-storage', setup(builder) {
      builder.onResolve({ filter: /^@netlify\/blobs$/ }, () => ({ path: 'blobs', namespace: 'automation-fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'automation-fixture' }, () => ({ contents: 'export function getStore() { throw new Error("Actual automation storage is unavailable to fixtures."); }' }));
    } }] });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
}

const { parseAutomationRequest, readGitHubAutomationSettings, loadAutomationDashboard } = await bundle('src/editor/automation-settings.ts');
const { githubAutomationRun, aggregateAutomationRuns, loadAutomationProviderHistory } = await bundle('src/editor/automation-provider-history.ts');
const { automationDefinitions, nextDefaultAutomationRun } = await bundle('src/lib/automation-settings.ts');
const repository = 'dalayonwebsite-continuum/company-portfolio';
const revision = '12345678-1234-4123-8123-123456789abc';
const start = new Date(Math.floor(Date.now() / 60_000) * 60_000 + 86_400_000).toISOString();
const schedule = { enabled: true, startAt: start, frequency: 'daily' };
const toggle = { enabled: false, startAt: null, frequency: 'once' };
const payload = (featureId, setting, rev = 'default') => JSON.stringify({ action: 'save', featureId, setting, revision: rev });

test('owner automation requests whitelist schedules, toggles and exact revisions', () => {
  assert.deepEqual(parseAutomationRequest(payload('cloud-updates', schedule)), { action: 'save', featureId: 'cloud-updates', setting: schedule, revision: 'default' });
  assert.deepEqual(parseAutomationRequest(payload('cloud-completion-email', toggle)), { action: 'save', featureId: 'cloud-completion-email', setting: toggle, revision: 'default' });
  assert.deepEqual(parseAutomationRequest(payload('booking-notifications', toggle, null)), { action: 'save', featureId: 'booking-notifications', setting: toggle, revision: null });
  assert.ok(parseAutomationRequest(payload('gmail-sync', { ...schedule, frequency: 'custom', intervalMinutes: 1 }, revision)));
  assert.ok(parseAutomationRequest(JSON.stringify({ action: 'run', featureId: 'technology-review', revision })));
  for (const input of [payload('security-audit', toggle), payload('compatibility-qa', schedule), payload('dependabot', schedule),
    payload('newsletter-forwarding', toggle), payload('cloud-completion-email', schedule), payload('gmail-push', schedule),
    payload('technology-review', { ...schedule, frequency: 'custom', intervalMinutes: 1 }), payload('technology-review', schedule, 'stale'),
    JSON.stringify({ action: 'run', featureId: 'cloud-completion-email', revision }), JSON.stringify({ action: 'run', featureId: 'gmail-sync', revision }),
    JSON.stringify({ action: 'save', featureId: 'cloud-updates', setting: schedule, revision, arbitrary: true })]) assert.equal(parseAutomationRequest(input), undefined);
});

test('isolated editor inventory has no production data or executable controls', async () => {
  const dashboard = await loadAutomationDashboard(7, { live: false, canManage: true });
  assert.equal(dashboard.features.length, automationDefinitions.length);
  assert.equal(new Set(dashboard.features.map(feature => feature.id)).size, dashboard.features.length);
  assert.ok(dashboard.features.every(feature => !feature.canEdit && !feature.canRun));
  assert.deepEqual(dashboard.runs, []);
  assert.deepEqual(dashboard.daily, []);
  const definition = automationDefinitions.find(feature => feature.id === 'cloud-updates');
  assert.equal(nextDefaultAutomationRun(definition, Date.parse('2027-01-02T00:17:00Z')), '2027-01-02T00:47:00.000Z');
});

test('main Ready build authorizes only the owner to change settings without a runtime CONTEXT variable', async () => {
  const priorOwner = process.env.TINA_FOLDER_OWNER_ID, priorContext = process.env.CONTEXT;
  const origin = 'https://private-editor.example.invalid';
  async function endpoint(branch, context) {
    const result = await build({ entryPoints: ['src/editor/automation-settings-api.ts'], bundle: true, write: false, platform: 'node', format: 'esm',
      define: { 'import.meta.env.DEV': 'false', 'import.meta.env.PUBLIC_DALAYON_UPDATE_PREVIEW': 'undefined',
        '__DALAYON_SYSTEM_UPDATE_BUILD__': JSON.stringify({ branch, context, commit: 'a'.repeat(40) }) },
      plugins: [{ name: 'owner-ready-api-fixtures', setup(builder) {
        builder.onResolve({ filter: /^(\.\/(cloud-preview-auth|automation-settings)|@netlify\/blobs)$/ }, ({ path }) => ({ path, namespace: 'ready-fixture' }));
        builder.onLoad({ filter: /.*/, namespace: 'ready-fixture' }, ({ path }) => ({ contents: path.endsWith('cloud-preview-auth') ? `
          export const previewCookie = '__Host-dalayon-editor';
          export const getPreviewUser = async token => token === 'Bearer owner' ? { id: 'owner-id', role: 'admin' } : token === 'Bearer admin' ? { id: 'another-id', role: 'admin' } : undefined;
          export const isEditorProjectAdmin = user => user?.role === 'admin';` : path.endsWith('automation-settings') ? `
          export const loadAutomationDashboard = async (days, options) => ({ days, ...options });
          export const parseAutomationRequest = JSON.parse;
          export const requestAutomationChange = async (action, actor) => ({ accepted: actor === 'verified DALAYON owner' && action.action === 'save', pending: false });` :
          'export function getStore() { throw new Error("Real automation claims are unavailable to fixtures."); }' }));
      } }] });
    return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
  }
  const request = (method, credential, data) => {
    const url = new URL('/_cms/system-updates/automations?days=7', origin);
    return { request: new Request(url, { method, ...(data ? { body: data, headers: { origin, 'content-type': 'application/json' } } : {}) }),
      url, cookies: { get: () => ({ value: credential }) } };
  };
  try {
    process.env.TINA_FOLDER_OWNER_ID = 'owner-id';
    delete process.env.CONTEXT;
    const main = await endpoint('main', 'production');
    assert.deepEqual(await (await main.GET(request('GET', 'owner'))).json(), { days: 7, live: true, canManage: true });
    assert.deepEqual(await (await main.GET(request('GET', 'admin'))).json(), { days: 7, live: true, canManage: false });
    const save = payload('booking-notifications', toggle, null);
    assert.equal((await main.POST(request('POST', 'owner', save))).status, 200);
    assert.equal((await main.POST(request('POST', 'admin', save))).status, 403);
    const staging = await endpoint('cms-updates', 'branch-deploy');
    assert.deepEqual(await (await staging.GET(request('GET', 'owner'))).json(), { days: 7, live: false, canManage: false });
    assert.equal((await staging.POST(request('POST', 'owner', save))).status, 403);
  } finally {
    if (priorOwner === undefined) delete process.env.TINA_FOLDER_OWNER_ID; else process.env.TINA_FOLDER_OWNER_ID = priorOwner;
    if (priorContext === undefined) delete process.env.CONTEXT; else process.env.CONTEXT = priorContext;
  }
});

test('GitHub settings are read against the exact trusted branch commit and validated', async () => {
  const sha = 'a'.repeat(40);
  const now = new Date().toISOString();
  const state = { version: 1, settings: { 'cloud-updates': { ...schedule, updatedAt: now, revision },
    'cloud-completion-email': { ...toggle, updatedAt: now, revision } }, requests: [] };
  const requests = [];
  const fetcher = async target => {
    const url = new URL(target);
    requests.push(url);
    assert.equal(url.hostname, 'api.github.com');
    if (url.pathname.endsWith('/automation-control.yml')) return Response.json({ state: 'active' });
    if (url.pathname.includes('/git/ref/heads/')) return Response.json({ ref: 'refs/heads/cms-migration/automation-config', object: { sha } });
    assert.equal(url.searchParams.get('ref'), sha);
    return Response.json({ type: 'file', encoding: 'base64', content: Buffer.from(JSON.stringify(state)).toString('base64') });
  };
  const verified = await readGitHubAutomationSettings(fetcher);
  assert.equal(verified.available, true);
  assert.equal(verified.configured, true);
  assert.equal(verified.settings['cloud-completion-email'].enabled, false);
  assert.equal(requests.length, 3);
  state.settings['compatibility-qa'] = { ...schedule, updatedAt: now, revision };
  assert.equal((await readGitHubAutomationSettings(fetcher)).available, false);
});

const runAt = '2026-12-31T00:00:00.000Z';
function run(workflow, overrides = {}) {
  return { id: 11, run_attempt: 1, path: `.github/workflows/${workflow}`, head_repository: { full_name: repository },
    run_started_at: runAt, created_at: runAt, updated_at: '2026-12-31T00:01:00.000Z', status: 'completed',
    conclusion: 'success', event: 'workflow_dispatch', head_branch: 'main', display_title: `Automation run ${revision}`, ...overrides };
}

test('provider attempts are correlated to the managed request, with honest duplicate-free daily counts', () => {
  const row = githubAutomationRun('cloud-updates', 'owner-cloud-updates.yml', run('owner-cloud-updates.yml'));
  assert.equal(row.requestId, revision);
  assert.equal(row.outcome, 'success');
  assert.equal(row.durationMs, 60_000);
  assert.equal(githubAutomationRun('cloud-updates', 'owner-cloud-updates.yml', run('owner-cloud-updates.yml', { head_repository: { full_name: 'untrusted/repo' } })), undefined);
  const skipped = githubAutomationRun('cloud-updates', 'owner-cloud-updates.yml', run('owner-cloud-updates.yml', { id: 12, conclusion: 'skipped', event: 'schedule' }));
  assert.equal(skipped.outcome, 'skipped');
  assert.equal(skipped.requestId, undefined);
  const [daily] = aggregateAutomationRuns([row, row, { ...skipped, count: 0 }]);
  assert.equal(daily.success, 1);
  assert.equal(daily.skipped, 1);
  assert.equal(daily.workCount, 0);
  assert.equal(daily.workCountRuns, 1);
});

test('analytics distinguish actual failed QA, confirmed schedule skips and expected deploy preview skips', async () => {
  const sha = 'b'.repeat(40);
  const provider = async target => {
    const url = new URL(target);
    if (url.pathname.endsWith('/pulls')) return Response.json([{ number: 8, title: 'Bump typescript', state: 'open', created_at: runAt,
      user: { login: 'dependabot[bot]' }, head: { ref: 'dependabot/npm_and_yarn/typescript-7', sha, repo: { full_name: repository } } }]);
    if (url.pathname.endsWith('/status')) return Response.json({ statuses: [{ context: 'netlify/dalayon-website-continuum/deploy-preview',
      state: 'success', description: 'Deploy preview skipped', created_at: runAt }] });
    if (url.pathname.endsWith('/system-updates.yml/runs')) return Response.json({ total_count: 1, workflow_runs: [run('system-updates.yml', {
      id: 41, conclusion: 'failure', event: 'pull_request', head_branch: 'dependabot/npm_and_yarn/typescript-7', pull_requests: [{ number: 8 }],
    })] });
    if (url.pathname.endsWith('/owner-cloud-updates.yml/runs')) return Response.json({ total_count: 1, workflow_runs: [run('owner-cloud-updates.yml', { id: 42 })] });
    if (url.pathname.endsWith('/41/attempts/1/jobs')) return Response.json({ jobs: [{ name: 'Compatibility and security', conclusion: 'failure', steps: [{ name: 'Install locked dependencies', conclusion: 'failure' }] }] });
    if (url.pathname.endsWith('/42/attempts/1/jobs')) return Response.json({ jobs: [{ name: 'Reconcile', conclusion: 'success', steps: [
      { name: 'Check automation schedule', conclusion: 'success' }, { name: 'Reconcile immutable approval, tests and protected release', conclusion: 'skipped' }] }] });
    assert.match(url.pathname, /\/actions\/workflows\/.+\/runs$/);
    return Response.json({ total_count: 0, workflow_runs: [] });
  };
  const history = await loadAutomationProviderHistory(7, Date.parse('2026-12-31T02:00:00Z'), provider);
  const failed = history.runs.find(result => result.featureId === 'compatibility-qa');
  assert.equal(failed.outcome, 'failed');
  assert.match(failed.reason, /Install locked dependencies/);
  assert.equal(history.runs.find(result => result.featureId === 'cloud-updates').outcome, 'skipped');
  assert.equal(history.proposals.find(result => result.featureId === 'candidate-previews').outcome, 'skipped');
  assert.equal(history.openCount, 1);
});
