import { createHash } from 'node:crypto';
import { compareStableVersions, stableVersion, typescriptMigrationPackages, type SystemUpdateBuild } from './system-updates.ts';
import type { V4RegistryResult } from './tinacms-v4.ts';

export const typescriptMigrationIssues = [
  { label: 'Netlify compiler API compatibility', repository: 'netlify/cli', number: 13505, required: true },
  { label: 'ts-api-utils TypeScript 7 support', repository: 'typescript-eslint/ts-api-utils', number: 1051, required: true },
  { label: 'Astro content mapper diagnostics', repository: 'withastro/astro', number: 18219, required: false },
].map(issue => ({ ...issue,
  url: `https://github.com/${issue.repository}/issues/${issue.number}`,
  apiUrl: `https://api.github.com/repos/${issue.repository}/issues/${issue.number}`,
}));

type Reader = (url: string) => Promise<V4RegistryResult>;
type PeerSupport = 'accepts' | 'excludes' | 'undeclared' | 'unknown';
export type TypeScriptMigrationPackage = {
  name: string;
  group: 'Astro' | 'Netlify' | 'Compiler';
  installed: string[];
  installedPeers?: { version: string; peer: string }[];
  latest?: string;
  peer?: string;
  peerSupport: PeerSupport;
  dependencySpecs?: { name: string; spec: string }[];
  releaseUrl?: string;
};
export type TypeScriptMigrationIssue = {
  label: string;
  url: string;
  state: 'open' | 'closed' | 'unknown';
  closedReason?: 'completed' | 'not_planned' | 'duplicate';
};
export type TypeScriptMigrationStatus = {
  state: 'waiting' | 'review' | 'unknown' | 'installed';
  checkedAt: string;
  installed?: string;
  target?: string;
  latestTypeScript?: string;
  packages: TypeScriptMigrationPackage[];
  upstream: TypeScriptMigrationIssue[];
  blockers: string[];
  checkerRouteBlockers: string[];
  candidateRoute?: 'checker' | 'mapper';
  guidance: string;
  reviewAvailable: boolean;
  incomplete: boolean;
  revision: string;
  prepareAllowed: boolean;
};

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function boundedRange(value: unknown) {
  return typeof value === 'string' && value.length > 0 && value.length <= 150 && !/[\u0000-\u001f\u007f]/.test(value) ? value : undefined;
}

export function isTypeScript7Version(value: unknown): value is string {
  return Boolean(stableVersion(value)?.startsWith('7.'));
}

// This is deliberately limited to familiar stable npm range syntax. A range
// accepting a version is a declaration to inspect, never proof of runtime or
// compiler API compatibility. Unfamiliar constraints remain unknown.
export function typeScriptPeerSupport(range: unknown, target: string | undefined): PeerSupport {
  if (range === undefined) return 'undeclared';
  const declaration = boundedRange(range);
  if (!declaration || !target || !stableVersion(target)) return 'unknown';
  const alternatives = declaration.split('||').map(alternative => {
    const text = alternative.trim();
    if (text === '*') return true;
    const caret = /^\^([1-9]\d{0,8}\.\d{1,9}\.\d{1,9})$/.exec(text)?.[1];
    if (caret) return caret.split('.')[0] === target.split('.')[0] && compareStableVersions(target, caret) >= 0;
    if (stableVersion(text)) return compareStableVersions(target, text) === 0;
    const clauses = text.split(/\s+/);
    const tests = clauses.map(clause => {
      const match = /^(>=|<=|>|<|=)(\d{1,9})(?:\.(\d{1,9}))?(?:\.(\d{1,9}))?$/.exec(clause);
      if (!match) return undefined;
      const [, operator, major, minor, patch] = match;
      // Strict > and inclusive <= of a partial version have npm-specific
      // upper-bound expansion; unfamiliar partial forms must not give a pass.
      if ((!minor || !patch) && ['>', '<=', '='].includes(operator)) return undefined;
      const comparison = compareStableVersions(target, `${major}.${minor ?? '0'}.${patch ?? '0'}`);
      if (operator === '>=') return comparison >= 0;
      if (operator === '<=') return comparison <= 0;
      if (operator === '>') return comparison > 0;
      if (operator === '<') return comparison < 0;
      return comparison === 0;
    });
    return tests.some(test => test === undefined) ? undefined : tests.every(Boolean);
  });
  if (alternatives.some(alternative => alternative === undefined)) return 'unknown';
  return alternatives.some(Boolean) ? 'accepts' : 'excludes';
}

const monitoredNames = new Set<string>(typescriptMigrationPackages.map(({ name }) => name));
function packageMetadata(result: V4RegistryResult, name: string) {
  const metadata = result.state === 'ok' ? object(result.data) : {};
  return metadata.name === name && stableVersion(metadata.version) ? metadata : {};
}

async function safeRead(read: Reader, url: string): Promise<V4RegistryResult> {
  try { return await read(url); }
  catch { return { state: 'unavailable' }; }
}

function packageCheck(build: SystemUpdateBuild, descriptor: typeof typescriptMigrationPackages[number], result: V4RegistryResult, target: string | undefined): TypeScriptMigrationPackage {
  const { name, group } = descriptor;
  const locked = build.typescriptToolchain?.packages[name] ?? [];
  const installed = [...new Set(locked.map(entry => entry.version))];
  const installedPeers = locked.flatMap(entry => entry.peer ? [{ version: entry.version, peer: entry.peer }] : []);
  // Preserve the earlier compiler snapshot for already-built callers/fixtures.
  if (build.compiler && !locked.length) {
    if (name === 'typescript') installed.push(build.compiler.typescript);
    if (name === '@astrojs/check') {
      installed.push(build.compiler.checkerVersion);
      installedPeers.push({ version: build.compiler.checkerVersion, peer: build.compiler.checkerPeer });
    }
  }
  const metadata = packageMetadata(result, name);
  const latest = stableVersion(metadata.version);
  const rawPeer = object(metadata.peerDependencies).typescript;
  const peer = boundedRange(rawPeer);
  const dependencySpecs = [...new Map(['dependencies', 'optionalDependencies', 'peerDependencies'].flatMap(section =>
    Object.entries(object(metadata[section])).flatMap(([dependency, value]) => {
      const spec = boundedRange(value);
      return monitoredNames.has(dependency) && spec ? [[dependency, { name: dependency, spec }] as const] : [];
    }))).values()].sort((a, b) => a.name.localeCompare(b.name));
  const peerSupport = latest ? typeScriptPeerSupport(rawPeer, target) : 'unknown';
  return { name, group, installed, ...(installedPeers.length ? { installedPeers } : {}), latest, peer,
    peerSupport, ...(dependencySpecs.length ? { dependencySpecs } : {}),
    releaseUrl: latest ? `https://www.npmjs.com/package/${name}/v/${latest}` : undefined };
}

function issueCheck(issue: typeof typescriptMigrationIssues[number], result: V4RegistryResult): TypeScriptMigrationIssue {
  const metadata = result.state === 'ok' ? object(result.data) : {};
  const verified = metadata.number === issue.number && metadata.html_url === issue.url &&
    metadata.repository_url === `https://api.github.com/repos/${issue.repository}` && !Object.hasOwn(metadata, 'pull_request');
  const state = verified && (metadata.state === 'open' || metadata.state === 'closed') ? metadata.state : 'unknown';
  const reason = metadata.state_reason;
  const closedReason = state === 'closed' && (reason === 'completed' || reason === 'not_planned' || reason === 'duplicate') ? reason : undefined;
  return { label: issue.label, url: issue.url, state, ...(closedReason ? { closedReason } : {}) };
}

/** Collect bounded official stable-release and public issue evidence. This
 * cannot install, alter or approve a dependency. The exact migration branch
 * must still pass locked installation and the full compatibility suite. */
export async function loadTypeScriptMigrationStatus(
  build: SystemUpdateBuild, read: Reader, requestedTarget?: string,
  checkedAt = new Date().toISOString(), fallbackTarget?: string,
): Promise<TypeScriptMigrationStatus> {
  const [registry, issueResults] = await Promise.all([
    Promise.all(typescriptMigrationPackages.map(({ name }) => safeRead(read, `https://registry.npmjs.org/${encodeURIComponent(name)}/latest`))),
    Promise.all(typescriptMigrationIssues.map(issue => safeRead(read, issue.apiUrl))),
  ]);
  const latestTypeScript = stableVersion(packageMetadata(registry[0], 'typescript').version);
  const target = requestedTarget !== undefined ? (isTypeScript7Version(requestedTarget) ? requestedTarget : undefined)
    : isTypeScript7Version(latestTypeScript) ? latestTypeScript : isTypeScript7Version(fallbackTarget) ? fallbackTarget : undefined;
  const installed = stableVersion(build.typescriptToolchain?.rootTypeScript ?? build.compiler?.typescript);
  const packages = typescriptMigrationPackages.map((descriptor, index) => packageCheck(build, descriptor, registry[index], target));
  const upstream = typescriptMigrationIssues.map((issue, index) => issueCheck(issue, issueResults[index]));
  const checker = packages.find(entry => entry.name === '@astrojs/check')!;
  const blockers: string[] = [];
  const checkerRouteBlockers: string[] = [];
  if (target) {
    for (const [index, entry] of packages.entries()) {
      const descriptor = typescriptMigrationPackages[index];
      if ('experimental' in descriptor || entry.peerSupport !== 'excludes') continue;
      (entry.group === 'Astro' ? checkerRouteBlockers : blockers).push(`${entry.name} ${entry.latest} declares TypeScript support outside ${target} (${entry.peer}).`);
    }
    if (checker.peerSupport === 'unknown' && checker.installedPeers?.some(entry => typeScriptPeerSupport(entry.peer, target) === 'excludes')) {
      checkerRouteBlockers.push('The installed Astro checker excludes the target compiler; the latest peer support could not be verified.');
    }
  }
  for (const [index, issue] of upstream.entries()) {
    if (!typescriptMigrationIssues[index].required) continue;
    if (issue.state === 'open') blockers.push(`${issue.label}: upstream issue is open.`);
    else if (issue.state === 'closed' && issue.closedReason !== 'completed') blockers.push(`${issue.label}: issue closure does not identify completed work; review a supported resolution.`);
  }
  const baselineIncomplete = !installed || !target || target !== latestTypeScript || checker.peerSupport !== 'accepts' && checker.peerSupport !== 'excludes';
  const missingPackage = ({ latest, peerSupport }: TypeScriptMigrationPackage) => !latest || peerSupport === 'unknown';
  const requiredIncomplete = baselineIncomplete || packages.some((entry, index) => !('experimental' in typescriptMigrationPackages[index]) && missingPackage(entry)) ||
    upstream.some((issue, index) => typescriptMigrationIssues[index].required && issue.state === 'unknown');
  const incomplete = baselineIncomplete || packages.some(missingPackage) || upstream.some(issue => issue.state === 'unknown');
  const mapper = packages.find(entry => entry.name === '@astrojs/ts-content-mapper')!;
  const mapperIssue = upstream.find(issue => issue.url === 'https://github.com/withastro/astro/issues/18219');
  // The official mapper is a separate diagnostic route. Its stable release and
  // a completed mapper issue are evidence for proposing that route, not for
  // declaring it compatible. Netlify blockers and the full candidate QA apply
  // to both routes. Ignore direct checker/Volar exclusions only for preparing
  // a reviewed mapper candidate, never for an automatic approval.
  const checkerRoute = checker.peerSupport === 'accepts' && !checkerRouteBlockers.length;
  const mapperRoute = !incomplete && Boolean(mapper.latest) && ['accepts', 'undeclared'].includes(mapper.peerSupport) &&
    mapperIssue?.state === 'closed' && mapperIssue.closedReason === 'completed';
  const candidateRoute = checkerRoute ? 'checker' : mapperRoute ? 'mapper' : undefined;
  if (!candidateRoute) blockers.push(...checkerRouteBlockers);
  const eligibleTarget = Boolean(installed && target && isTypeScript7Version(target) && Number(installed.split('.')[0]) < 7 && target === latestTypeScript && compareStableVersions(target, installed) > 0);
  const prepareAllowed = eligibleTarget && !blockers.length && !requiredIncomplete && Boolean(candidateRoute);
  const reviewAvailable = prepareAllowed || packages.some(entry => entry.name !== 'typescript' && entry.latest &&
    entry.installed.some(version => stableVersion(version) && compareStableVersions(entry.latest!, version) > 0)) ||
    upstream.some(issue => issue.state === 'closed');
  const installedMajor = Boolean(installed && Number(installed.split('.')[0]) >= 7);
  const state = installedMajor ? 'installed' : blockers.length ? 'waiting' : prepareAllowed ? 'review' : 'unknown';
  const guidance = installedMajor
    ? 'TypeScript 7 or a later compiler is installed in this build. Use exact QA, staging and release receipts to confirm the approved release.'
    : prepareAllowed
    ? `Official metadata supports preparing an isolated TypeScript 7 candidate for review using the ${candidateRoute === 'mapper' ? 'official Astro content mapper' : 'compatible Astro checker'}. The full website, TinaCMS and Netlify suite, security checks and owner approval are required before staging.`
    : blockers.length
      ? `Waiting for upstream compatibility. ${reviewAvailable ? 'New release or issue evidence is available for review. ' : ''}${candidateRoute === 'mapper' ? 'The official Astro content mapper supplies a possible migration review route when the remaining tooling blockers are resolved. ' : ''}Recheck the toolchain together and run full website, TinaCMS and Netlify QA before staging.`
      : 'Compatibility evidence is incomplete for the exact latest stable TypeScript 7 target. Review the official metadata and retry before preparing any migration.';
  // Hash only normalized compatibility evidence. Scheduled scans with the same
  // evidence keep the same notification key; release/range/issue changes prompt
  // re-review independently of the earlier failed Dependabot run.
  const revision = createHash('sha256').update(JSON.stringify({ installed, target, latestTypeScript, packages, upstream, blockers, checkerRouteBlockers, candidateRoute, incomplete })).digest('hex');
  return { state, checkedAt, installed, target, latestTypeScript, packages, upstream, blockers, checkerRouteBlockers, candidateRoute, guidance, reviewAvailable, incomplete, revision, prepareAllowed };
}
