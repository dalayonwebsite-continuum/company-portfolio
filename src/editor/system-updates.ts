import {
  compareStableVersions, gitCommit, stableVersion, systemUpdateBranch, systemUpdatePackages,
  systemUpdatePreview, systemUpdateRepository, systemUpdateWorkflow, type SystemUpdateBuild,
} from '../lib/system-updates';

const githubApi = `https://api.github.com/repos/${systemUpdateRepository}`;
const github = `https://github.com/${systemUpdateRepository}`;
const maxResponseBytes = 2_000_000;
export const systemUpdateCacheMinutes = 5;

type JsonResult = { state: 'ok'; data: unknown } | { state: 'missing' | 'unavailable' };
type Reader = (url: string) => Promise<JsonResult>;

async function readJson(url: string, fetcher: typeof fetch): Promise<JsonResult> {
  try {
    const response = await fetcher(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'DALAYON-System-Updates' },
      signal: AbortSignal.timeout(5_000), redirect: 'error',
    });
    if (response.status === 404) return { state: 'missing' };
    if (!response.ok || !response.body) return { state: 'unavailable' };
    if (Number(response.headers.get('Content-Length')) > maxResponseBytes) {
      await response.body.cancel();
      return { state: 'unavailable' };
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let body = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > maxResponseBytes) {
          await reader.cancel();
          return { state: 'unavailable' };
        }
        body += decoder.decode(value, { stream: true });
      }
      return { state: 'ok', data: JSON.parse(body + decoder.decode()) };
    } finally {
      reader.releaseLock();
    }
  } catch {
    return { state: 'unavailable' };
  }
}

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
};

function updateRequests(result: JsonResult, runs: JsonResult, mainSha?: string): { state: 'available' | 'unavailable'; requests: UpdateRequest[] } {
  if (result.state !== 'ok' || !Array.isArray(result.data)) return { state: 'unavailable', requests: [] };
  const requests = list(result.data).flatMap(value => {
    const pull = object(value);
    const head = object(pull.head);
    const number = integer(pull.number);
    const sha = gitCommit(head.sha);
    const branch = typeof head.ref === 'string' && /^[\w./-]{1,150}$/.test(head.ref) ? head.ref : undefined;
    const login = object(pull.user).login;
    const title = typeof pull.title === 'string' ? pull.title.trim().slice(0, 160) : '';
    if (!number || !sha || !branch || !title || (pull.state !== 'open' && pull.state !== 'closed')) return [];
    const ownRepository = object(head.repo).full_name === systemUpdateRepository;
    const stageEligible = login === 'dependabot[bot]' && branch.startsWith('dependabot/npm_and_yarn/');
    if (!ownRepository || !(stageEligible || branch === systemUpdateBranch)) return [];
    const state: UpdateRequest['state'] = pull.state === 'open' ? 'open' : date(pull.merged_at) ? 'merged' : 'closed';
    return [{ number, title, state, url: `${github}/pull/${number}`, sha, branch, stageEligible, updatedAt: date(pull.updated_at),
      qa: state === 'open' ? qaStatus(runs, sha, branch, { number, base: object(pull.base), mainSha }) : undefined }];
  });
  return { state: 'available', requests };
}

async function verifyCandidateAncestry(requests: UpdateRequest[], mainSha: string | undefined, read: Reader): Promise<UpdateRequest[]> {
  if (!mainSha) return requests;
  // Dependabot is limited to ten open requests; cap extra public API requests if that changes.
  const candidates = requests.filter(request => request.stageEligible && request.qa?.state === 'passed');
  const checked = new Set(candidates.slice(0, 12).map(request => request.number));
  return Promise.all(requests.map(async request => {
    if (!request.stageEligible || request.qa?.state !== 'passed') return request;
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
  openRequests: UpdateRequest[];
  history: UpdateRequest[];
  githubState: 'available' | 'unavailable';
  githubHistoryState: 'available' | 'unavailable';
  staging: StagingStatus;
  affectedZodVersions: string[];
};

export async function loadSystemUpdateStatus(build: SystemUpdateBuild, fetcher: typeof fetch = fetch): Promise<SystemUpdateStatus> {
  const read: Reader = url => readJson(url, fetcher);
  const checkedAt = new Date().toISOString();
  const [packages, pulls, closed, runs, branch, main] = await Promise.all([
    Promise.all(systemUpdatePackages.map(async pkg => packageStatus(build, pkg,
      await read(`https://registry.npmjs.org/${encodeURIComponent(pkg.name)}/latest`)))),
    read(`${githubApi}/pulls?state=open&sort=updated&direction=desc&per_page=50`),
    read(`${githubApi}/pulls?state=closed&sort=updated&direction=desc&per_page=40`),
    read(`${githubApi}/actions/workflows/${systemUpdateWorkflow}/runs?event=pull_request&per_page=40`),
    read(`${githubApi}/branches/${systemUpdateBranch}`),
    read(`${githubApi}/branches/main`),
  ]);
  const currentMain = main.state === 'ok' && object(main.data).name === 'main' ? gitCommit(object(object(main.data).commit).sha) : undefined;
  const updates = updateRequests(pulls, runs, currentMain);
  const history = updateRequests(closed, runs);
  const [staging, openRequests] = await Promise.all([
    stagingStatus(branch, build, read),
    verifyCandidateAncestry(updates.requests.filter(pr => pr.state === 'open'), currentMain, read),
  ]);
  const affectedZodVersions = build.zodVersions.filter(version => {
    const stable = stableVersion(version);
    return !stable || compareStableVersions(stable, '4.6.6') < 0;
  });
  return { checkedAt, packages, openRequests,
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
