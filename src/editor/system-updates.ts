import {
  compareStableVersions, gitCommit, stableVersion, systemUpdateBranch, systemUpdatePackages,
  systemUpdatePreview, systemUpdateRepository, systemUpdateWorkflow, type SystemUpdateBuild,
} from '../lib/system-updates';
import { Buffer } from 'node:buffer';
import {
  evaluateTinaV4ReleaseStatus, isTinaV4Stable, readSystemUpdateJson, tinaV4CorePackages, tinaV4RegistryUrl,
  type V4RegistryResult, type V4ReleaseStatus, type V4Release,
} from '../lib/tinacms-v4';

const githubApi = `https://api.github.com/repos/${systemUpdateRepository}`;
const github = `https://github.com/${systemUpdateRepository}`;
export const systemUpdateCacheMinutes = 5;

type JsonResult = V4RegistryResult;
type Reader = (url: string) => Promise<JsonResult>;

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function integer(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function date(value: unknown): string | undefined {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : undefined;
}

export type PackageStatus = {
  name: string;
  kind: string;
  installed: string[];
  latest?: string;
  releaseUrl?: string;
  state: 'current' | 'available' | 'ahead' | 'unknown';
};

function packageStatus(build: SystemUpdateBuild, pkg: typeof systemUpdatePackages[number], release: JsonResult): PackageStatus {
  const installed = build.versions[pkg.name] ?? [];
  const metadata = release.state === 'ok' ? object(release.data) : {};
  const latest = metadata.name === pkg.name ? stableVersion(metadata.version) : undefined;
  const versions = installed.map(stableVersion);
  let state: PackageStatus['state'] = 'unknown';
  if (latest && versions.length && versions.every((version): version is string => Boolean(version))) {
    if (versions.some(version => compareStableVersions(version, latest) < 0)) state = 'available';
    else if (versions.some(version => compareStableVersions(version, latest) > 0)) state = 'ahead';
    else state = 'current';
  }
  return { ...pkg, installed, latest, state, releaseUrl: latest ? `https://www.npmjs.com/package/${pkg.name}/v/${latest}` : undefined };
}

export type QaStatus = { state: 'passed' | 'failed' | 'running' | 'not-run' | 'stale' | 'unknown'; url?: string; checkedAt?: string; reason?: string };

function qaStatus(runs: JsonResult, sha: string, branch: string, pull?: { number: number; base: Record<string, unknown>; mainSha: string | undefined }): QaStatus {
  if (runs.state !== 'ok' || !Array.isArray(object(runs.data).workflow_runs)) return { state: 'unknown' };
  const matching = list(object(runs.data).workflow_runs).map(object).filter(run => {
    if (pull) {
      if (run.event !== 'pull_request') return false;
      const association = list(run.pull_requests).map(object).some(pr => pr.number === pull.number && gitCommit(object(pr.head).sha) === sha);
      return association || (gitCommit(run.head_sha) === sha && run.head_branch === branch);
    }
    return gitCommit(run.head_sha) === sha && run.head_branch === branch && run.event !== 'pull_request';
  });
  matching.sort((a, b) => (Date.parse(date(b.created_at) ?? '') || 0) - (Date.parse(date(a.created_at) ?? '') || 0) || (integer(b.id) ?? 0) - (integer(a.id) ?? 0));
  const run = matching[0];
  if (!run) return { state: 'not-run' };
  const id = integer(run.id);
  const checkedAt = date(run.updated_at);
  const url = id ? `${github}/actions/runs/${id}` : undefined;
  const state = run.status === 'completed' ? run.conclusion === 'success' ? 'passed' : 'failed' : 'running';
  if (pull && state === 'passed') {
    const pullBaseSha = gitCommit(pull.base.sha);
    const verifiedPullBase = pull.base.ref === 'main' && object(pull.base.repo).full_name === systemUpdateRepository && pullBaseSha;
    if (!pull.mainSha || !verifiedPullBase) {
      return { state: 'unknown', url, checkedAt, reason: 'The current main commit or candidate base could not be verified.' };
    }
    if (pullBaseSha !== pull.mainSha) {
      return { state: 'stale', url, checkedAt, reason: 'The candidate base has changed. Update the branch from current main and rerun QA.' };
    }
    const association = list(run.pull_requests).map(object).find(pr => pr.number === pull.number && gitCommit(object(pr.head).sha) === sha);
    const runBase = object(association?.base);
    const runBaseSha = gitCommit(runBase.sha);
    if (gitCommit(run.head_sha) !== sha || run.head_branch !== branch || object(run.head_repository).full_name !== systemUpdateRepository ||
      run.name !== 'System Updates QA' || !association || runBase.ref !== 'main' || !runBaseSha) {
      return { state: 'unknown', url, checkedAt, reason: 'The successful QA run could not be tied to this candidate and its main base.' };
    }
    if (runBaseSha !== pull.mainSha) {
      return { state: 'stale', url, checkedAt, reason: 'This QA run tested an older main commit. Update the branch and rerun QA.' };
    }
  }
  return { state, url, checkedAt };
}

export type UpdateRequest = {
  number: number; title: string; state: 'open' | 'closed' | 'merged'; url: string;
  sha: string; branch: string; stageEligible: boolean; updatedAt?: string; qa?: QaStatus;
  candidateType?: 'tinacms-v4';
  migrationEligible?: boolean;
  migrationRelease?: V4Release;
  migrationReason?: string;
  requiresMigrationReview?: boolean;
};

function updateRequests(result: JsonResult, runs: JsonResult, mainSha?: string): { state: 'available' | 'unavailable'; requests: UpdateRequest[] } {
  if (result.state !== 'ok' || !Array.isArray(result.data)) return { state: 'unavailable', requests: [] };
  const requests = list(result.data).flatMap(value => {
    const pull = object(value);
    const head = object(pull.head);
    const number = integer(pull.number);
    const sha = gitCommit(head.sha);
    const branch = typeof head.ref === 'string' && /^[\w./-]{1,150}$/.test(head.ref) ? head.ref : undefined;
    const author = object(pull.user);
    const login = author.login;
    const title = typeof pull.title === 'string' ? pull.title.trim().slice(0, 160) : '';
    if (!number || !sha || !branch || !title || (pull.state !== 'open' && pull.state !== 'closed')) return [];
    const ownRepository = object(head.repo).full_name === systemUpdateRepository;
    const stageEligible = login === 'dependabot[bot]' && branch.startsWith('dependabot/npm_and_yarn/');
    const migration = author.type === 'User' && typeof login === 'string' && /^[\w.-]{1,100}$/.test(login) &&
      object(object(pull.base).repo).full_name === systemUpdateRepository && object(pull.base).ref === 'main' &&
      /^cms-migration\/v4(?:[-/][A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*)?$/.test(branch);
    if (!ownRepository || !(stageEligible || migration || branch === systemUpdateBranch)) return [];
    const state: UpdateRequest['state'] = pull.state === 'open' ? 'open' : date(pull.merged_at) ? 'merged' : 'closed';
    return [{ number, title, state, url: `${github}/pull/${number}`, sha, branch, stageEligible, updatedAt: date(pull.updated_at),
      ...(migration ? { candidateType: 'tinacms-v4' as const, migrationEligible: false,
        migrationReason: pull.draft !== false ? 'The migration PR must be open and ready for owner review.' : undefined } : {}),
      qa: state === 'open' ? qaStatus(runs, sha, branch, { number, base: object(pull.base), mainSha }) : undefined }];
  });
  return { state: 'available', requests };
}

async function verifyCandidateAncestry(requests: UpdateRequest[], mainSha: string | undefined, read: Reader): Promise<UpdateRequest[]> {
  if (!mainSha) return requests;
  // Dependabot is limited to ten open requests. Cap extra public API requests,
  // and verify migration PRs using the same current-main ancestry check.
  const candidates = requests.filter(request => (request.stageEligible || request.candidateType === 'tinacms-v4') && request.qa?.state === 'passed');
  const checked = new Set(candidates.slice(0, 12).map(request => request.number));
  return Promise.all(requests.map(async request => {
    if (!(request.stageEligible || request.candidateType === 'tinacms-v4') || request.qa?.state !== 'passed') return request;
    const result = checked.has(request.number) ? await read(`${githubApi}/compare/${mainSha}...${request.sha}?per_page=1`) : { state: 'unavailable' };
    const comparison = result.state === 'ok' && 'data' in result ? object(result.data) : {};
    const base = gitCommit(object(comparison.base_commit).sha);
    const mergeBase = gitCommit(object(comparison.merge_base_commit).sha);
    const behind = comparison.behind_by;
    const ahead = comparison.ahead_by;
    if (!base || !mergeBase || typeof behind !== 'number' || !Number.isSafeInteger(behind) || behind < 0 ||
      typeof ahead !== 'number' || !Number.isSafeInteger(ahead) || ahead < 0 || base !== mainSha) {
      return { ...request, qa: { ...request.qa, state: 'unknown', reason: 'Current main ancestry could not be verified. Recheck before staging.' } };
    }
    if (comparison.status !== 'ahead' || behind !== 0 || ahead === 0 || mergeBase !== mainSha) {
      return { ...request, qa: { ...request.qa, state: 'stale', reason: 'The candidate does not contain current main. Update the branch and rerun QA.' } };
    }
    return request;
  }));
}

function candidateCoreDependencies(manifest: Record<string, unknown>) {
  return ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].flatMap(section => {
    const deps = object(manifest[section]);
    return tinaV4CorePackages.filter(name => Object.hasOwn(deps, name)).map(name => ({ name, section, version: deps[name] }));
  });
}

async function readCandidateManifest(request: UpdateRequest, read: Reader) {
  const result = await read(`${githubApi}/contents/package.json?ref=${request.sha}`);
  if (result.state !== 'ok') return undefined;
  const file = object(result.data);
  if (file.type !== 'file' || file.path !== 'package.json' || file.encoding !== 'base64' ||
      typeof file.content !== 'string' || file.content.length > 100_000 || typeof file.size !== 'number' || file.size > 64_000) return undefined;
  try {
    const content = file.content.replace(/\s/g, '');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(content)) return undefined;
    const decoded = Buffer.from(content, 'base64');
    if (decoded.length !== file.size) return undefined;
    const manifest: unknown = JSON.parse(decoded.toString('utf8'));
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) return undefined;
    return object(manifest);
  } catch {
    return undefined;
  }
}

async function verifyMigrationCandidates(requests: UpdateRequest[], v4: V4ReleaseStatus, build: SystemUpdateBuild, read: Reader) {
  // Stable v4 availability can trigger a normal Dependabot proposal under the
  // original package name. Screen ready ordinary candidates for explicit major
  // transitions once there is a release to migrate to.
  const screenOrdinary = v4.releases.length > 0 || v4.state === 'unknown';
  const check = requests.filter(request => request.qa?.state === 'passed' &&
    (request.candidateType === 'tinacms-v4' && !request.migrationReason && v4.releases.length > 0 ||
     request.stageEligible && screenOrdinary));
  const checked = new Set(check.slice(0, 12).map(request => request.number));
  return Promise.all(requests.map(async request => {
    const migration = request.candidateType === 'tinacms-v4';
    if (migration) {
      if (request.migrationReason) return request;
      if (v4.releases.length === 0) return { ...request,
        migrationReason: 'No official stable TinaCMS v4 release is confirmed. Check the release monitor.' };
      if (request.qa?.state !== 'passed') return { ...request,
        migrationReason: request.qa?.reason ?? 'The exact migration candidate and current main must pass System Updates QA.' };
    }
    if (!migration && !(request.stageEligible && request.qa?.state === 'passed' && screenOrdinary)) return request;
    const manifest = checked.has(request.number) ? await readCandidateManifest(request, read) : undefined;
    if (!manifest) return { ...request, ...(migration ? {} : { stageEligible: false }),
      migrationReason: 'The exact candidate manifest could not be verified. Recheck before staging.' };
    const dependencies = candidateCoreDependencies(manifest);
    if (migration) {
      const core = dependencies[0];
      const release = dependencies.length === 1 && core && ['dependencies', 'devDependencies'].includes(core.section) && isTinaV4Stable(core.version)
        ? v4.releases.find(release => release.name === core.name && release.version === core.version) : undefined;
      if (!release) return { ...request,
        migrationReason: 'Pin exactly one direct TinaCMS core package to a confirmed stable upstream v4 release, then rerun QA.' };
      return { ...request, migrationEligible: true, migrationRelease: release };
    }
    const core = dependencies[0];
    const spec = core && typeof core.version === 'string' ? core.version.trim() : '';
    const majorPattern = /^[~^]?\s*(0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8}|x|X|\*)){0,2}$/;
    const match = majorPattern.exec(spec);
    if (dependencies.length !== 1 || !core || !['dependencies', 'devDependencies'].includes(core.section) || !match) {
      return { ...request, stageEligible: false,
        migrationReason: 'A single direct TinaCMS core dependency and its major version could not be confirmed. Review before staging.' };
    }
    const major = Number(match[1]);
    const directCoreNames = tinaV4CorePackages.filter(name => (build.coreVersions?.[name] ?? []).length > 0);
    const requiresMigrationReview = directCoreNames.length > 0 && !directCoreNames.includes(core.name) ||
      major >= 4 && !(build.coreVersions?.[core.name] ?? []).some(version => Number(version.split('.')[0]) === major);
    return requiresMigrationReview ? { ...request, stageEligible: false, requiresMigrationReview: true,
      migrationReason: 'A new TinaCMS core major needs the dedicated reviewed migration workflow.' } : request;
  }));
}

export type StagingStatus = {
  state: 'available' | 'missing' | 'unavailable';
  sha?: string;
  qa?: QaStatus;
  mainFreshness?: 'current' | 'behind' | 'unknown';
  mainSha?: string;
  preview?: 'verified' | 'unverified';
  url?: string;
};

function netlifyBranchLabel(value: unknown) {
  return typeof value === 'string' && /netlify/i.test(value) && /dalayon-website-continuum/i.test(value) &&
    /(?:branch[- ]deploy|cms-updates)/i.test(value) && !/deploy[- ]preview/i.test(value);
}

async function netlifyDeploySucceeded(sha: string, read: Reader): Promise<boolean> {
  const [checks, statuses, deployments] = await Promise.all([
    read(`${githubApi}/commits/${sha}/check-runs?per_page=25`),
    read(`${githubApi}/commits/${sha}/status?per_page=25`),
    read(`${githubApi}/deployments?sha=${sha}&ref=${systemUpdateBranch}&per_page=5`),
  ]);
  if (checks.state === 'ok') {
    const success = list(object(checks.data).check_runs).map(object).find(check => gitCommit(check.head_sha) === sha &&
      object(check.app).slug === 'netlify' && netlifyBranchLabel(check.name));
    if (success?.status === 'completed' && success.conclusion === 'success') return true;
  }
  if (statuses.state === 'ok' && gitCommit(object(statuses.data).sha) === sha) {
    const status = list(object(statuses.data).statuses).map(object).find(item => netlifyBranchLabel(item.context));
    if (status?.state === 'success') return true;
  }
  if (deployments.state !== 'ok') return false;
  const deployment = list(deployments.data).map(object).find(item => gitCommit(item.sha) === sha && item.ref === systemUpdateBranch);
  const id = integer(deployment?.id);
  if (!id) return false;
  const history = await read(`${githubApi}/deployments/${id}/statuses?per_page=5`);
  const latest = history.state === 'ok' ? object(list(history.data)[0]) : {};
  return latest.state === 'success' && (latest.environment_url === systemUpdatePreview || latest.environment_url === `${systemUpdatePreview}/`);
}

async function stagingStatus(branch: JsonResult, build: SystemUpdateBuild, read: Reader): Promise<StagingStatus> {
  if (branch.state !== 'ok') return { state: branch.state };
  const sha = gitCommit(object(object(branch.data).commit).sha);
  if (!sha || object(branch.data).name !== systemUpdateBranch) return { state: 'unavailable' };
  const [runs, comparison] = await Promise.all([
    read(`${githubApi}/actions/workflows/${systemUpdateWorkflow}/runs?branch=${systemUpdateBranch}&per_page=15`),
    read(`${githubApi}/compare/main...${sha}?per_page=1`),
  ]);
  const qa = qaStatus(runs, sha, systemUpdateBranch);
  const compared = comparison.state === 'ok' ? object(comparison.data) : {};
  const mainSha = gitCommit(object(compared.base_commit).sha);
  const behind = compared.behind_by;
  const mainFreshness = mainSha && typeof behind === 'number' && Number.isSafeInteger(behind) && behind >= 0
    ? behind === 0 ? 'current' : 'behind' : 'unknown';
  const isThisDeploy = build.branch === systemUpdateBranch && build.commit === sha && build.context === 'branch-deploy';
  const verified = qa.state === 'passed' && (isThisDeploy || await netlifyDeploySucceeded(sha, read));
  return { state: 'available', sha, qa, mainFreshness, mainSha, preview: verified ? 'verified' : 'unverified', url: systemUpdatePreview };
}

export type SystemUpdateStatus = {
  checkedAt: string;
  packages: PackageStatus[];
  v4: V4ReleaseStatus;
  openRequests: UpdateRequest[];
  history: UpdateRequest[];
  githubState: 'available' | 'unavailable';
  githubHistoryState: 'available' | 'unavailable';
  staging: StagingStatus;
  affectedZodVersions: string[];
};

export async function loadSystemUpdateStatus(build: SystemUpdateBuild, fetcher: typeof fetch = fetch): Promise<SystemUpdateStatus> {
  const read: Reader = url => readSystemUpdateJson(url, fetcher);
  const checkedAt = new Date().toISOString();
  const [packageResults, scoped, pulls, closed, runs, branch, main] = await Promise.all([
    Promise.all(systemUpdatePackages.map(async pkg => ({ pkg, result: await read(`https://registry.npmjs.org/${encodeURIComponent(pkg.name)}/latest`) }))),
    read(tinaV4RegistryUrl('@tinacms/tinacms')),
    read(`${githubApi}/pulls?state=open&sort=updated&direction=desc&per_page=50`),
    read(`${githubApi}/pulls?state=closed&sort=updated&direction=desc&per_page=40`),
    read(`${githubApi}/actions/workflows/${systemUpdateWorkflow}/runs?event=pull_request&per_page=40`),
    read(`${githubApi}/branches/${systemUpdateBranch}`),
    read(`${githubApi}/branches/main`),
  ]);
  const packages = packageResults.map(({ pkg, result }) => packageStatus(build, pkg, result));
  const v4 = evaluateTinaV4ReleaseStatus({
    tinacms: packageResults.find(({ pkg }) => pkg.name === 'tinacms')?.result ?? { state: 'unavailable' },
    '@tinacms/tinacms': scoped,
  }, build.coreVersions ?? {}, checkedAt);
  const currentMain = main.state === 'ok' && object(main.data).name === 'main' ? gitCommit(object(object(main.data).commit).sha) : undefined;
  const updates = updateRequests(pulls, runs, currentMain);
  const history = updateRequests(closed, runs);
  const [staging, openRequests] = await Promise.all([
    stagingStatus(branch, build, read),
    verifyCandidateAncestry(updates.requests.filter(pr => pr.state === 'open'), currentMain, read)
      .then(requests => verifyMigrationCandidates(requests, v4, build, read)),
  ]);
  const affectedZodVersions = build.zodVersions.filter(version => {
    const stable = stableVersion(version);
    return !stable || compareStableVersions(stable, '4.6.6') < 0;
  });
  return { checkedAt, packages, v4, openRequests,
    history: history.requests.filter(pr => pr.state !== 'open').slice(0, 8), githubState: updates.state, githubHistoryState: history.state, staging, affectedZodVersions };
}

let cache: { key: string; checkedAt: number; expires: number; value: Promise<SystemUpdateStatus> } | undefined;

export function getSystemUpdateStatus(build: SystemUpdateBuild, refresh = false) {
  const key = JSON.stringify(build);
  const now = Date.now();
  if (cache?.key !== key || cache.expires <= now || (refresh && now - cache.checkedAt >= 60_000)) {
    const value = loadSystemUpdateStatus(build);
    cache = { key, checkedAt: now, expires: now + systemUpdateCacheMinutes * 60_000, value };
    void value.catch(() => { if (cache?.value === value) cache = undefined; });
  }
  return cache.value;
}
