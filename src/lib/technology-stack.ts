import { Buffer } from 'node:buffer';
import { compareStableVersions, gitCommit, stableVersion, systemUpdateRepository } from './system-updates.ts';
import type { V4RegistryResult } from './tinacms-v4';

export type TechnologyDependency = {
  name: string; kind: 'Runtime' | 'Development'; spec: string; installed?: string;
};

export type TechnologyStackBuild = {
  dependencies: TechnologyDependency[];
  transitiveCount: number;
  nodeEngine?: string;
  incomplete: boolean;
};

type VersionState = 'current' | 'available' | 'ahead' | 'unknown';
type Change = 'major' | 'minor' | 'patch';
type Reader = (url: string) => Promise<V4RegistryResult>;

export type TechnologyVersion = {
  name: string; installed?: string; latest?: string; state: VersionState; change?: Change; releaseUrl?: string;
};

export type TechnologyDependencyStatus = TechnologyDependency & TechnologyVersion & {
  path: 'batch' | 'major' | 'tina' | 'typescript' | 'unverified';
  releasedAt?: string;
  eligibleAt?: string;
  cooldownState: 'waiting' | 'eligible' | 'unknown' | 'not-applicable';
};

export type ActionVersion = TechnologyVersion & { pins: string[]; workflows: string[]; latestCommit?: string };
export type NodeVersion = TechnologyVersion & { configured: string[]; engine?: string; supported: boolean | undefined; activeLts?: string; configuredLatest?: string };
export type TechnologyStackStatus = {
  checkedAt: string; mainSha?: string; dependencies: TechnologyDependencyStatus[]; transitiveCount: number;
  node: NodeVersion; actions: ActionVersion[]; actionsComplete: boolean; incomplete: boolean;
};

const repoApi = `https://api.github.com/repos/${systemUpdateRepository}`;
const github = `https://github.com/${systemUpdateRepository}`;
const nodeReleaseIndex = 'https://nodejs.org/dist/index.json';
const nodeSchedule = 'https://raw.githubusercontent.com/nodejs/Release/main/schedule.json';
const maxWorkflows = 40;

/** The known official first-party Actions release endpoints may use the repository read token. */
export function officialActionReleaseEndpoint(url: URL) {
  return url.origin === 'https://api.github.com' && !url.username && !url.password && !url.hash && !url.search &&
    /^\/repos\/actions\/(?:checkout|setup-node|upload-artifact|download-artifact)\/(?:releases\/latest|commits\/v\d{1,9}\.\d{1,9}\.\d{1,9})$/.test(url.pathname);
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function versionState(installed?: string, latest?: string): { state: VersionState; change?: Change } {
  if (!installed || !latest) return { state: 'unknown' };
  const difference = compareStableVersions(latest, installed);
  if (difference === 0) return { state: 'current' };
  if (difference < 0) return { state: 'ahead' };
  const [major, minor] = installed.split('.');
  const [nextMajor, nextMinor] = latest.split('.');
  return { state: 'available', change: major !== nextMajor ? 'major' : minor !== nextMinor ? 'minor' : 'patch' };
}

function releasePath(dependency: TechnologyDependency, change: Change | undefined, latest?: string): TechnologyDependencyStatus['path'] {
  if (!change || !dependency.installed || !latest) return 'unverified';
  const before = Number(dependency.installed.split('.')[0]);
  const after = Number(latest.split('.')[0]);
  if (change !== 'major') return 'batch';
  if (['tinacms', '@tinacms/tinacms'].includes(dependency.name) && before < 4 && after >= 4) return 'tina';
  if (dependency.name === 'typescript' && before < 7 && after >= 7) return 'typescript';
  return 'major';
}

// The npm version-update cooldown is configured explicitly for this project.
// Individual security updates still use the security advisory workflow.
export const npmVersionCooldownDays = 3;

export function npmReleaseCooldown(latest: string, packument: unknown, checkedAt: string): Pick<TechnologyDependencyStatus, 'releasedAt' | 'eligibleAt' | 'cooldownState'> {
  const tags = record(packument)['dist-tags'];
  if (tags !== undefined && record(tags).latest !== latest) return { cooldownState: 'unknown' };
  const publication = record(record(packument).time)[latest];
  const released = typeof publication === 'string' ? Date.parse(publication) : NaN;
  const now = Date.parse(checkedAt);
  if (!Number.isFinite(released) || !Number.isFinite(now) || released > now + 5 * 60 * 1000) return { cooldownState: 'unknown' };
  const eligible = released + npmVersionCooldownDays * 24 * 60 * 60 * 1000;
  return { releasedAt: new Date(released).toISOString(), eligibleAt: new Date(eligible).toISOString(), cooldownState: eligible > now ? 'waiting' : 'eligible' };
}

async function dependencyStatus(dependency: TechnologyDependency, read: Reader, checkedAt: string): Promise<TechnologyDependencyStatus> {
  const response = await read(`https://registry.npmjs.org/${encodeURIComponent(dependency.name)}/latest`);
  const metadata = response.state === 'ok' ? record(response.data) : {};
  const latest = metadata.name === dependency.name ? stableVersion(metadata.version) : undefined;
  const result = versionState(dependency.installed, latest);
  let timing: Pick<TechnologyDependencyStatus, 'releasedAt' | 'eligibleAt' | 'cooldownState'> = { cooldownState: 'not-applicable' };
  if (result.state === 'available' && latest) {
    // Version-specific registry responses omit publication times. The bounded
    // packument reader retains only release tags and publication evidence.
    const times = await read(`https://registry.npmjs.org/${encodeURIComponent(dependency.name)}`);
    const packument = times.state === 'ok' ? record(times.data) : {};
    timing = packument.name === dependency.name ? npmReleaseCooldown(latest, packument, checkedAt) : { cooldownState: 'unknown' };
  } else if (result.state === 'unknown') timing = { cooldownState: 'unknown' };
  return { ...dependency, latest, ...result, ...timing, path: releasePath(dependency, result.change, latest),
    releaseUrl: latest ? `https://www.npmjs.com/package/${dependency.name}/v/${latest}` : undefined };
}

async function readRepositoryText(path: string, sha: string, read: Reader): Promise<string | undefined> {
  const response = await read(`${repoApi}/contents/${path}?ref=${sha}`);
  const file = response.state === 'ok' ? record(response.data) : {};
  if (file.type !== 'file' || file.path !== path || file.encoding !== 'base64' || typeof file.content !== 'string' ||
      file.content.length > 170_000 || typeof file.size !== 'number' || !Number.isSafeInteger(file.size) || file.size < 0 || file.size > 120_000) return undefined;
  const encoded = file.content.replace(/\s/g, '');
  if (!/^[a-z0-9+/]*={0,2}$/i.test(encoded)) return undefined;
  const raw = Buffer.from(encoded, 'base64');
  if (raw.length !== file.size) return undefined;
  return raw.toString('utf8');
}

type ActionPin = { name: string; pin: string; tag?: string; workflow: string };
type ConfigSnapshot = { node: string[]; pins: ActionPin[]; complete: boolean; nodeComplete: boolean };

export function parseStackConfiguration(netlify: string | undefined, workflows: Record<string, string>, dockerfile?: string): ConfigSnapshot {
  const node = new Set<string>();
  const pins: ActionPin[] = [];
  const netlifyVersion = netlify && /^\s*NODE_VERSION\s*=\s*['"](\d{1,3}(?:\.\d{1,9}\.\d{1,9})?)['"]\s*(?:#.*)?$/m.exec(netlify)?.[1];
  if (netlifyVersion) node.add(`Netlify build: ${netlifyVersion}`);
  const dockerNode = dockerfile && /^FROM\s+node:(\d{1,3}(?:\.\d{1,9}\.\d{1,9})?)(?:-[a-z0-9-]+)?(?:\s+AS\s+[a-z0-9_-]+)?\s*$/im.exec(dockerfile)?.[1];
  if (dockerNode) node.add(`Gmail worker image: ${dockerNode}`);
  let nodeComplete = Boolean(netlifyVersion && dockerNode) && Object.keys(workflows).length > 0;
  let complete = nodeComplete;
  for (const [path, workflow] of Object.entries(workflows)) {
    for (const line of workflow.split(/\r?\n/)) {
      if (/^\s*node-version\s*:/.test(line)) {
        const version = /^\s*node-version\s*:\s*['"]?(\d{1,3}(?:\.\d{1,9}\.\d{1,9})?)['"]?\s*(?:#.*)?$/.exec(line)?.[1];
        if (version) node.add(`GitHub CI: ${version}`);
        // The trusted candidate-runtime review intentionally receives its test target as an input.
        else if (!/(?:\/review-node-runtime|\/review-github-actions)\.yml$/.test(path)) nodeComplete = false;
      }
      if (!/^\s*(?:-\s*)?uses\s*:/.test(line)) continue;
      // Actions may use local or container references. Those are not GitHub release pins.
      const match = /^\s*(?:-\s*)?uses\s*:\s*['"]?([a-z0-9_.-]+\/[a-z0-9_.-]+)@([a-z0-9_.\/-]+)['"]?\s*(?:#\s*(v\d+\.\d+\.\d+)\b.*)?$/i.exec(line);
      if (!match) {
        if (!/^\s*(?:-\s*)?uses\s*:\s*['"]?(?:\.\/|docker:\/\/)/.test(line)) complete = false;
        continue;
      }
      if (!gitCommit(match[2])) complete = false;
      pins.push({ name: match[1], pin: match[2], tag: match[3], workflow: path });
    }
  }
  if (![...node].some(item => item.startsWith('GitHub CI:'))) nodeComplete = false;
  if (!pins.length) complete = false;
  return { node: [...node].sort(), pins, complete: complete && nodeComplete, nodeComplete };
}

async function readStackConfiguration(mainSha: string | undefined, read: Reader): Promise<ConfigSnapshot> {
  if (!mainSha || !gitCommit(mainSha)) return { node: [], pins: [], complete: false, nodeComplete: false };
  const [netlify, dockerfile, workflowResult] = await Promise.all([
    readRepositoryText('netlify.toml', mainSha, read),
    readRepositoryText('infra/gmail-push/Dockerfile', mainSha, read),
    read(`${repoApi}/contents/.github/workflows?ref=${mainSha}`),
  ]);
  const entries = workflowResult.state === 'ok' && Array.isArray(workflowResult.data) ? workflowResult.data.map(record) : [];
  const workflowFiles = entries.filter(file => file.type === 'file' && typeof file.path === 'string' && /\.ya?ml$/i.test(file.path));
  const paths = workflowFiles.filter(file => /^\.github\/workflows\/[a-z0-9_.-]{1,100}\.ya?ml$/i.test(String(file.path)))
    .map(file => String(file.path));
  if (!paths.length || paths.length > maxWorkflows) return { ...parseStackConfiguration(netlify, {}, dockerfile), complete: false, nodeComplete: false };
  const files = await Promise.all(paths.map(async path => [path, await readRepositoryText(path, mainSha, read)] as const));
  const snapshot = parseStackConfiguration(netlify, Object.fromEntries(files.filter((entry): entry is readonly [string, string] => entry[1] !== undefined)), dockerfile);
  const allFiles = paths.length === workflowFiles.length && files.every(([, text]) => text !== undefined);
  return { ...snapshot, complete: snapshot.complete && allFiles, nodeComplete: snapshot.nodeComplete && allFiles };
}

export function evaluateNodeRelease(configured: string[], engine: string | undefined, releaseData: unknown, scheduleData: unknown,
  checkedAt: string): NodeVersion {
  const majors = [...new Set(configured.map(value => /^.+: (\d{1,3})(?:\.\d+\.\d+)?$/.exec(value)?.[1]).filter(Boolean))];
  const configuredMajor = majors.length === 1 ? majors[0] : undefined;
  const today = checkedAt.slice(0, 10);
  const schedule = record(scheduleData);
  const active = (major: string) => {
    const row = record(schedule[`v${major}`]);
    const lts = typeof row.lts === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.lts) ? row.lts : undefined;
    const end = typeof row.end === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.end) ? row.end : undefined;
    return lts && end ? lts <= today && today < end : undefined;
  };
  const stableLts = array(releaseData).map(record).flatMap(row => {
    const version = typeof row.version === 'string' && row.version.startsWith('v') ? stableVersion(row.version.slice(1)) : undefined;
    return version && typeof row.lts === 'string' && row.lts && active(version.split('.')[0]) === true ? [version] : [];
  }).sort(compareStableVersions);
  const latest = stableLts.at(-1);
  const configuredLatest = configuredMajor ? stableLts.filter(version => version.split('.')[0] === configuredMajor).at(-1) : undefined;
  // These are configured runtime selectors, not a claim about the serverless provider's exact patch.
  const exactPins = [...new Set(configured.map(value => /^.+: (\d+\.\d+\.\d+)$/.exec(value)?.[1]).filter(Boolean))];
  const installed = configuredMajor && exactPins.length === 1 && configured.every(value => /: \d+\.\d+\.\d+$/.test(value)) ? exactPins[0] :
    configuredMajor ? `${configuredMajor}.0.0` : undefined;
  const state = !configuredMajor || !latest ? { state: 'unknown' as const } : exactPins.length === 1 && configured.every(value => /: \d+\.\d+\.\d+$/.test(value)) ? versionState(installed, latest) :
    Number(configuredMajor) === Number(latest.split('.')[0]) ? { state: 'current' as const } : Number(configuredMajor) < Number(latest.split('.')[0]) ? { state: 'available' as const, change: 'major' as const } : { state: 'ahead' as const };
  return { name: 'Node.js', configured, engine, supported: configuredMajor ? active(configuredMajor) : undefined,
    installed: exactPins.length === 1 && configured.every(value => /: \d+\.\d+\.\d+$/.test(value)) ? installed : undefined,
    latest, configuredLatest, activeLts: latest, ...state, releaseUrl: latest ? `https://nodejs.org/en/blog/release/v${latest}` : undefined };
}

async function resolveTagCommit(name: string, tag: string, read: Reader) {
  const response = await read(`https://api.github.com/repos/${name}/commits/${encodeURIComponent(tag)}`);
  return response.state === 'ok' ? gitCommit(record(response.data).sha) : undefined;
}

async function actionStatus(name: string, pins: ActionPin[], read: Reader): Promise<ActionVersion> {
  const distinct = [...new Set(pins.map(pin => pin.pin))];
  const tags = [...new Set(pins.flatMap(pin => pin.tag ? [pin.tag] : []))];
  const response = await read(`https://api.github.com/repos/${name}/releases/latest`);
  const release = response.state === 'ok' ? record(response.data) : {};
  const tag = typeof release.tag_name === 'string' && release.tag_name.startsWith('v') && release.draft === false && release.prerelease === false ? release.tag_name : undefined;
  const latest = tag ? stableVersion(tag.slice(1)) : undefined;
  const [latestCommit, annotatedCommit] = await Promise.all([
    latest && tag ? resolveTagCommit(name, tag, read) : Promise.resolve(undefined),
    tags.length === 1 && /^v\d+\.\d+\.\d+$/.test(tags[0]) && tags[0] !== tag ? resolveTagCommit(name, tags[0], read) : Promise.resolve(undefined),
  ]);
  const singlePin = distinct.length === 1 ? gitCommit(distinct[0]) : undefined;
  const installed = singlePin && latest && latestCommit === singlePin ? latest : singlePin && annotatedCommit === singlePin ? stableVersion(tags[0]?.slice(1)) : undefined;
  // A comment is never treated as release proof. Require the upstream tag's exact commit.
  return { name, installed, latest, latestCommit, pins: distinct, workflows: [...new Set(pins.map(pin => pin.workflow))].sort(),
    ...versionState(installed, latestCommit ? latest : undefined), releaseUrl: latest && tag ? `https://github.com/${name}/releases/tag/${tag}` : undefined };
}

/** Read official release evidence with no mutation, no third-party credentials, and a bounded inventory. */
export async function loadTechnologyStackStatus(build: TechnologyStackBuild, currentMain: string | undefined, read: Reader,
  checkedAt = new Date().toISOString()): Promise<TechnologyStackStatus> {
  const [dependencies, config, nodeReleases, schedule] = await Promise.all([
    Promise.all(build.dependencies.map(dependency => dependencyStatus(dependency, read, checkedAt))),
    readStackConfiguration(currentMain, read), read(nodeReleaseIndex), read(nodeSchedule),
  ]);
  const nodeEvidence = evaluateNodeRelease(config.node, build.nodeEngine, nodeReleases.state === 'ok' ? nodeReleases.data : undefined,
    schedule.state === 'ok' ? schedule.data : undefined, checkedAt);
  const node: NodeVersion = config.nodeComplete ? nodeEvidence : { ...nodeEvidence, state: 'unknown', change: undefined, supported: undefined };
  const actionGroups = new Map<string, ActionPin[]>();
  for (const pin of config.pins) actionGroups.set(pin.name, [...(actionGroups.get(pin.name) ?? []), pin]);
  const actions = await Promise.all([...actionGroups.entries()].slice(0, 25).map(([name, pins]) => actionStatus(name, pins, read)));
  const actionsComplete = config.complete && actionGroups.size <= 25 && actions.every(action => action.state !== 'unknown');
  return { checkedAt, mainSha: currentMain, dependencies, transitiveCount: build.transitiveCount, node, actions, actionsComplete,
    incomplete: build.incomplete || !config.complete || !actionsComplete || node.state === 'unknown' || dependencies.some(dependency => dependency.state === 'unknown') };
}

export const managedTechnologyServices = [
  { name: 'TinaCloud', detail: 'CMS hosting and authentication', url: 'https://app.tina.io/' },
  { name: 'Netlify', detail: 'Hosting, build image, functions, forms and storage', url: 'https://app.netlify.com/' },
  { name: 'Klaviyo', detail: 'Newsletter and marketing API', url: 'https://www.klaviyo.com/' },
  { name: 'Cal.com', detail: 'Booking API and calendar integrations', url: 'https://app.cal.com/' },
  { name: 'Google Cloud and Gmail', detail: 'Gmail API and background synchronization', url: 'https://console.cloud.google.com/' },
  { name: 'GitHub and Dependabot', detail: 'Repository, security and workflow services', url: github + '/settings' },
] as const;
