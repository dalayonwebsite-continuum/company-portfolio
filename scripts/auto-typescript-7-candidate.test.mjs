import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  buildTypeScript7Artifact, planTypeScript7Candidate, readPinnedOfficialReleases, readTypeScript7Artifact,
  resolveTypeScript7Lock, validateTypeScript7Artifact,
} from './auto-typescript-7-candidate.mjs';

const baseSha = 'a'.repeat(40);
const version = '7.1.2';
const integrity = 'sha512-' + 'A'.repeat(86) + '==';
const revision = 'f'.repeat(64);
const official = (name, version) => ({
  version, tarball: 'https://registry.npmjs.org/' + name + '/-/' + name.split('/').at(-1) + '-' + version + '.tgz', integrity,
});
const packageEntry = (name, version) => {
  const metadata = official(name, version);
  return { version, resolved: metadata.tarball, integrity };
};
const astroCompiler = ['@astrojs/language-server', '@volar/typescript', '@volar/language-core', '@volar/language-service', 'volar-service-typescript'];
const netlify = ['@netlify/vite-plugin', '@netlify/dev', '@netlify/functions-dev', '@netlify/zip-it-and-ship-it',
  'precinct', '@typescript-eslint/typescript-estree', 'ts-api-utils'];

function manifestLock(manifest, entries) {
  return { name: manifest.name, version: manifest.version, lockfileVersion: 3,
    packages: { '': { name: manifest.name, version: manifest.version, dependencies: manifest.dependencies, devDependencies: manifest.devDependencies }, ...entries } };
}

function fixture(route = 'checker') {
  const manifest = {
    name: 'test', version: '1.0.0', type: 'module', scripts: { 'qa:update': 'node scripts/qa-update.mjs' },
    dependencies: { astro: '^7.5.3', analytics: '1.0.0' },
    devDependencies: { typescript: '^6.0.3', '@astrojs/netlify': '^8.3.0', '@astrojs/check': '^0.9.12', tinacms: '^3.15.4' },
    overrides: { tar: '8.2.1' },
  };
  const lock = manifestLock(manifest, {
    'node_modules/typescript': packageEntry('typescript', '6.0.3'),
    'node_modules/astro': packageEntry('astro', '7.5.3'),
    'node_modules/@astrojs/check': packageEntry('@astrojs/check', '0.9.12'),
    'node_modules/@astrojs/netlify': packageEntry('@astrojs/netlify', '8.3.0'),
    'node_modules/tinacms': packageEntry('tinacms', '3.15.4'),
    'node_modules/analytics': packageEntry('analytics', '1.0.0'),
  });
  const config = { extends: 'astro/tsconfigs/strict', include: ['.astro/types.d.ts', '**/*'], exclude: ['dist'] };
  const baseline = { manifest, lock, config };
  const packages = [
    { name: 'astro', latest: '7.6.1' }, { name: '@astrojs/netlify', latest: '8.4.1' },
    { name: 'typescript', latest: version }, { name: '@astrojs/check', latest: '0.10.1' },
    { name: '@astrojs/ts-content-mapper', latest: '0.2.1' },
    ...[...astroCompiler, ...netlify].map(name => ({ name, latest: '2.0.0', installed: ['2.0.0'] })),
  ];
  for (const name of ['@volar/typescript', 'ts-api-utils']) packages.find(entry => entry.name === name).installed = ['1.0.0'];
  const observation = { state: 'review', prepareAllowed: true, installed: '6.0.3', target: version,
    latestTypeScript: version, candidateRoute: route, revision, packages };
  return { baseline, observation };
}

function lockedCandidate(baseline, proposed) {
  const entries = Object.fromEntries(Object.entries(baseline.lock.packages).filter(([name]) => name));
  for (const { name, version } of proposed.plan.pins) entries['node_modules/' + name] = packageEntry(name, version);
  if (proposed.plan.removeChecker) delete entries['node_modules/@astrojs/check'];
  return manifestLock(proposed.manifest, entries);
}

const readReleases = async plan => Object.fromEntries(plan.pins.map(({ name, version }) => [name, official(name, version)]));
const dependencies = { readReleases, resolveLock: lockedCandidate };

test('eligible checker plan pins exact monitored roots and targets only stale monitored transitives', () => {
  const { baseline, observation } = fixture();
  const original = structuredClone(baseline);
  const result = planTypeScript7Candidate(baseline, observation);
  assert.deepEqual(result.plan, {
    pins: [
      { field: 'dependencies', name: 'astro', version: '7.6.1' },
      { field: 'devDependencies', name: '@astrojs/netlify', version: '8.4.1' },
      { field: 'devDependencies', name: 'typescript', version },
      { field: 'devDependencies', name: '@astrojs/check', version: '0.10.1' },
    ], removeChecker: false, refresh: ['@volar/typescript', 'ts-api-utils'],
  });
  assert.equal(result.manifest.dependencies.analytics, '1.0.0');
  assert.equal(result.manifest.devDependencies.tinacms, '^3.15.4');
  assert.deepEqual(result.manifest.scripts, baseline.manifest.scripts);
  assert.deepEqual(result.manifest.overrides, baseline.manifest.overrides);
  assert.deepEqual(result.config, baseline.config);
  assert.deepEqual(baseline, original);
});

test('eligible mapper plan keeps the strict diagnostic coverage and removes the old checker', () => {
  const { baseline, observation } = fixture('mapper');
  const { manifest, config, plan } = planTypeScript7Candidate(baseline, observation);
  assert.equal(manifest.devDependencies['@astrojs/ts-content-mapper'], '0.2.1');
  assert.equal(manifest.devDependencies['@astrojs/check'], undefined);
  assert.deepEqual(config, { ...baseline.config, contentMappers: [{ package: '@astrojs/ts-content-mapper', extensions: ['.astro'] }] });
  assert.deepEqual(plan.refresh, ['ts-api-utils']);
  assert.equal(plan.removeChecker, true);
});

test('waiting, unknown, mismatched or incomplete observations do not produce a plan', () => {
  for (const overrides of [{ state: 'waiting' }, { prepareAllowed: false }, { state: 'unknown' },
    { target: '7.1.1' }, { candidateRoute: undefined }, { revision: 'wrong' }, { packages: [] }, { installed: '6.0.1' }]) {
    const { baseline, observation } = fixture();
    assert.throws(() => planTypeScript7Candidate(baseline, { ...observation, ...overrides }));
  }
});

test('npm metadata resolution uses normal strict peers and stops on an unsupported toolchain', () => {
  const { baseline, observation } = fixture();
  const proposed = planTypeScript7Candidate(baseline, observation);
  let called = 0;
  assert.throws(() => resolveTypeScript7Lock(baseline, proposed, (args, directory) => {
    called++;
    assert.ok(args.includes('--ignore-scripts'));
    assert.ok(args.includes('--package-lock-only'));
    assert.ok(args.includes('--strict-peer-deps'));
    assert.ok(args.includes('--legacy-peer-deps=false'));
    assert.ok(args.includes('--force=false'));
    assert.ok(args.includes('--allow-git=none'));
    assert.deepEqual(args.slice(0, 3), ['update', '@volar/typescript', 'ts-api-utils']);
    assert.ok(!args.includes('--legacy-peer-deps') && !args.includes('--force'));
    assert.deepEqual(JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')), proposed.manifest);
    return { status: 1 };
  }), /normal npm peer checks/);
  assert.equal(called, 1);
});

test('targeted npm refresh preserves the reviewed manifest and writes the updated lock', () => {
  const { baseline, observation } = fixture();
  const proposed = planTypeScript7Candidate(baseline, observation);
  const expected = lockedCandidate(baseline, proposed);
  const resolved = resolveTypeScript7Lock(baseline, proposed, (args, directory) => {
    assert.deepEqual(args.slice(0, 3), ['update', '@volar/typescript', 'ts-api-utils']);
    writeFileSync(join(directory, 'package-lock.json'), JSON.stringify(expected));
    return { status: 0 };
  });
  assert.deepEqual(resolved, expected);
});

test('only the exact stable registry artifacts can be selected', async () => {
  const { baseline, observation } = fixture();
  const { plan } = planTypeScript7Candidate(baseline, observation);
  const fetcher = async url => {
    const name = decodeURIComponent(new URL(url).pathname.slice(1).replace('/latest', ''));
    const pin = plan.pins.find(item => item.name === name);
    const metadata = official(name, pin.version);
    return { ok: true, text: async () => JSON.stringify({ name, version: pin.version,
      dist: { tarball: metadata.tarball, integrity: metadata.integrity } }) };
  };
  assert.deepEqual(await readPinnedOfficialReleases(plan, fetcher), await readReleases(plan));
  await assert.rejects(readPinnedOfficialReleases(plan, async url => {
    const response = await fetcher(url);
    const release = JSON.parse(await response.text());
    release.dist.tarball = 'https://example.com/wrong.tgz';
    return { ok: true, text: async () => JSON.stringify(release) };
  }), /official/);
});

test('exact independently regenerated artifacts pass for both diagnostic routes', async () => {
  for (const route of ['checker', 'mapper']) {
    const { baseline, observation } = fixture(route);
    const artifact = await buildTypeScript7Artifact(baseline, observation, baseSha, dependencies);
    assert.equal(artifact.metadata.baseSha, baseSha);
    assert.equal(artifact.metadata.version, version);
    assert.equal(artifact.metadata.candidateRoute, route);
    assert.equal(artifact.metadata.observationRevision, revision);
    assert.deepEqual(await validateTypeScript7Artifact(baseline, observation, baseSha, artifact, dependencies), artifact.metadata);
  }
});

function edit(artifact, file, change) {
  const value = JSON.parse(artifact.files[file]);
  change(value);
  artifact.files[file] = JSON.stringify(value, null, 2) + '\n';
  // Simulate a hostile candidate that rewrites both the file and its digest.
  artifact.metadata.files[file] = createHash('sha256').update(artifact.files[file]).digest('hex');
}

test('modified candidate files and self-reported digests cannot escape trusted regeneration', async () => {
  const { baseline, observation } = fixture();
  const original = await buildTypeScript7Artifact(baseline, observation, baseSha, dependencies);
  for (const [file, change] of [
    ['package.json', value => { value.dependencies.analytics = '2.0.0'; }],
    ['package.json', value => { value.scripts.build = 'unexpected command'; }],
    ['package-lock.json', value => { value.packages['node_modules/analytics'] = packageEntry('analytics', '2.0.0'); }],
    ['tsconfig.json', value => { value.exclude.push('src'); }],
  ]) {
    const changed = structuredClone(original);
    edit(changed, file, change);
    await assert.rejects(validateTypeScript7Artifact(baseline, observation, baseSha, changed, dependencies), /independently verified/);
  }
  const changed = structuredClone(original);
  changed.metadata.plan.refresh = [];
  await assert.rejects(validateTypeScript7Artifact(baseline, observation, baseSha, changed, dependencies), /independently verified/);
  await assert.rejects(validateTypeScript7Artifact(baseline, { ...observation, revision: 'e'.repeat(64) }, baseSha, original, dependencies), /observed main/);
});

test('incorrect pinned registry artifacts and unrelated Tina replacements are rejected before artifact creation', async () => {
  const { baseline, observation } = fixture();
  for (const [name, version] of [['astro', '7.5.3'], ['tinacms', '4.0.0']]) {
    await assert.rejects(buildTypeScript7Artifact(baseline, observation, baseSha, {
      ...dependencies, resolveLock: (baseline, proposed) => {
        const lock = lockedCandidate(baseline, proposed);
        lock.packages['node_modules/' + name] = packageEntry(name, version);
        return lock;
      },
    }), /official artifact|may not replace TinaCMS/);
  }
});

test('artifact reader requires the exact four regular files', async () => {
  const { baseline, observation } = fixture();
  const artifact = await buildTypeScript7Artifact(baseline, observation, baseSha, dependencies);
  const directory = mkdtempSync(join(tmpdir(), 'dalayon-ts7-artifact-'));
  try {
    for (const [file, text] of Object.entries(artifact.files)) writeFileSync(join(directory, file), text);
    writeFileSync(join(directory, 'metadata.json'), JSON.stringify(artifact.metadata));
    assert.deepEqual(readTypeScript7Artifact(directory), artifact);
    mkdirSync(join(directory, 'unexpected'));
    assert.throws(() => readTypeScript7Artifact(directory), /Unexpected/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
