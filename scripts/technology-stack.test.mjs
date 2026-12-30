import assert from 'node:assert/strict';
import test from 'node:test';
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
