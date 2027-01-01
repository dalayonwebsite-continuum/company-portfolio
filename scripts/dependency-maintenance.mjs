import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
import { retryEvidenceRead } from './registry-release-evidence.mjs';

const registry = 'https://registry.npmjs.org/';
const packageName = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const stableVersion = /^(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/;
const dependencyFields = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
const monitoredTransitive = ['@tinacms/app', '@tinacms/graphql', '@tinacms/schema-tools', '@tinacms/search'];
const cooldownMs = 3 * 24 * 60 * 60 * 1000;
const simpleDeclaration = /^[~^]?(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/;

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function compareVersions(a, b) {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

const compatibleIncrease = (from, to) => typeof from === 'string' && typeof to === 'string' && stableVersion.test(from) && stableVersion.test(to) &&
  from.split('.')[0] === to.split('.')[0] && compareVersions(to, from) > 0;

export function maintenanceSelection(mode, name) {
  if (!mode && !name) return undefined;
  requireCondition(['all', 'package', 'security'].includes(mode) && (mode === 'all' ? !name : typeof name === 'string' && name.length <= 150 && packageName.test(name)),
    'Select an allowed maintenance action and, for a single review, its exact npm package.');
  return { mode, ...(name ? { name } : {}) };
}

export function verifyPreparedReport(report) {
  if (report.maintenanceMode === undefined && report.maintenancePackage === undefined && report.prepared === undefined) return undefined;
  const selection = maintenanceSelection(report.maintenanceMode, report.maintenancePackage);
  requireCondition(selection && Array.isArray(report.prepared) && report.prepared.length <= 100,
    'The discovered maintenance report is missing its verified package list.');
  const names = new Set();
  for (const entry of report.prepared) {
    requireCondition(entry && Object.keys(entry).length === 4 && typeof entry.name === 'string' && packageName.test(entry.name) &&
      !names.has(entry.name) && compatibleIncrease(entry.from, entry.to) && ['direct', 'transitive', 'security'].includes(entry.kind) &&
      (selection.mode === 'all' || entry.name === selection.name && (selection.mode === 'security') === (entry.kind === 'security')),
      'The discovered maintenance report has an invalid or out-of-scope version change.');
    names.add(entry.name);
  }
  return selection;
}

function directDeclarations(manifest) {
  return new Map(dependencyFields.flatMap(field => Object.entries(manifest[field] ?? {}).map(([name, spec]) => [name, { field, spec }])));
}

const installed = (snapshot, name) => snapshot.lock.packages?.['node_modules/' + name]?.version;

async function registryJson(name, suffix = '', fetcher = fetch) {
  requireCondition(packageName.test(name) && (!suffix || suffix === '/latest'), 'Unsupported official registry request.');
  const response = await retryEvidenceRead(fetcher, registry + encodeURIComponent(name) + suffix, {
    redirect: 'error', headers: { Accept: 'application/json', 'User-Agent': 'DALAYON-System-Updates' }, timeoutMs: 25000,
  });
  requireCondition(response.ok, 'Official registry evidence unavailable for ' + name + '.');
  const reader = response.body?.getReader();
  const maximum = 32 * 1024 * 1024;
  requireCondition(reader && !(Number(response.headers.get('content-length')) > maximum), 'Official registry evidence exceeds the supported size.');
  let length = 0;
  const pieces = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      requireCondition(length <= maximum, 'Official registry evidence exceeds the supported size.');
      pieces.push(value);
    }
  } finally { await reader.cancel().catch(() => undefined); }
  const data = JSON.parse(Buffer.concat(pieces, length).toString('utf8'));
  requireCondition(data?.name === name, 'Official registry package identity did not match.');
  return data;
}

function npmCli() {
  const bin = dirname(process.execPath);
  const candidates = [join(bin, 'node_modules', 'npm', 'bin', 'npm-cli.js'), join(bin, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')];
  const cli = candidates.find(existsSync);
  requireCondition(cli, 'The trusted Node distribution does not include its npm CLI.');
  return cli;
}

// Use only semver from the installed trusted npm distribution. No candidate
// code or dependency can execute in the privileged preparation coordinator.
function npmSatisfies(version, range) {
  return createRequire(npmCli())('semver').satisfies(version, range);
}

function resolverEnvironment(directory) {
  // The resolver never inherits GH_TOKEN, GITHUB_TOKEN, NODE_OPTIONS, npm
  // configuration, auth variables, or any other workflow credentials.
  const inherited = ['PATH', 'Path', 'SYSTEMROOT', 'SystemRoot', 'SYSTEMDRIVE', 'SystemDrive', 'COMSPEC', 'ComSpec', 'PATHEXT', 'PathExt'];
  return { ...Object.fromEntries(inherited.flatMap(name => process.env[name] ? [[name, process.env[name]]] : [])),
    HOME: directory, USERPROFILE: directory, TMPDIR: directory, TMP: directory, TEMP: directory, CI: 'true' };
}

function inResolver(snapshot, operation) {
  const directory = mkdtempSync(join(tmpdir(), 'dalayon-dependency-maintenance-'));
  try {
    const manifestFile = join(directory, 'package.json');
    const lockFile = join(directory, 'package-lock.json');
    const emptyUserConfig = join(directory, 'empty-user-npmrc');
    const emptyGlobalConfig = join(directory, 'empty-global-npmrc');
    writeFileSync(emptyUserConfig, '');
    writeFileSync(emptyGlobalConfig, '');
    writeFileSync(manifestFile, JSON.stringify(snapshot.manifest, null, 2));
    writeFileSync(lockFile, JSON.stringify(snapshot.lock, null, 2));
    const run = (args, accepted = [0]) => {
      const result = spawnSync(process.execPath, [npmCli(), ...args, '--ignore-scripts', '--registry=' + registry,
        '--userconfig=' + emptyUserConfig, '--globalconfig=' + emptyGlobalConfig, '--cache=' + join(directory, 'cache'),
        '--workspaces=false', '--no-fund', '--no-update-notifier', '--fetch-retries=1'], {
        cwd: directory, env: resolverEnvironment(directory), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 5 * 60 * 1000,
      });
      const diagnostics = String(result.stderr ?? '').split(/\r?\n/).filter(line => /^npm (?:error|ERR!)/.test(line)).slice(0, 12).join(' ').slice(0, 1200);
      requireCondition(!result.error && !result.signal && accepted.includes(result.status),
        'Isolated npm resolution or advisory scan failed. Review its compatibility separately.' + (diagnostics ? ' ' + diagnostics : ''));
      return result.stdout;
    };
    return operation(run, manifestFile, lockFile);
  } finally {
    const resolved = realpathSync(directory);
    requireCondition(dirname(resolved) === realpathSync(tmpdir()) && basename(resolved).startsWith('dalayon-dependency-maintenance-'),
      'The temporary resolver directory changed unexpectedly.');
    rmSync(resolved, { recursive: true, force: true, maxRetries: 3 });
  }
}

export function auditMaintenanceSnapshot(snapshot) {
  const report = inResolver(snapshot, run => JSON.parse(run(['audit', '--json', '--package-lock-only'], [0, 1])));
  requireCondition(report?.auditReportVersion === 2 && !report.error && report.vulnerabilities &&
    !Array.isArray(report.vulnerabilities) && report.metadata?.vulnerabilities?.total === Object.keys(report.vulnerabilities).length,
    'The maintenance audit did not return complete official advisories.');
  return report.vulnerabilities;
}

function affectedAdvisories(findings, snapshot, name, satisfies) {
  const finding = findings[name];
  const from = installed(snapshot, name);
  if (!finding?.fixAvailable || finding.name !== name || !stableVersion.test(from ?? '') || !Array.isArray(finding.nodes) ||
    !finding.nodes.length || !finding.nodes.every(path => snapshot.lock.packages?.[path]?.version === from) || !Array.isArray(finding.via)) return [];
  const advisories = finding.via.filter(value => value && typeof value === 'object' && value.name === name && value.dependency === name &&
    typeof value.range === 'string' && satisfies(from, value.range));
  // Do not infer a fix for an indirect advisory, a major-level remedy,
  // or a mixed resolved graph simply from an audit's suggestion.
  if (!advisories.length || finding.via.some(value => typeof value !== 'object' || !advisories.includes(value))) return [];
  if (finding.fixAvailable !== true && (finding.fixAvailable.name !== name || finding.fixAvailable.isSemVerMajor)) return [];
  return advisories;
}

function stillAffected(findings, name) {
  return Object.hasOwn(findings, name);
}

function versionWithCooldown(packument, version, now) {
  const released = Date.parse(packument.time?.[version] ?? '');
  return Number.isFinite(released) && released + cooldownMs <= now && packument.versions?.[version]?.name === packument.name &&
    packument.versions[version].version === version && !packument.versions[version].deprecated;
}

export async function discoverPreparedUpdates(snapshot, selection, {
  readRegistry = registryJson, audit = auditMaintenanceSnapshot, satisfies = npmSatisfies, now = Date.now(),
} = {}) {
  if (!selection) return [];
  const direct = directDeclarations(snapshot.manifest);
  const names = selection.mode === 'package' ? [selection.name] : [...direct.keys(), ...monitoredTransitive];
  if (selection.mode === 'package') requireCondition(direct.has(selection.name) || monitoredTransitive.includes(selection.name),
    'This package is outside the monitored dependency maintenance scope.');
  const prepared = [];
  if (selection.mode === 'all' || selection.mode === 'security') {
    const findings = await audit(snapshot);
    const securityNames = selection.mode === 'security' ? [selection.name] : Object.keys(findings).sort();
    for (const name of securityNames) {
      if (!packageName.test(name)) continue;
      const advisories = affectedAdvisories(findings, snapshot, name, satisfies);
      if (!advisories.length || direct.has(name) && !simpleDeclaration.test(direct.get(name).spec)) continue;
      const versions = await readRegistry(name);
      const from = installed(snapshot, name);
      const to = Object.keys(versions.versions ?? {}).filter(version => compatibleIncrease(from, version) &&
        versions.versions[version]?.name === name && versions.versions[version].version === version && !versions.versions[version].deprecated &&
        advisories.every(advisory => !satisfies(version, advisory.range))).sort(compareVersions)[0];
      if (to) prepared.push({ name, from, to, kind: 'security' });
    }
  }
  if (selection.mode !== 'security') {
    const pendingNames = [...new Set(names)].filter(name => !prepared.some(entry => entry.name === name) &&
      (!direct.has(name) || simpleDeclaration.test(direct.get(name).spec)) && stableVersion.test(installed(snapshot, name) ?? ''));
    for (let index = 0; index < pendingNames.length; index += 5) {
      const updates = await Promise.all(pendingNames.slice(index, index + 5).map(async name => {
        const latest = await readRegistry(name, '/latest');
        const from = installed(snapshot, name), to = latest.version;
        if (!compatibleIncrease(from, to) || latest.deprecated) return null;
        const metadata = await readRegistry(name);
        if (metadata['dist-tags']?.latest !== to || !versionWithCooldown(metadata, to, now)) return null;
        return { name, from, to, kind: direct.has(name) ? 'direct' : 'transitive' };
      }));
      prepared.push(...updates.filter(Boolean));
    }
  }
  return prepared.sort((left, right) => Number(right.kind === 'security') - Number(left.kind === 'security') || left.name.localeCompare(right.name));
}

function patchOverrides(value, name, from, to) {
  for (const [key, entry] of Object.entries(value ?? {})) {
    if (key === name && entry === from) value[key] = to;
    else if (entry && typeof entry === 'object' && !Array.isArray(entry)) patchOverrides(entry, name, from, to);
  }
}

function expectedManifest(snapshot, prepared) {
  const manifest = structuredClone(snapshot.manifest);
  const direct = directDeclarations(manifest);
  for (const entry of prepared) {
    const { name, from, to, kind } = entry;
    requireCondition(installed(snapshot, name) === from, 'Maintenance package baseline changed: ' + name + '.');
    const declaration = direct.get(name);
    requireCondition(kind === 'security' || (kind === 'direct' ? declaration : !declaration && monitoredTransitive.includes(name)),
      'Unexpected maintenance package scope: ' + name + '.');
    if (declaration) {
      requireCondition(simpleDeclaration.test(declaration.spec), 'Unsupported direct package declaration: ' + name + '.');
      const prefix = /^[~^]/.test(declaration.spec) ? declaration.spec[0] : '';
      manifest[declaration.field][name] = prefix + to;
    }
    if (kind === 'security') patchOverrides(manifest.overrides, name, from, to);
  }
  return manifest;
}

export function verifyMaintenanceScope(snapshot, candidate, prepared) {
  requireCondition(isDeepStrictEqual(candidate.manifest, expectedManifest(snapshot, prepared)), 'Maintenance modified the package manifest outside its exact selected versions.');
  const selected = new Map(prepared.map(entry => [entry.name, entry.to]));
  for (const name of directDeclarations(snapshot.manifest).keys()) requireCondition(installed(candidate, name) === (selected.get(name) ?? installed(snapshot, name)),
    'Maintenance changed an unrelated direct dependency: ' + name + '.');
  for (const entry of prepared) requireCondition(installed(candidate, entry.name) === entry.to, 'The exact selected dependency could not be resolved: ' + entry.name + '.');
  for (const [path, entry] of Object.entries(candidate.lock.packages ?? {})) {
    const before = snapshot.lock.packages?.[path];
    if (!path || !before || before.version === entry.version || before.name !== entry.name) continue;
    requireCondition(!stableVersion.test(before.version) || !stableVersion.test(entry.version) || before.version.split('.')[0] === entry.version.split('.')[0],
      'Maintenance would introduce a transitive major change at ' + path + '. Review individually.');
  }
}

export async function resolvePreparedUpdates(snapshot, prepared, { audit = auditMaintenanceSnapshot } = {}) {
  if (!prepared.length) return snapshot;
  const manifest = expectedManifest(snapshot, prepared);
  const temporaryManifest = structuredClone(manifest);
  const direct = directDeclarations(temporaryManifest);
  const selected = new Map(prepared.map(entry => [entry.name, entry.to]));
  // Freeze every existing root dependency at its selected or current locked
  // version for npm's resolution. Restore the real declaration ranges only
  // after the exact resulting lock has been checked.
  for (const [name, { field }] of direct) {
    const version = selected.get(name) ?? installed(snapshot, name);
    requireCondition(stableVersion.test(version ?? ''), 'The locked direct baseline is not a stable version: ' + name + '.');
    temporaryManifest[field][name] = version;
  }
  const candidate = inResolver({ manifest: temporaryManifest, lock: snapshot.lock }, (run, _manifestFile, lockFile) => {
    run(['install', '--package-lock-only', '--no-audit', '--lockfile-version=3']);
    const transitive = prepared.filter(entry => !direct.has(entry.name)).map(entry => entry.name);
    if (transitive.length) run(['update', ...transitive, '--package-lock-only', '--no-audit', '--lockfile-version=3']);
    const lock = JSON.parse(readFileSync(lockFile, 'utf8'));
    for (const field of dependencyFields) {
      if (Object.hasOwn(manifest, field)) lock.packages[''][field] = manifest[field];
      else delete lock.packages[''][field];
    }
    return { manifest, lock };
  });
  verifyMaintenanceScope(snapshot, candidate, prepared);
  const security = prepared.filter(entry => entry.kind === 'security');
  if (security.length) {
    const findings = await audit(candidate);
    requireCondition(security.every(entry => !stillAffected(findings, entry.name)), 'The official audit still reports a selected security finding after resolution.');
  }
  return candidate;
}

// At approval verify the same recorded targets, not a newer available release.
// A changed audit, incompatible resolver result or differing locked candidate
// fails closed in the caller before staging can advance.
export async function verifyPreparedEvidence(snapshot, prepared, {
  readRegistry = registryJson, audit = auditMaintenanceSnapshot, satisfies = npmSatisfies, now = Date.now(),
} = {}) {
  const security = prepared.some(entry => entry.kind === 'security');
  const findings = security ? await audit(snapshot) : {};
  for (const entry of prepared) {
    requireCondition(installed(snapshot, entry.name) === entry.from, 'Maintenance baseline changed: ' + entry.name + '.');
    const packument = await readRegistry(entry.name);
    if (entry.kind === 'security') {
      const advisories = affectedAdvisories(findings, snapshot, entry.name, satisfies);
      requireCondition(advisories.length && advisories.every(advisory => !satisfies(entry.to, advisory.range)) &&
        packument.versions?.[entry.to]?.name === entry.name && packument.versions[entry.to].version === entry.to && !packument.versions[entry.to].deprecated,
      'Could not reconfirm the recorded security patch: ' + entry.name + '.');
    } else requireCondition(versionWithCooldown(packument, entry.to, now), 'Could not reconfirm an eligible stable maintenance release: ' + entry.name + '.');
  }
}
