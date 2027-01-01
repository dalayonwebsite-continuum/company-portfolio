import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { readOfficialTypeScriptLatest } from './prepare-typescript-7.mjs';
import { verifyTypeScriptMigrationConfig, verifyTypeScriptMigrationLock, verifyTypeScriptMigrationManifest } from './stage-system-update.mjs';
import { readTypeScriptMigrationObservation } from './typescript-migration-observation.mjs';

const stable = /^(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/;
const sha = /^[a-f0-9]{40}$/;
const digest = /^[a-f0-9]{64}$/;
const checker = '@astrojs/check';
const mapper = '@astrojs/ts-content-mapper';
const candidateFiles = ['package.json', 'package-lock.json', 'tsconfig.json'];
const artifactFiles = [...candidateFiles, 'metadata.json'];
const fileLimit = 16 * 1024 * 1024;
const configLimit = 64 * 1024;
const compilerNames = ['@astrojs/language-server', '@volar/typescript', '@volar/language-core',
  '@volar/language-service', 'volar-service-typescript'];
const netlifyNames = ['@netlify/vite-plugin', '@netlify/dev', '@netlify/functions-dev',
  '@netlify/zip-it-and-ship-it', 'precinct', '@typescript-eslint/typescript-estree', 'ts-api-utils'];

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function json(value) {
  return JSON.stringify(value, null, 2) + '\n';
}

function hash(value) {
  return createHash('sha256').update(value).digest('hex');
}

function migration(version) {
  return { kind: 'typescript-7', reviewed: true, version };
}

/** Select only stable monitored packages from the eligible shared observation.
 * The plan never changes unrelated dependency declarations, overrides or scripts. */
export function planTypeScript7Candidate(baseline, observation) {
  requireCondition(observation?.state === 'review' && observation.prepareAllowed === true &&
    ['checker', 'mapper'].includes(observation.candidateRoute) && digest.test(observation.revision ?? '') &&
    stable.test(observation.target ?? '') && observation.target.startsWith('7.') &&
    observation.target === observation.latestTypeScript, 'Official TypeScript 7 compatibility evidence is not ready to prepare.');
  const locked = baseline.lock?.packages?.['node_modules/typescript']?.version;
  requireCondition(stable.test(locked ?? '') && Number(locked.split('.')[0]) < 7 && observation.installed === locked,
    'A verified pre-v7 baseline is required.');
  const packages = new Map(observation.packages.map(pkg => [pkg.name, pkg]));
  requireCondition(packages.size === observation.packages.length, 'Duplicate package observations.');
  const versionOf = name => {
    const version = packages.get(name)?.latest;
    requireCondition(stable.test(version ?? ''), 'Missing stable official version for ' + name + '.');
    return version;
  };
  requireCondition(versionOf('typescript') === observation.target, 'TypeScript target differs from the official stable release.');
  const pins = [
    { field: 'dependencies', name: 'astro', version: versionOf('astro') },
    { field: 'devDependencies', name: '@astrojs/netlify', version: versionOf('@astrojs/netlify') },
    { field: 'devDependencies', name: 'typescript', version: observation.target },
    { field: 'devDependencies', name: observation.candidateRoute === 'checker' ? checker : mapper,
      version: versionOf(observation.candidateRoute === 'checker' ? checker : mapper) },
  ];
  const removeChecker = observation.candidateRoute === 'mapper';
  const refreshNames = [...(removeChecker ? [] : compilerNames), ...netlifyNames];
  const refresh = refreshNames.filter(name => {
    const pkg = packages.get(name);
    requireCondition(pkg && stable.test(pkg.latest ?? '') && Array.isArray(pkg.installed), 'Missing required monitored evidence for ' + name + '.');
    return pkg.installed.some(version => version !== pkg.latest);
  });
  const manifest = structuredClone(baseline.manifest);
  for (const { field, name, version } of pins) {
    requireCondition(field === 'devDependencies' && name === mapper || Object.hasOwn(manifest[field] ?? {}, name),
      'Expected direct dependency is missing from the trusted manifest: ' + name + '.');
    manifest[field][name] = version;
  }
  if (removeChecker) {
    requireCondition(Object.hasOwn(baseline.manifest.devDependencies, checker) && !Object.hasOwn(baseline.manifest.devDependencies, mapper),
      'The mapper migration requires the existing checker baseline.');
    delete manifest.devDependencies[checker];
  }
  const config = removeChecker ? { ...baseline.config, contentMappers: [{ package: mapper, extensions: ['.astro'] }] } : baseline.config;
  verifyTypeScriptMigrationManifest(baseline.manifest, manifest, migration(observation.target));
  verifyTypeScriptMigrationConfig(baseline.config, config, manifest);
  return { plan: { pins, removeChecker, refresh }, manifest, config };
}

/** Verify each pinned root package against official latest-release metadata. */
export async function readPinnedOfficialReleases(plan, fetcher = fetch) {
  const releases = await Promise.all(plan.pins.map(async ({ name, version }) => {
    if (name === 'typescript') return [name, await readOfficialTypeScriptLatest(version, fetcher)];
    const response = await fetcher('https://registry.npmjs.org/' + encodeURIComponent(name) + '/latest', {
      headers: { Accept: 'application/json', 'User-Agent': 'DALAYON-System-Updates' },
      redirect: 'error', signal: AbortSignal.timeout(15000),
    });
    requireCondition(response.ok, 'Could not verify the official stable release for ' + name + '.');
    const raw = await response.text();
    requireCondition(Buffer.byteLength(raw) <= 2 * 1024 * 1024, 'Invalid official release metadata.');
    const release = JSON.parse(raw);
    const dist = release.dist ?? {};
    requireCondition(release.name === name && release.version === version && stable.test(version) &&
      dist.tarball === 'https://registry.npmjs.org/' + name + '/-/' + name.split('/').at(-1) + '-' + version + '.tgz' &&
      /^sha512-[A-Za-z0-9+/]{86}==$/.test(dist.integrity ?? ''),
    'The selected package does not match the official stable artifact for ' + name + '.');
    return [name, { version, tarball: dist.tarball, integrity: dist.integrity }];
  }));
  return Object.fromEntries(releases);
}

const npmFlags = ['--package-lock-only', '--ignore-scripts', '--strict-peer-deps', '--legacy-peer-deps=false',
  '--force=false', '--allow-git=none', '--no-audit', '--no-fund', '--include=dev', '--include=optional', '--registry=https://registry.npmjs.org'];

function npmArguments(directory, command, names = []) {
  return [command, ...names, ...npmFlags,
    '--userconfig=' + join(directory, 'empty.npmrc'), '--globalconfig=' + join(directory, 'empty-global.npmrc'),
    '--cache=' + join(directory, 'npm-cache')];
}

function executeNpm(args, directory) {
  // Run npm from the trusted Node distribution. Do not pass the workflow's
  // GitHub token, inherited npm configuration, NODE_OPTIONS or deployment keys.
  const nodeDirectory = dirname(process.execPath);
  const candidates = [join(nodeDirectory, 'node_modules/npm/bin/npm-cli.js'),
    join(nodeDirectory, '../lib/node_modules/npm/bin/npm-cli.js')];
  const npm = candidates.find(existsSync);
  requireCondition(npm, 'The trusted Node installation does not include npm.');
  const allowedEnvironment = ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'ComSpec', 'COMSPEC', 'TEMP', 'TMP', 'TMPDIR'];
  const env = Object.fromEntries(allowedEnvironment.filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
  env.HOME = directory;
  env.USERPROFILE = directory;
  env.CI = 'true';
  return spawnSync(process.execPath, [npm, ...args], { cwd: directory, env, stdio: 'inherit', timeout: 600_000 });
}

/** Regenerate a clean, reviewed lock using npm metadata resolution only.
 * Identical resolution is repeated independently before any artifact is trusted. */
export function resolveTypeScript7Lock(baseline, proposed, execute = executeNpm) {
  const directory = mkdtempSync(join(tmpdir(), 'dalayon-ts7-'));
  try {
    writeFileSync(join(directory, 'package.json'), json(proposed.manifest));
    writeFileSync(join(directory, 'package-lock.json'), json(baseline.lock));
    writeFileSync(join(directory, 'empty.npmrc'), '');
    writeFileSync(join(directory, 'empty-global.npmrc'), '');
    function run(command, names) {
      const result = execute(npmArguments(directory, command, names), directory);
      requireCondition(!result.error && result.status === 0,
        'The reviewed compiler toolchain does not resolve with normal npm peer checks. Keep TypeScript 7 pending.');
    }
    // Resolve the exact root pins and targeted transitive refresh together.
    // Never use peer-suppression flags to get past an unsupported dependency.
    if (proposed.plan.refresh.length) run('update', proposed.plan.refresh);
    else run('install', []);
    const installedManifest = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
    requireCondition(isDeepStrictEqual(installedManifest, proposed.manifest), 'npm changed the reviewed dependency declarations.');
    return JSON.parse(readFileSync(join(directory, 'package-lock.json'), 'utf8'));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function verifyCandidate(baseline, proposed, lock, official) {
  const version = official.typescript.version;
  verifyTypeScriptMigrationManifest(baseline.manifest, proposed.manifest, migration(version));
  verifyTypeScriptMigrationConfig(baseline.config, proposed.config, proposed.manifest);
  verifyTypeScriptMigrationLock(baseline.lock, proposed.manifest, lock, migration(version), official.typescript);
  for (const { name, version: pinned } of proposed.plan.pins) {
    const installed = lock.packages['node_modules/' + name];
    const expected = official[name];
    requireCondition(expected?.version === pinned && installed?.version === pinned &&
      installed.resolved === expected.tarball && installed.integrity === expected.integrity,
    'The candidate is not locked to the exact official artifact for ' + name + '.');
  }
}

function serializeCandidate(baseline, proposed, lock, official, observation, baseSha) {
  requireCondition(sha.test(baseSha), 'The automatic migration must have an exact main SHA.');
  verifyCandidate(baseline, proposed, lock, official);
  const files = { 'package.json': json(proposed.manifest), 'package-lock.json': json(lock), 'tsconfig.json': json(proposed.config) };
  const metadata = { schema: 1, version: observation.target, baseSha, candidateRoute: observation.candidateRoute,
    observationRevision: observation.revision, official: official.typescript,
    files: Object.fromEntries(candidateFiles.map(name => [name, hash(files[name])])), plan: proposed.plan };
  return { files, metadata };
}

export async function buildTypeScript7Artifact(baseline, observation, baseSha, { readReleases = readPinnedOfficialReleases,
  resolveLock = resolveTypeScript7Lock } = {}) {
  const proposed = planTypeScript7Candidate(baseline, observation);
  const official = await readReleases(proposed.plan);
  const lock = resolveLock(baseline, proposed);
  return serializeCandidate(baseline, proposed, lock, official, observation, baseSha);
}

/** Never trust candidate-generated metadata alone. Rebuild from the trusted
 * baseline and current evidence and require the exact reviewed bytes. */
export async function validateTypeScript7Artifact(baseline, observation, baseSha, artifact, options = {}) {
  requireCondition(artifact && artifact.metadata && isDeepStrictEqual(Object.keys(artifact.files ?? {}).sort(), [...candidateFiles].sort()) &&
    candidateFiles.every(name => typeof artifact.files[name] === 'string' && hash(artifact.files[name]) === artifact.metadata.files?.[name]),
  'Candidate artifact files or digests are invalid.');
  requireCondition(artifact.metadata.baseSha === baseSha && artifact.metadata.version === observation.target &&
    artifact.metadata.observationRevision === observation.revision && artifact.metadata.candidateRoute === observation.candidateRoute,
  'Candidate no longer matches the exact observed main, release and route.');
  const expected = await buildTypeScript7Artifact(baseline, observation, baseSha, options);
  requireCondition(isDeepStrictEqual(artifact, expected), 'Candidate artifact differs from the independently verified migration plan and lock.');
  return expected.metadata;
}

function readBoundedFile(directory, name, limit) {
  const path = join(directory, name);
  const stat = lstatSync(path);
  requireCondition(stat.isFile() && !stat.isSymbolicLink() && stat.size <= limit, 'Invalid candidate file: ' + name + '.');
  return readFileSync(path, 'utf8');
}

export function readTypeScript7Artifact(directory) {
  requireCondition(lstatSync(directory).isDirectory() && !lstatSync(directory).isSymbolicLink() &&
    isDeepStrictEqual(readdirSync(directory).sort(), [...artifactFiles].sort()), 'Unexpected automatic migration artifact contents.');
  const files = Object.fromEntries(candidateFiles.map(name => [name, readBoundedFile(directory, name, name === 'package-lock.json' ? fileLimit : configLimit)]));
  return { files, metadata: JSON.parse(readBoundedFile(directory, 'metadata.json', configLimit)) };
}

function git(args) {
  const result = spawnSync('git', args, { encoding: 'utf8' });
  requireCondition(!result.error && result.status === 0, 'The pristine main checkout could not be verified.');
  return result.stdout.trim();
}

function trustedBaseline(baseSha) {
  requireCondition(sha.test(baseSha ?? '') && git(['rev-parse', 'HEAD']) === baseSha &&
    git(['status', '--porcelain', '--', ...candidateFiles]) === '',
  'The automatic migration requires an unchanged, exact main checkout.');
  const [manifest, lock, config] = candidateFiles.map(name => JSON.parse(readBoundedFile(process.cwd(), name, name === 'package-lock.json' ? fileLimit : configLimit)));
  return { manifest, lock, config };
}

async function runCli(command, artifactPath, env = process.env) {
  requireCondition(['prepare', 'validate'].includes(command) && typeof artifactPath === 'string', 'Usage: auto-typescript-7-candidate.mjs prepare|validate <artifact-dir>');
  const directory = resolve(artifactPath);
  const baseSha = env.SYSTEM_UPDATE_BASE_SHA ?? env.GITHUB_SHA;
  const baseline = trustedBaseline(baseSha);
  const artifact = command === 'validate' ? readTypeScript7Artifact(directory) : undefined;
  const observation = await readTypeScriptMigrationObservation(baseline.lock, env.SYSTEM_UPDATE_EXPECTED_VERSION ?? artifact?.metadata.version, env.GH_TOKEN);
  requireCondition(!env.SYSTEM_UPDATE_EXPECTED_REVISION || observation.revision === env.SYSTEM_UPDATE_EXPECTED_REVISION,
    'Toolchain evidence changed after the scan. Retry preparation with fresh evidence.');
  if (command === 'validate') {
    console.log(JSON.stringify(await validateTypeScript7Artifact(baseline, observation, baseSha, artifact)));
    return;
  }
  const built = await buildTypeScript7Artifact(baseline, observation, baseSha);
  mkdirSync(directory);
  for (const [name, contents] of Object.entries(built.files)) {
    writeFileSync(join(directory, name), contents, { flag: 'wx' });
  }
  writeFileSync(join(directory, 'metadata.json'), json(built.metadata), { flag: 'wx' });
  // Install and full QA can run against the candidate, with no write or
  // deployment credentials. The artifact will be independently verified later.
  for (const [name, contents] of Object.entries(built.files)) writeFileSync(name, contents);
  console.log(JSON.stringify(built.metadata));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { await runCli(process.argv[2], process.argv[3]); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
