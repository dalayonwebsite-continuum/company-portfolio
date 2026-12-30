import assert from 'node:assert/strict';
import test from 'node:test';
import { build as bundle } from 'esbuild';
import { systemUpdateBuildFromLock } from '../src/lib/system-updates.ts';
import { evaluateNodeRelease, loadTechnologyStackStatus, npmReleaseCooldown, officialActionReleaseEndpoint, parseStackConfiguration } from '../src/lib/technology-stack.ts';

const sha = 'a'.repeat(40);
const oldPin = 'b'.repeat(40);
const newPin = 'c'.repeat(40);
const lock = { packages: {
  '': { dependencies: { astro: '^7.1.0', react: '^19.0.0', '@netlify/blobs': '11.1.15', tinacms: '^3.15.4' },
    optionalDependencies: { missing: '^1.1.0' }, devDependencies: { typescript: '^6.0.3', esbuild: '^0.28.1' }, engines: { node: '>=22.23.4' } },
  'node_modules/astro': { version: '7.1.0' }, 'node_modules/react': { version: '19.0.0' },
  'node_modules/@netlify/blobs': { version: '11.1.15' }, 'node_modules/tinacms': { version: '3.15.4' },
  'node_modules/typescript': { version: '6.0.3' }, 'node_modules/esbuild': { version: '0.28.1' },
  'node_modules/zod': { version: '3.25.76' }, 'node_modules/tinacms/node_modules/zod': { version: '4.6.7' },
} };
const netlify = '[build.environment]\nNODE_VERSION = "24"\n';
const docker = 'FROM node:24-slim\nUSER node\n';
const workflow = `steps:\n  - uses: actions/checkout@${oldPin} # v7.0.1\n  - uses: actions/setup-node@${newPin} # v7.2.0\n    with:\n      node-version: '24'\n`;
const nodeReleases = [{ version: 'v26.3.0', lts: 'Future' }, { version: 'v25.9.0', lts: false }, { version: 'v24.10.0', lts: 'Supported' }, { version: 'v24.2.0', lts: 'Supported' }, { version: 'v20.4.0', lts: 'Ended' }];
const schedule = { v26: { lts: '2027-01-01', end: '2029-01-01' }, v24: { lts: '2025-10-01', end: '2028-01-01' }, v20: { lts: '2023-05-01', end: '2026-04-01' } };
const checkedAt = '2026-12-26T00:00:00Z';
const ok = data => ({ state: 'ok', data });
const missing = () => ({ state: 'missing' });
const file = (path, text) => ok({ type: 'file', path, encoding: 'base64', size: Buffer.byteLength(text), content: Buffer.from(text).toString('base64') });

test('full direct npm inventory derives from root lock and accurately counts additional locked copies', () => {
  const build = systemUpdateBuildFromLock(lock).technologyStack;
  assert.equal(build.dependencies.length, 7);
  assert.equal(build.transitiveCount, 2);
  assert.equal(build.nodeEngine, '>=22.23.4');
  assert.deepEqual(build.dependencies.find(item => item.name === 'esbuild'), { name: 'esbuild', kind: 'Development', spec: '^0.28.1', installed: '0.28.1' });
  assert.equal(build.dependencies.find(item => item.name === 'missing').installed, undefined);
  assert.equal(build.dependencies.find(item => item.name === 'zod'), undefined);
  assert.equal(systemUpdateBuildFromLock({ packages: {} }).technologyStack.incomplete, true);
});

test('Node release check selects supported LTS and does not imply an exact patch for floating configured major', () => {
  const config = parseStackConfiguration(netlify, { '.github/workflows/system-updates.yml': workflow }, docker);
  assert.deepEqual(config.node, ['GitHub CI: 24', 'Gmail worker image: 24', 'Netlify build: 24']);
  assert.equal(config.complete, true);
  const selected = evaluateNodeRelease(config.node, '>=22.23.4', nodeReleases, schedule, checkedAt);
  assert.equal(selected.latest, '24.10.0');
  assert.equal(selected.installed, undefined);
  assert.equal(selected.state, 'current');
  assert.equal(evaluateNodeRelease(['Netlify build: 20'], undefined, nodeReleases, schedule, checkedAt).supported, false);
  assert.equal(evaluateNodeRelease(['Netlify build: 20'], undefined, nodeReleases, schedule, checkedAt).change, 'major');
  assert.equal(evaluateNodeRelease(['Netlify build: 24.2.0'], undefined, nodeReleases, schedule, checkedAt).change, 'minor');
  assert.equal(evaluateNodeRelease(['Netlify build: 24', 'GitHub CI: 22'], undefined, nodeReleases, schedule, checkedAt).state, 'unknown');
  assert.equal(parseStackConfiguration(netlify, { '.github/workflows/system-updates.yml': 'node-version: ${{ inputs.version }}' }, docker).nodeComplete, false);
});

test('official release monitoring classifies package updates, verifies Action pin/tag identity and preserves unknown evidence', async () => {
  const targets = { astro: '8.0.0', react: '19.1.0', '@netlify/blobs': '11.1.16', typescript: '7.1.2', tinacms: '4.0.0', esbuild: '0.28.1', missing: '1.1.0' };
  const reads = [];
  const read = async raw => {
    reads.push(raw);
    const url = new URL(raw);
    if (url.hostname === 'registry.npmjs.org') {
      if (!url.pathname.endsWith('/latest')) {
        const name = decodeURIComponent(url.pathname.slice(1));
        return ok({ name, time: { [targets[name]]: '2026-12-25T14:00:00.000Z' } });
      }
      const name = decodeURIComponent(url.pathname.slice(1, -7));
      return ok({ name, version: targets[name] });
    }
    if (url.hostname === 'nodejs.org') return ok(nodeReleases);
    if (url.hostname === 'raw.githubusercontent.com') return ok(schedule);
    if (url.pathname.endsWith('/contents/netlify.toml')) return file('netlify.toml', netlify);
    if (url.pathname.endsWith('/contents/infra/gmail-push/Dockerfile')) return file('infra/gmail-push/Dockerfile', docker);
    if (url.pathname.endsWith('/contents/.github/workflows')) return ok([{ type: 'file', path: '.github/workflows/system-updates.yml' }]);
    if (url.pathname.endsWith('/contents/.github/workflows/system-updates.yml')) return file('.github/workflows/system-updates.yml', workflow);
    if (url.pathname.endsWith('/checkout/releases/latest')) return ok({ tag_name: 'v7.1.0', draft: false, prerelease: false });
    if (url.pathname.endsWith('/checkout/commits/v7.1.0')) return ok({ sha: newPin });
    if (url.pathname.endsWith('/checkout/commits/v7.0.1')) return ok({ sha: oldPin });
    if (url.pathname.endsWith('/setup-node/releases/latest')) return ok({ tag_name: 'v7.2.0', draft: false, prerelease: false });
    if (url.pathname.endsWith('/setup-node/commits/v7.2.0')) return ok({ sha: oldPin });
    assert.fail(`Unexpected official endpoint: ${raw}`);
  };
  const stack = await loadTechnologyStackStatus(systemUpdateBuildFromLock(lock).technologyStack, sha, read, checkedAt);
  const pkg = name => stack.dependencies.find(dependency => dependency.name === name);
  assert.equal(pkg('astro').path, 'major');
  assert.equal(pkg('astro').cooldownState, 'waiting');
  assert.equal(pkg('astro').eligibleAt, '2026-12-28T14:00:00.000Z');
  assert.equal(pkg('esbuild').cooldownState, 'not-applicable');
  assert.equal(pkg('react').change, 'minor');
  assert.equal(pkg('react').path, 'batch');
  assert.equal(pkg('@netlify/blobs').change, 'patch');
  assert.equal(pkg('typescript').path, 'typescript');
  assert.equal(pkg('tinacms').path, 'tina');
  assert.equal(pkg('missing').state, 'unknown');
  assert.equal(stack.node.state, 'current');
  const action = name => stack.actions.find(entry => entry.name === name);
  assert.equal(action('actions/checkout').installed, '7.0.1');
  assert.equal(action('actions/checkout').change, 'minor');
  assert.equal(action('actions/setup-node').state, 'unknown', 'A comment must not give false pin identity.');
  assert.equal(stack.incomplete, true);
  assert.ok(reads.filter(url => url.includes('contents/')).every(url => url.endsWith(sha)));
  const unknown = await loadTechnologyStackStatus(systemUpdateBuildFromLock(lock).technologyStack, undefined, async () => missing(), checkedAt);
  assert.equal(unknown.node.state, 'unknown');
  assert.equal(unknown.incomplete, true);
  assert.ok(unknown.dependencies.every(dependency => dependency.state === 'unknown'));
});

test('version cooldown uses the exact official publication, never an assumed date', () => {
  const data = { time: { '6.0.0': '2026-12-25T16:41:32.953Z' } };
  assert.equal(npmReleaseCooldown('6.0.0', data, '2026-12-28T16:41:32.952Z').cooldownState, 'waiting');
  assert.equal(npmReleaseCooldown('6.0.0', data, '2026-12-28T16:41:32.953Z').cooldownState, 'eligible');
  assert.equal(npmReleaseCooldown('6.0.1', data, checkedAt).cooldownState, 'unknown');
  assert.equal(npmReleaseCooldown('6.0.0', { ...data, 'dist-tags': { latest: '6.0.1' } }, '2026-12-28T16:41:32.953Z').cooldownState, 'unknown');
});

test('only official first-party stable action endpoints can receive read authorization', () => {
  assert.equal(officialActionReleaseEndpoint(new URL('https://api.github.com/repos/actions/checkout/releases/latest')), true);
  assert.equal(officialActionReleaseEndpoint(new URL('https://api.github.com/repos/actions/setup-node/commits/v7.2.0')), true);
  for (const endpoint of ['https://api.github.com/repos/someone/checkout/releases/latest', 'https://api.github.com/repos/actions/checkout/commits/main',
    'https://api.github.com/repos/actions/checkout/releases/latest?redirect=true', 'https://api.github.com.evil/repos/actions/checkout/releases/latest',
    'https://api.github.com/repos/actions/cache/releases/latest']) assert.equal(officialActionReleaseEndpoint(new URL(endpoint)), false, endpoint);
});

test('owner technology rows keep exact versions, release timing and blocked upgrades distinct', async () => {
  const result = await bundle({ entryPoints: ['src/editor/owner-technology-list.ts'], bundle: true, write: false, platform: 'node', format: 'esm' });
  const { ownerTechnologyGroups } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
  const ownerLock = structuredClone(lock);
  ownerLock.packages['node_modules/@tinacms/graphql'] = { version: '4.1.2' };
  const build = systemUpdateBuildFromLock(ownerLock, { commit: sha });
  const eligibleAt = '2027-01-02T00:00:00.000Z';
  const status = {
    currentMain: sha, githubState: 'available', mainVersions: { astro: '7.1.0', typescript: '6.0.3', react: '19.0.0' },
    technologyStack: { mainSha: sha, dependencies: [
      { name: 'astro', installed: '7.1.0', latest: '7.1.1', state: 'available', path: 'batch', cooldownState: 'waiting', eligibleAt },
      { name: 'typescript', latest: '7.0.0', cooldownState: 'eligible', eligibleAt },
      { name: 'react', latest: '19.0.1', cooldownState: 'unknown' },
    ] },
    packages: [{ name: '@tinacms/graphql', installed: ['4.1.2'], latest: '4.2.0', cooldownState: 'eligible', eligibleAt }],
  };
  const rows = (evidence, approvals = []) => Object.fromEntries(ownerTechnologyGroups(build, evidence, approvals).flatMap(group => group.rows.map(row => [row.name, row])));
  const current = rows(status);
  assert.equal(current.astro.state, 'cooldown');
  assert.equal(current.astro.current, '7.1.0');
  assert.equal(current.astro.latest, '7.1.1');
  assert.equal(current.astro.eligibleAt, eligibleAt);
  assert.equal(current.typescript.reviewHref, '#typescript-migration-title');
  assert.equal(rows({ ...status, typescriptMigration: { target: '7.0.0', state: 'waiting' } }).typescript.state, 'blocked');
  assert.equal(current.react.state, 'review', 'Unverified release timing must not offer approval');
  assert.equal(current['@tinacms/graphql'].state, 'blocked');
  assert.equal(current['@tinacms/graphql'].reviewHref, '#security-title');

  const updated = rows({ ...status, currentMain: oldPin, mainVersions: { ...status.mainVersions, astro: '7.1.1' } });
  assert.equal(updated.astro.state, 'current', 'A stale preview must display the verified current main version');
  assert.equal(updated['@tinacms/graphql'].state, 'unknown', 'A stale preview must not infer exact current transitive versions');
  const staleActions = rows({ ...status, currentMain: oldPin, mainVersions: { ...status.mainVersions, astro: '7.1.0' } });
  assert.equal(staleActions.astro.state, 'review', 'Unmatched main evidence must not offer an approval the server would reject');
  assert.equal(rows({ ...status, githubState: 'unavailable' }).astro.state, 'unknown');

  const approval = { name: 'astro', from: '7.1.0', to: '7.1.1', status: 'waiting', eligibleAt };
  const waiting = rows({ ...status, technologyStack: { dependencies: [{ name: 'astro', latest: '7.1.2' }] } }, [approval]).astro;
  assert.equal(waiting.state, 'approved');
  assert.equal(waiting.latest, '7.1.2');
  assert.deepEqual(waiting.approval, approval, 'A newer release must not replace the scoped permission or cancellation target');
  assert.equal(rows(status, [{ ...approval, status: 'cancelled' }]).astro.state, 'cooldown');
});

test('cloud update status groups exact approvals and coalesces internal phases without inventing completion', async () => {
  const load = async entrypoint => {
    const output = await bundle({ entryPoints: [entrypoint], bundle: true, write: false, platform: 'node', format: 'esm' });
    return import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].contents).toString('base64')}`);
  };
  const { ownerCloudDisplay } = await load('src/editor/owner-cloud-updates.ts');
  const { ownerCloudProgressView, cloudPhaseLabels, changedCloudProgress } = await load('src/editor/owner-cloud-progress.ts');
  const approvedAt = Date.parse('2026-12-30T00:00:00Z');
  const now = Date.parse('2026-12-31T00:00:00Z');
  const updatedAt = '2026-12-30T12:00:00.000Z';
  const id = '123-1';
  const identity = { grantId: id, runId: 123, runAttempt: 1 };
  const runUrl = 'https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/456';
  const targets = [{ name: 'astro', from: '7.5.3', to: '7.5.5', eligibleAt: Date.parse('2027-01-02T00:00:00Z') },
    { name: '@tinacms/mdx', from: '2.4.2', to: '2.4.3', eligibleAt: Date.parse('2026-12-30T14:00:00Z') }];
  const grant = { id, runId: 123, runAttempt: 1, approvedAt, status: 'approved', targets };
  const report = { entries: [], events: [], notifications: [] };
  const waiting = ownerCloudProgressView(ownerCloudDisplay([grant], report, now));
  assert.equal(waiting.pending.length, 1);
  assert.equal(waiting.pending[0].phase, 'cooldown', 'A group waits for its last exact release cooldown.');
  assert.equal(cloudPhaseLabels[waiting.pending[0].phase], 'Scheduled');
  assert.equal(waiting.pending[0].eligibleAt, '2027-01-02T00:00:00.000Z');
  assert.equal(waiting.notices.length, 1, 'Show a group once, not once per package.');
  assert.equal(waiting.notices[0].latestOnly, true);
  assert.equal(waiting.notices[0].updatedAt, undefined, 'Do not invent an event time when there is only a current approval.');

  const entries = targets.map(target => ({ ...identity, name: target.name, from: target.from, to: target.to, status: 'ready', phase: 'applying', updatedAt, runUrl, cancellable: false }));
  const event = { ...identity, id: 'event-1', phase: 'applying', updatedAt, runUrl };
  const prepared = { ...event, id: 'preparing', phase: 'preparing', updatedAt: '2026-12-30T10:00:00.000Z' };
  const email = { ...identity, id: 'mail-1', phase: 'preparing', kind: 'started', updatedAt, status: 'sent' };
  const current = ownerCloudProgressView(ownerCloudDisplay([grant], {
    entries, events: [prepared, event, event, { ...event, id: 'foreign', grantId: '999-1' }, { ...event, id: 'wrong-attempt', runAttempt: 2 },
      { ...event, id: 'wrong-url', runUrl: 'https://example.test/' }],
    notifications: [email, email, { ...email, id: 'applying-mail', kind: 'applying', phase: 'applying', status: 'pending' },
      { ...email, id: 'unverified-email', runId: 444 }, { ...email, id: 'wrong-state', status: 'delivered' }],
  }, now));
  assert.equal(current.pending[0].phase, 'applying');
  assert.equal(cloudPhaseLabels[current.pending[0].phase], 'In progress', 'Applying never implies exact post-release tests have passed.');
  assert.equal(current.notices.length, 1, 'Only the latest exact transition within the same owner-facing status may appear.');
  assert.equal(current.notices[0].phase, 'applying');
  assert.equal(current.notices[0].runUrl, runUrl, 'The exact evidence remains available in the condensed status.');
  assert.equal(current.emails.length, 2);
  assert.equal(current.emails.find(mail => mail.kind === 'started').status, 'sent');
  assert.equal(current.emails.find(mail => mail.kind === 'applying').status, 'pending', 'A queued email must not show delivery success.');
  assert.equal(changedCloudProgress(waiting.summary, current.summary).length, 0, 'The scheduled update moves into progress without an automatic popup.');
  assert.equal(changedCloudProgress(current.summary, current.summary).length, 0, 'Reloading the same phase cannot duplicate its popup.');
  const summary = phase => current.summary.map(group => ({ ...group, phase }));
  for (const phase of ['preparing', 'candidate-tests', 'staging', 'release-checks', 'applying', 'post-release']) {
    assert.equal(cloudPhaseLabels[phase], 'In progress');
    assert.equal(changedCloudProgress(current.summary, summary(phase)).length, 0, 'An internal stage cannot trigger a second progress popup.');
  }
  assert.equal(changedCloudProgress(summary('queued'), summary('cooldown')).length, 0);
  assert.equal(changedCloudProgress(current.summary, summary('blocked')).length, 1);
  assert.equal(changedCloudProgress(summary('post-release'), summary('applied')).length, 1);
  assert.equal(changedCloudProgress(summary('applied'), summary('applied')).length, 0, 'An identical implemented status must not replay its completion toast.');
  assert.equal(changedCloudProgress(summary('blocked'), summary('unknown')).length, 0, 'Equivalent attention states must not repeat their warning.');
  assert.equal(changedCloudProgress(summary('cooldown'), summary('cancelled')).length, 0, 'Manual cancellation feedback is separate from automatic notifications.');
  assert.equal(cloudPhaseLabels.applied, 'Implemented');
  assert.equal(cloudPhaseLabels['already-installed'], 'Already installed', 'An already-installed duplicate does not prove a new release succeeded.');
  assert.equal(cloudPhaseLabels.unknown, 'Needs attention');
  assert.equal(cloudPhaseLabels.cancelled, 'Cancelled');

  const resumed = ownerCloudProgressView(ownerCloudDisplay([grant], { ...report, entries: entries.map(old => ({ ...old, status: 'applied', phase: 'applied' })),
    events: [prepared, event, { ...event, id: 'blocked', phase: 'blocked', updatedAt: '2026-12-30T13:00:00.000Z' },
      { ...event, id: 'resumed', phase: 'post-release', updatedAt: '2026-12-30T14:00:00.000Z' },
      { ...event, id: 'implemented', phase: 'applied', updatedAt: '2026-12-30T15:00:00.000Z' }] }, now));
  assert.deepEqual(resumed.notices.map(notice => notice.phase), ['applied', 'post-release', 'blocked', 'applying'], 'A new meaningful state remains in the history after rechecking.');
  assert.equal(resumed.completed[0].phase, 'applied');
  assert.equal(resumed.completed[0].targets.length, targets.length);
  const oldStatus = ownerCloudDisplay([grant], { ...report, entries: entries.map(({ phase, updatedAt, ...old }) => ({ ...old, status: 'testing' })) }, now);
  assert.ok(oldStatus.approvals.every(approval => approval.phase === 'post-release' && approval.updatedAt === undefined));
  const duplicate = ownerCloudDisplay([grant], { ...report, entries: entries.map(old => ({ ...old, status: 'applied', phase: 'already-installed' })) }, now);
  assert.equal(ownerCloudProgressView(duplicate).completed[0].phase, 'already-installed');
});
