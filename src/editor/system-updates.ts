import {
  compareStableVersions, gitCommit, stableVersion, systemUpdateBranch, systemUpdatePackages,
  systemUpdatePreview, systemUpdateRepository, systemUpdateWorkflow, systemUpdateBatchBranch,
  systemUpdateBatchWorkflow, type SystemUpdateBuild,
} from '../lib/system-updates';
import { Buffer } from 'node:buffer';
import { githubSystemUpdateReadFetcher } from './system-update-read';
import { downloadSecurityArtifact } from './system-security-artifact';
import { isTypeScript7Version, loadTypeScriptMigrationStatus, type TypeScriptMigrationStatus } from '../lib/typescript-migration';
import { loadTechnologyStackStatus, npmReleaseCooldown, type TechnologyStackStatus, type TechnologyDependencyStatus } from '../lib/technology-stack';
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
  maintenanceEligible?: boolean;
  cooldownState?: TechnologyDependencyStatus['cooldownState'];
  eligibleAt?: string;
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

async function packageMaintenanceStatus(pkg: PackageStatus, currentBuild: boolean, read: Reader, checkedAt: string): Promise<PackageStatus> {
  if (pkg.state !== 'available' || !pkg.latest) return pkg;
  const latest = pkg.latest;
  const compatible = currentBuild && pkg.installed.length > 0 && pkg.installed.every(installed => stableVersion(installed) &&
    installed.split('.')[0] === latest.split('.')[0] && compareStableVersions(installed, latest) < 0);
  if (!compatible) return { ...pkg, maintenanceEligible: false, cooldownState: 'not-applicable' };
  const response = await read(`https://registry.npmjs.org/${encodeURIComponent(pkg.name)}`);
  const metadata = response.state === 'ok' ? object(response.data) : {};
  const timing = metadata.name === pkg.name ? npmReleaseCooldown(latest, metadata, checkedAt) : { cooldownState: 'unknown' as const };
  return { ...pkg, ...timing, maintenanceEligible: timing.cooldownState === 'eligible' };
}

export type QaStatus = { state: 'passed' | 'failed' | 'running' | 'not-run' | 'stale' | 'unknown'; url?: string; checkedAt?: string; reason?: string;
  runId?: number; attempt?: number; steps?: { name: string; state: string }[] };
const maxQaAge = 72 * 60 * 60_000;
function qaReviewExpired(run: Record<string, unknown>) {
  const started = date(run.run_started_at || run.created_at);
  return !started || Date.parse(started) > Date.now() + 5 * 60_000 || Date.now() - Date.parse(started) > maxQaAge;
}
const requiredQaSteps = ['Verify checked-out revision', 'Install locked dependencies', 'Test the security policy', 'Test the staging policy',
  'Evaluate production and development advisories', 'Install Chromium for browser checks', 'Run isolated update compatibility tests'];

async function loadQaSteps(qa: QaStatus, read: Reader): Promise<QaStatus> {
  if (!qa.runId || !qa.attempt) return qa;
  const result = await read(`${githubApi}/actions/runs/${qa.runId}/attempts/${qa.attempt}/jobs?per_page=100`);
  if (result.state !== 'ok') return qa;
  const job = list(object(result.data).jobs).map(object).find(item => item.name === 'Compatibility and security');
  if (!job) return qa;
  const steps = requiredQaSteps.map(name => {
    const step = list(job.steps).map(object).find(item => item.name === name);
    return { name, state: typeof step?.conclusion === 'string' ? step.conclusion : typeof step?.status === 'string' ? step.status : 'unknown' };
  });
  return { ...qa, steps, ...(qa.state === 'passed' && job.conclusion !== 'success' ? { state: 'unknown' as const,
    reason: 'The exact compatibility job did not report success.' } : {}) };
}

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
  if (state === 'passed' && qaReviewExpired(run)) return { state: 'stale', url, checkedAt, runId: id, attempt: integer(run.run_attempt),
    reason: 'Candidate QA or security audit is older than 72 hours, or the run start time is unverified. Rerun the exact tests.' };
  return { state, url, checkedAt, runId: id, attempt: integer(run.run_attempt) };
}

export type UpdateRequest = {
  number: number; title: string; state: 'open' | 'closed' | 'merged' | 'applied'; url: string;
  sha: string; branch: string; stageEligible: boolean; updatedAt?: string; qa?: QaStatus;
  candidateType?: 'tinacms-v4' | 'typescript-7' | 'technology-major';
  migrationEligible?: boolean;
  migrationRelease?: V4Release;
  migrationReason?: string;
  requiresMigrationReview?: boolean;
  reviewReason?: string;
  typescriptTarget?: string;
  reviewPath?: 'node-runtime' | 'github-actions';
  compatibility?: { state: 'waiting' | 'review' | 'unknown'; reason: string };
  dependencyScope?: { baseSha: string; changes: { name: string; from: string; to: string }[] };
  dependencyScopeState?: 'verified' | 'unverified';
  retestEligible?: boolean;
  platformQa?: QaStatus;
  releaseCandidate?: { baseSha: string; stagingSha: string; deploymentId: string; preparationUrl: string };
  releaseReason?: string;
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
    const npmUpdate = login === 'dependabot[bot]' && branch.startsWith('dependabot/npm_and_yarn/');
    const actionsUpdate = login === 'dependabot[bot]' && branch.startsWith('dependabot/github_actions/');
    const versions = /\bfrom\s+(\d+)\.\d+\.\d+\s+to\s+(\d+)\.\d+\.\d+/i.exec(title);
    const majorGroup = /\b(?:astro|react|fontsource)-major group\b/i.test(title) ||
      /^dependabot\/npm_and_yarn\/(?:astro|react|fontsource)-major(?:-|\/|$)/i.test(branch);
    const majorUpdate = npmUpdate && Boolean(majorGroup || versions && versions[1] !== versions[2]);
    const typescriptTarget = majorUpdate && branch.startsWith('dependabot/npm_and_yarn/typescript-')
      ? stableVersion(/^Bump typescript from \d+\.\d+\.\d+ to (\d+\.\d+\.\d+)$/i.exec(title)?.[1]) : undefined;
    const stageEligible = npmUpdate && !majorUpdate && pull.draft === false;
    const reviewReason = actionsUpdate ? 'GitHub Actions workflow change requires separate review.' : majorUpdate ? 'Major dependency update requires separate review.' : undefined;
    const ownHumanPR = author.type === 'User' && typeof login === 'string' && /^[\w.-]{1,100}$/.test(login) &&
      object(object(pull.base).repo).full_name === systemUpdateRepository && object(pull.base).ref === 'main';
    const migration = ownHumanPR && /^cms-migration\/v4(?:[-/][A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*)?$/.test(branch);
    const compilerBranch = /^cms-migration\/typescript-7-(7\.\d{1,9}\.\d{1,9})-([\da-f]{40})$/.exec(branch);
    const compilerMigration = ownHumanPR && isTypeScript7Version(compilerBranch?.[1]);
    const technologyMigration = ownHumanPR && /^cms-migration\/technology-[a-z0-9][\w./-]{0,120}$/i.test(branch);
    const runtimeMigration = ownHumanPR && /^cms-migration\/runtime-[a-z0-9][\w./-]{0,120}$/i.test(branch);
    const actionsMigration = ownHumanPR && /^cms-migration\/actions-[a-z0-9][\w./-]{0,120}$/i.test(branch);
    const genericMajor = technologyMigration || Boolean(majorUpdate && !isTypeScript7Version(typescriptTarget));
    if (!ownRepository || !(npmUpdate || actionsUpdate || migration || compilerMigration || technologyMigration || runtimeMigration || actionsMigration || branch === systemUpdateBranch || /^(?:cms-release|cms-recovery)\//.test(branch))) return [];
    const state: UpdateRequest['state'] = pull.state === 'open' ? 'open' : date(pull.merged_at) ? 'merged' : 'closed';
    const base = object(pull.base);
    const qa = state === 'open' ? qaStatus(runs, sha, branch, { number, base, mainSha }) : undefined;
    const exactRun = list(object(runs.state === 'ok' ? runs.data : undefined).workflow_runs).map(object).find(run => run.id === qa?.runId && run.event === 'pull_request' &&
      run.head_branch === branch && gitCommit(run.head_sha) === sha && object(run.head_repository).full_name === systemUpdateRepository &&
      list(run.pull_requests).map(object).some(link => link.number === number && gitCommit(object(link.head).sha) === sha &&
        object(link.base).ref === 'main' && gitCommit(object(link.base).sha) === mainSha));
    const retestEligible = Boolean(mainSha && base.ref === 'main' && object(base.repo).full_name === systemUpdateRepository &&
      gitCommit(base.sha) === mainSha && pull.draft === false && !actionsUpdate && !actionsMigration && !runtimeMigration &&
      qa?.runId && exactRun && ['failed', 'stale'].includes(qa.state));
    return [{ number, title, state, url: `${github}/pull/${number}`, sha, branch, stageEligible, updatedAt: date(pull.updated_at), reviewReason,
      ...(retestEligible ? { retestEligible } : {}),
      ...(typescriptTarget ? { typescriptTarget } : {}),
      ...(migration ? { candidateType: 'tinacms-v4' as const, migrationEligible: false,
        migrationReason: pull.draft !== false ? 'The migration PR must be open and ready for owner review.' : undefined } : {}),
      ...(compilerMigration ? { candidateType: 'typescript-7' as const, typescriptTarget: compilerBranch![1], migrationEligible: false,
        migrationReason: pull.draft !== false ? 'The migration PR must be open and ready for owner review.' : undefined } : {}),
      ...(genericMajor ? { candidateType: 'technology-major' as const, migrationEligible: false,
        migrationReason: pull.draft !== false ? 'The major update PR must be open and ready for owner review.' : undefined } : {}),
      ...(runtimeMigration ? { reviewPath: 'node-runtime' as const, reviewReason: 'Node runtime and deployment configuration require the trusted runtime review workflow.' } : {}),
      ...(actionsUpdate || actionsMigration ? { reviewPath: 'github-actions' as const, reviewReason: 'GitHub Actions workflow pin changes require the trusted Actions review workflow.' } : {}),
      ...(branch.startsWith('cms-release/') && (pull.draft !== false || object(pull.base).ref !== 'main' || object(object(pull.base).repo).full_name !== systemUpdateRepository || gitCommit(object(pull.base).sha) !== mainSha)
        ? { releaseReason: 'The prepared release PR must be open, ready for review, and target the exact current main branch.' } : {}),
      qa }];
  });
  // The fixed-page snapshot must not authorize changes when other requests may
  // be hidden. Keep the visible requests as historical evidence nonetheless.
  return { state: result.data.length < 50 ? 'available' : 'unavailable', requests };
}

async function verifyTechnologyMajorCandidates(requests: UpdateRequest[], mainSha: string | undefined, read: Reader): Promise<UpdateRequest[]> {
  const candidates = requests.filter(request => request.candidateType === 'technology-major' && !request.migrationReason && request.qa?.state === 'passed').slice(0, 12);
  const baseManifest = candidates.length && mainSha ? await readCandidateManifest({ sha: mainSha }, read) : undefined;
  const rootVersion = (value: unknown) => typeof value === 'string' ? stableVersion(/^[~^]?(\d+\.\d+\.\d+)$/.exec(value)?.[1]) : undefined;
  return Promise.all(requests.map(async request => {
    if (request.candidateType !== 'technology-major' || request.migrationReason) return request;
    const blocked = (migrationReason: string): UpdateRequest => ({ ...request, migrationEligible: false, migrationReason });
    if (!mainSha || !baseManifest || !request.qa || !candidates.includes(request)) return blocked('The exact current-main candidate and full compatibility tests must be verified before owner review.');
    const [manifest, qa, comparisonResult] = await Promise.all([readCandidateManifest(request, read), loadQaSteps(request.qa, read),
      read(`${githubApi}/compare/${mainSha}...${request.sha}?per_page=100`)]);
    if (qa.state !== 'passed' || !qa.steps || !requiredQaSteps.every(name => qa.steps?.some(step => step.name === name && step.state === 'success'))) {
      return blocked('Every required compatibility and security test must pass for the exact candidate.');
    }
    const comparison = comparisonResult.state === 'ok' ? object(comparisonResult.data) : {};
    const files = list(comparison.files).map(object);
    if (!manifest || comparison.status !== 'ahead' || comparison.behind_by !== 0 || gitCommit(object(comparison.base_commit).sha) !== mainSha ||
        gitCommit(object(comparison.merge_base_commit).sha) !== mainSha || files.length !== 2 ||
        !['package.json', 'package-lock.json'].every(path => files.some(file => file.filename === path && file.status === 'modified' && !file.previous_filename))) {
      return blocked('The candidate must preserve current main and modify only the existing dependency manifest and lockfile. Source or configuration migrations require developer review.');
    }
    const ordinaryDependabot = request.branch.startsWith('dependabot/npm_and_yarn/');
    const changes: { name: string; before: number; after: number }[] = [];
    const protectedFields = new Set([...Object.keys(baseManifest), ...Object.keys(manifest)]);
    protectedFields.delete('dependencies');
    protectedFields.delete('devDependencies');
    if ([...protectedFields].some(field => JSON.stringify(baseManifest[field]) !== JSON.stringify(manifest[field]))) {
      return blocked('Non-dependency fields in the package manifest changed. This candidate requires developer review.');
    }
    for (const field of ['dependencies', 'devDependencies']) {
      const before = object(baseManifest[field]);
      const after = object(manifest[field]);
      if (Object.keys(before).length !== Object.keys(after).length || Object.keys(before).some(name => !Object.hasOwn(after, name))) {
        return blocked('A direct dependency was added or removed. This migration needs developer review.');
      }
      for (const [name, value] of Object.entries(before)) {
        if (value === after[name]) continue;
        const previous = rootVersion(value);
        const proposed = rootVersion(after[name]);
        if (!previous || !proposed || compareStableVersions(proposed, previous) < 0) return blocked('The exact proposed direct version range could not be verified. Review the migration with a developer.');
        const beforeMajor = Number(previous.split('.')[0]);
        const afterMajor = Number(proposed.split('.')[0]);
        if (beforeMajor !== afterMajor) changes.push({ name, before: beforeMajor, after: afterMajor });
      }
    }
    if (!changes.length) return blocked('The candidate does not contain a verified direct major upgrade.');
    if (changes.some(change => ['tinacms', '@tinacms/tinacms'].includes(change.name) && change.before < 4 && change.after >= 4)) return blocked('First TinaCMS core v4 migration requires the dedicated migration preparation and staging workflow.');
    if (changes.some(change => change.name === 'typescript' && change.before < 7 && change.after >= 7)) return blocked('First TypeScript 7 migration requires its dedicated compiler compatibility and staging workflow.');
    if (ordinaryDependabot && changes.some(change => ['tinacms', '@tinacms/tinacms', 'typescript'].includes(change.name))) return blocked('New core and compiler majors require a human-reviewed technology migration branch.');
    return { ...request, qa, migrationEligible: true, reviewReason: 'Individual major review required. The trusted staging workflow independently checks stable release integrity, manifest, lockfile and owner approval.' };
  }));
}

async function verifyCandidateAncestry(requests: UpdateRequest[], mainSha: string | undefined, read: Reader): Promise<UpdateRequest[]> {
  if (!mainSha) return requests;
  // Dependabot is limited to ten open requests. Cap extra public API requests,
  // and verify migration PRs using the same current-main ancestry check.
  const candidates = requests.filter(request => (request.stageEligible || request.candidateType) && request.qa?.state === 'passed');
  const checked = new Set(candidates.slice(0, 12).map(request => request.number));
  return Promise.all(requests.map(async request => {
    if (!(request.stageEligible || request.candidateType) || request.qa?.state !== 'passed') return request;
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

async function readCandidateManifest(request: Pick<UpdateRequest, 'sha'>, read: Reader) {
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

async function verifyTypeScriptCompatibility(requests: UpdateRequest[], build: SystemUpdateBuild, read: Reader,
  ecosystem: TypeScriptMigrationStatus | undefined): Promise<UpdateRequest[]> {
  const compiler = build.compiler;
  return Promise.all(requests.map(async request => {
    const target = request.typescriptTarget;
    if (!isTypeScript7Version(target) || request.candidateType === 'typescript-7') return request;
    const recheck = 'Review the exact dependency versions and rerun System Updates QA before preparing private staging.';
    const installed = compiler ? `Installed TypeScript ${compiler.typescript}. @astrojs/check ${compiler.checkerVersion} declares TypeScript peer ${compiler.checkerPeer}. ` : '';
    const unknown = (reason: string): UpdateRequest => ({ ...request, stageEligible: false,
      compatibility: { state: 'unknown', reason: installed + reason + ' ' + recheck } });
    if (!compiler || !ecosystem || compareStableVersions(target, compiler.typescript) <= 0) return unknown('The current TypeScript and checker baseline could not be confirmed for this upgrade.');

    const manifest = await readCandidateManifest(request, read);
    if (!manifest) return unknown('The exact candidate manifest could not be verified.');
    const devDependencies = object(manifest.devDependencies);
    const dependencies = object(manifest.dependencies);
    const proposedTypeScript = devDependencies.typescript;
    if (typeof proposedTypeScript !== 'string' || ![target, `^${target}`, `~${target}`].includes(proposedTypeScript) ||
        devDependencies['@astrojs/check'] !== compiler.checkerSpec || Object.hasOwn(dependencies, 'typescript') || Object.hasOwn(dependencies, '@astrojs/check')) {
      return unknown('The exact candidate compiler or checker declaration differs from the verified baseline.');
    }

    const compatibilityState = ecosystem.state === 'installed' ? 'unknown' : ecosystem.state;
    if (ecosystem.target && ecosystem.target !== target) return { ...request, stageEligible: false,
      compatibility: { state: compatibilityState, reason: `${installed}This proposal targets ${target}. The current migration monitor checks ${ecosystem.target}. Refresh or prepare a separate latest-version migration candidate. ${ecosystem.guidance}` } };
    const checker = ecosystem.packages.find(pkg => pkg.name === '@astrojs/check');
    const sameChecker = checker?.latest === compiler.checkerVersion && checker.peer === compiler.checkerPeer;
    const latestDescription = checker?.latest ? `Latest stable @astrojs/check ${checker.latest}. ` : '';
    const reason = ecosystem.state === 'waiting'
      ? `${installed}${sameChecker ? 'This is the latest stable checker. ' : latestDescription}TypeScript ${target} awaits coordinated toolchain compatibility. ${ecosystem.guidance}`
      : `${installed}${latestDescription}${ecosystem.guidance}`;
    return { ...request, stageEligible: false, compatibility: { state: compatibilityState, reason } };
  }));
}

async function verifyTypeScriptMigrationCandidates(requests: UpdateRequest[], ecosystem: TypeScriptMigrationStatus | undefined,
  mainSha: string | undefined, read: Reader): Promise<UpdateRequest[]> {
  const candidates = requests.filter(request => request.candidateType === 'typescript-7').slice(0, 4);
  return Promise.all(requests.map(async request => {
    if (request.candidateType !== 'typescript-7') return request;
    if (request.migrationReason) return request;
    const blocked = (migrationReason: string) => ({ ...request, migrationEligible: false, migrationReason });
    if (!candidates.includes(request) || !mainSha || !request.branch.endsWith(`-${mainSha}`)) return blocked('Prepare the TypeScript 7 migration from the verified current main commit.');
    if (!ecosystem?.prepareAllowed || ecosystem.target !== request.typescriptTarget) return blocked('Current compatibility evidence does not yet permit this exact TypeScript migration target to proceed.');
    if (request.qa?.state !== 'passed') return blocked(request.qa?.reason ?? 'The exact migration candidate and current main must pass System Updates QA.');
    const [manifest, qa, comparisonResult, baseCommit] = await Promise.all([
      readCandidateManifest(request, read), loadQaSteps(request.qa, read),
      read(`${githubApi}/compare/${mainSha}...${request.sha}?per_page=100`), readCommit(mainSha, read),
    ]);
    if (!qa.steps || !requiredQaSteps.every(name => qa.steps?.some(step => step.name === name && step.state === 'success')) || qa.state !== 'passed') {
      return blocked('Every required test must pass for the exact migration candidate.');
    }
    if (object(manifest?.devDependencies).typescript !== request.typescriptTarget || Object.hasOwn(object(manifest?.dependencies), 'typescript')) {
      return blocked('The direct TypeScript compiler must be pinned to the exact stable migration version.');
    }
    const comparison = comparisonResult.state === 'ok' ? object(comparisonResult.data) : {};
    const commits = list(comparison.commits).map(object);
    const prep = commits[0];
    const prepTree = gitCommit(object(object(prep?.commit).tree).sha);
    const baseTree = commitTree(baseCommit);
    const receipt = readReceipt(object(prep?.commit).message, 'DALAYON_TYPESCRIPT7_PREPARATION_V1: ');
    if (comparison.status !== 'ahead' || comparison.behind_by !== 0 || gitCommit(object(comparison.base_commit).sha) !== mainSha ||
      gitCommit(object(comparison.merge_base_commit).sha) !== mainSha || comparison.total_commits !== commits.length || commits.length < 2 || commits.length > 100 ||
      !gitCommit(prep?.sha) || !prepTree || prepTree !== baseTree || list(prep?.parents).length !== 1 || gitCommit(object(list(prep?.parents)[0]).sha) !== mainSha ||
      receipt.mainSha !== mainSha || receipt.version !== request.typescriptTarget || typeof receipt.observationRevision !== 'string' || !/^[a-f0-9]{64}$/.test(receipt.observationRevision) ||
      !integer(receipt.runId) || !integer(receipt.runAttempt)) return blocked('The isolated preparation receipt is missing, stale or does not preserve the current main baseline.');
    const result = await read(`${githubApi}/actions/runs/${receipt.runId}/attempts/${receipt.runAttempt}`);
    const run = result.state === 'ok' ? object(result.data) : {};
    if (integer(run.id) !== receipt.runId || integer(run.run_attempt) !== receipt.runAttempt || run.name !== 'Prepare TypeScript 7 migration' ||
      run.event !== 'workflow_dispatch' || run.head_branch !== 'main' || gitCommit(run.head_sha) !== mainSha ||
      object(run.head_repository).full_name !== systemUpdateRepository || run.status !== 'completed' || run.conclusion !== 'success') {
      return blocked('The exact trusted TypeScript 7 preparation workflow run could not be verified.');
    }
    return { ...request, qa, migrationEligible: true };
  }));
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
  appliedRelease?: { sha: string; candidateSha: string; treeSha: string; report: BatchReport; dependenciesMatch: boolean;
    deployment: 'github-netlify-deployment' | 'owner-verified-private-deploy' };
  appliedMigration?: { sha: string; candidateSha: string; treeSha: string; typescriptVersion?: string; majorVersions?: { name: string; from: string; to: string }[]; pullRequest?: number; dependenciesMatch: boolean;
    deployment: 'github-netlify-deployment' | 'owner-verified-private-deploy' };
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

async function stagingStatus(branch: JsonResult, build: SystemUpdateBuild, read: Reader, currentMain?: string): Promise<StagingStatus> {
  if (branch.state !== 'ok') return { state: branch.state };
  const sha = gitCommit(object(object(branch.data).commit).sha);
  if (!sha || object(branch.data).name !== systemUpdateBranch) return { state: 'unavailable' };
  const [runs, comparison] = await Promise.all([
    read(`${githubApi}/actions/workflows/${systemUpdateWorkflow}/runs?branch=${systemUpdateBranch}&per_page=15`),
    read(`${githubApi}/compare/main...${sha}?per_page=1`),
  ]);
  const qa = await loadQaSteps(qaStatus(runs, sha, systemUpdateBranch), read);
  const compared = comparison.state === 'ok' ? object(comparison.data) : {};
  const mainSha = gitCommit(object(compared.base_commit).sha);
  const behind = compared.behind_by;
  const mainFreshness = mainSha && mainSha === currentMain && typeof behind === 'number' && Number.isSafeInteger(behind) && behind >= 0
    ? behind === 0 ? 'current' : 'behind' : 'unknown';
  const isThisDeploy = build.branch === systemUpdateBranch && build.commit === sha && build.context === 'branch-deploy';
  const verified = mainFreshness === 'current' && qa.state === 'passed' && (isThisDeploy || await netlifyDeploySucceeded(sha, read));
  const applied = mainFreshness === 'behind' && currentMain && qa.state === 'passed'
    ? await findAppliedStage(sha, currentMain, read) : undefined;
  return { state: 'available', sha, qa, mainFreshness, mainSha, ...applied, preview: verified ? 'verified' : 'unverified', url: systemUpdatePreview };
}

type BatchRequest = { number: number; sha: string; title: string; qaRunId: number; qaAttempt: number; ancestorSha: string; reapplied: boolean };
type BatchNotice = { number: number; sha: string; title: string; reason: string };
export type PreparedDependency = { name: string; from: string; to: string; kind: 'direct' | 'transitive' | 'security' };
type BatchReport = { runId: number; runAttempt: number; mainSha: string; included: BatchRequest[]; blocked: BatchNotice[]; excluded: BatchNotice[];
  maintenanceMode?: 'all' | 'package' | 'security'; maintenancePackage?: string; prepared?: PreparedDependency[] };

function hasBatchChanges(report: BatchReport) {
  return report.included.length > 0 || Boolean(report.prepared?.length);
}
export type SystemUpdateBatchStatus = {
  state: 'not-run' | 'preparing' | 'awaiting-tests' | 'testing' | 'failed' | 'blocked' | 'stale' | 'unverified' | 'ready' | 'staged' | 'released' | 'no-updates';
  reason?: string;
  sha?: string;
  report?: BatchReport;
  preparationUrl?: string;
  qa?: QaStatus;
};

function workflowRuns(result: JsonResult, name: string | RegExp, branch: string, history = false): Record<string, unknown>[] | undefined {
  if (result.state !== 'ok') return undefined;
  const data = object(result.data);
  const count = data.total_count;
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 || !Array.isArray(data.workflow_runs) ||
    data.workflow_runs.length < Math.min(count, 100) || (!history && count > 100)) return undefined;
  return data.workflow_runs.map(object).filter(run => run.event === 'workflow_dispatch' &&
    (typeof name === 'string' ? run.name === name : typeof run.name === 'string' && name.test(run.name)) &&
    run.head_branch === branch && object(run.head_repository).full_name === systemUpdateRepository && integer(run.id)).sort((a, b) =>
      (Date.parse(date(b.created_at) ?? '') || 0) - (Date.parse(date(a.created_at) ?? '') || 0) || (integer(b.id) ?? 0) - (integer(a.id) ?? 0));
}

function readBatchReport(message: unknown): BatchReport | undefined {
  if (typeof message !== 'string' || message.length > 64_000) return undefined;
  const lines = message.split(/\r?\n/);
  const prefix = 'Update-All: ';
  const reports = lines.filter(line => line.startsWith(prefix));
  if (lines[0] !== 'Prepare Update All candidate' || reports.length !== 1) return undefined;
  try {
    const raw = object(JSON.parse(reports[0].slice(prefix.length)));
    const runId = integer(raw.runId);
    const runAttempt = integer(raw.runAttempt);
    const mainSha = gitCommit(raw.mainSha);
    if (raw.version !== 1 || !runId || !runAttempt || !mainSha || !Array.isArray(raw.included) || !Array.isArray(raw.blocked) || !Array.isArray(raw.excluded)) return undefined;
    const entries = [...raw.included, ...raw.blocked, ...raw.excluded].map(object);
    if (entries.length > 100 || entries.some(entry => !integer(entry.number)) || new Set(entries.map(entry => entry.number)).size !== entries.length) return undefined;
    const included = raw.included.map(object).flatMap(entry => {
      const number = integer(entry.number);
      const sha = gitCommit(entry.sha);
      const qaRunId = integer(entry.qaRunId);
      const qaAttempt = integer(entry.qaAttempt);
      const ancestorSha = gitCommit(entry.ancestorSha);
      return number && sha && qaRunId && qaAttempt && ancestorSha && typeof entry.reapplied === 'boolean' && entry.reapplied === (ancestorSha !== mainSha) && typeof entry.title === 'string' && entry.title.trim() ?
        [{ number, sha, qaRunId, qaAttempt, ancestorSha, reapplied: entry.reapplied, title: entry.title.trim().slice(0, 160) }] : [];
    });
    const notices = (values: unknown[]): BatchNotice[] => values.map(object).flatMap(entry => {
      const number = integer(entry.number);
      const sha = gitCommit(entry.sha);
      return number && sha && typeof entry.title === 'string' && entry.title.trim() && typeof entry.reason === 'string' && entry.reason.trim() ?
        [{ number, sha, title: entry.title.trim().slice(0, 160), reason: entry.reason.trim().slice(0, 600) }] : [];
    });
    const blocked = notices(raw.blocked);
    const excluded = notices(raw.excluded);
    if (included.length !== raw.included.length || blocked.length !== raw.blocked.length || excluded.length !== raw.excluded.length) return undefined;
    const report: BatchReport = { runId, runAttempt, mainSha, included, blocked, excluded };
    if (raw.maintenanceMode === undefined && raw.maintenancePackage === undefined && raw.prepared === undefined) return report;
    const mode = raw.maintenanceMode;
    const namePattern = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
    if ((mode !== 'all' && mode !== 'package' && mode !== 'security') || !Array.isArray(raw.prepared) || raw.prepared.length > 100) return undefined;
    if (mode === 'all' ? raw.maintenancePackage !== undefined : typeof raw.maintenancePackage !== 'string' || !namePattern.test(raw.maintenancePackage) || raw.maintenancePackage.length > 150) return undefined;
    const prepared = raw.prepared.map(object).flatMap<PreparedDependency>(entry => {
      const from = stableVersion(entry.from), to = stableVersion(entry.to);
      const { name, kind } = entry;
      return typeof name === 'string' && name.length <= 214 && namePattern.test(name) && from && to &&
        compareStableVersions(to, from) > 0 && from.split('.')[0] === to.split('.')[0] &&
        (kind === 'direct' || kind === 'transitive' || kind === 'security') &&
        (mode === 'all' || name === raw.maintenancePackage && (mode === 'security') === (kind === 'security')) ? [{ name, from, to, kind }] : [];
    });
    if (prepared.length !== raw.prepared.length || new Set(prepared.map(entry => entry.name)).size !== prepared.length) return undefined;
    return { ...report, maintenanceMode: mode, ...(mode !== 'all' ? { maintenancePackage: raw.maintenancePackage as string } : {}), prepared };
  } catch {
    return undefined;
  }
}

function readReceipt(message: unknown, prefix: string): Record<string, unknown> {
  if (typeof message !== 'string' || message.length > 64_000) return {};
  const lines = message.split(/\r?\n/).filter(line => line.startsWith(prefix));
  if (lines.length !== 1) return {};
  try { return object(JSON.parse(lines[0].slice(prefix.length))); } catch { return {}; }
}

async function readCommit(sha: string, read: Reader): Promise<Record<string, unknown>> {
  const result = await read(`${githubApi}/commits/${sha}`);
  const commit = result.state === 'ok' ? object(result.data) : {};
  return gitCommit(commit.sha) === sha ? commit : {};
}

function commitTree(commit: Record<string, unknown>) {
  return gitCommit(object(object(commit.commit).tree).sha);
}

async function dependencyBlobs(tree: string, read: Reader) {
  const result = await read(`${githubApi}/git/trees/${tree}`);
  const data = result.state === 'ok' ? object(result.data) : {};
  if (gitCommit(data.sha) !== tree || data.truncated !== false) return undefined;
  const entries = list(data.tree).map(object);
  const blobs = ['package.json', 'package-lock.json'].map(path => {
    const entry = entries.find(item => item.path === path && item.type === 'blob' && item.mode === '100644');
    return gitCommit(entry?.sha);
  });
  return blobs.every(Boolean) ? blobs : undefined;
}

// A grouped request represents a package only when its immutable direct lock
// changes actually include that version. Titles, branch suffixes and ranges
// are not evidence of the resolved version or complete group membership.
function directLockVersions(lock: unknown) {
    const packages = object(object(lock).packages);
    if (!Object.hasOwn(packages, '')) return undefined;
    const root = object(packages['']);
    const entries = new Map<string, string>();
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies']) {
      for (const name of Object.keys(object(root[field]))) {
        const version = stableVersion(object(packages[`node_modules/${name}`]).version);
        if (!version || !/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name)) return undefined;
        entries.set(name, version);
      }
    }
    return entries.size > 0 && entries.size <= 80 ? entries : undefined;
}

export function resolvedDirectChanges(previousLock: unknown, nextLock: unknown) {
  const previous = directLockVersions(previousLock);
  const next = directLockVersions(nextLock);
  if (!previous || !next) return undefined;
  return [...previous].flatMap(([name, from]) => {
    const to = next.get(name);
    return to && compareStableVersions(to, from) > 0 ? [{ name, from, to }] : [];
  }).sort((a, b) => a.name.localeCompare(b.name));
}

async function readDependencyLock(sha: string, read: Reader) {
  const tree = commitTree(await readCommit(sha, read));
  if (!tree) return undefined;
  const blobs = await dependencyBlobs(tree, read);
  const lockSha = blobs?.[1];
  if (!lockSha) return undefined;
  const result = await read(`${githubApi}/git/blobs/${lockSha}`);
  const blob = result.state === 'ok' ? object(result.data) : {};
  if (gitCommit(blob.sha) !== lockSha || blob.encoding !== 'base64' || typeof blob.content !== 'string' ||
      typeof blob.size !== 'number' || !Number.isSafeInteger(blob.size) || blob.size < 1 || blob.size > 1_400_000 ||
      blob.content.length > 1_950_000) return undefined;
  try {
    const encoded = blob.content.replace(/\s/g, '');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return undefined;
    const bytes = Buffer.from(encoded, 'base64');
    if (bytes.length !== blob.size) return undefined;
    const lock: unknown = JSON.parse(bytes.toString('utf8'));
    return object(lock);
  } catch { return undefined; }
}

async function verifyDependencyScopes(requests: UpdateRequest[], currentMain: string | undefined, read: Reader): Promise<UpdateRequest[]> {
  const candidates = requests.filter(request => request.state === 'open' && (request.branch.startsWith('dependabot/npm_and_yarn/') || request.candidateType));
  if (!candidates.length) return requests;
  const base = currentMain ? await readDependencyLock(currentMain, read) : undefined;
  return Promise.all(requests.map(async request => {
    if (!candidates.includes(request)) return request;
    const unverified: UpdateRequest = { ...request, dependencyScopeState: 'unverified' };
    if (!base || !currentMain || !candidates.slice(0, 12).includes(request) || request.qa?.state === 'stale') return unverified;
    const result = await read(`${githubApi}/compare/${currentMain}...${request.sha}?per_page=1`);
    const comparison = result.state === 'ok' ? object(result.data) : {};
    if (comparison.status !== 'ahead' || comparison.behind_by !== 0 || gitCommit(object(comparison.base_commit).sha) !== currentMain ||
        gitCommit(object(comparison.merge_base_commit).sha) !== currentMain) return unverified;
    const candidate = await readDependencyLock(request.sha, read);
    const changes = candidate ? resolvedDirectChanges(base, candidate) : undefined;
    return changes ? { ...request, dependencyScopeState: 'verified', dependencyScope: { baseSha: currentMain, changes } } : unverified;
  }));
}

export async function verifyPreparedReleaseCandidates(requests: UpdateRequest[], mainSha: string | undefined, staging: StagingStatus, read: Reader): Promise<UpdateRequest[]> {
  const candidates = requests.filter(request => request.state === 'open' && request.branch.startsWith('cms-release/'));
  if (!candidates.length) return requests;
  const staged = mainSha && staging.sha && staging.mainSha === mainSha && staging.mainFreshness === 'current' && staging.qa?.state === 'passed' &&
    staging.preview === 'verified' && !staging.appliedRelease && !staging.appliedMigration ? await readCommit(staging.sha, read) : undefined;
  const stageTree = staged ? commitTree(staged) : undefined;
  const approval = readReceipt(object(staged?.commit).message, 'DALAYON_STAGE_APPROVAL_V1: ');
  const prepWorkflow = await read(`${githubApi}/actions/workflows/prepare-system-release.yml`);
  const workflow = prepWorkflow.state === 'ok' ? object(prepWorkflow.data) : {};
  const sourceSha = gitCommit(approval.candidateSha);
  const stageRunId = integer(approval.runId);
  const stageAttempt = integer(approval.runAttempt);
  const approvalName = approval.kind === 'combined' ? 'Update All - Approve' : 'Stage System Update';
  const approvalPath = approval.kind === 'combined' ? 'approve-update-all.yml' : 'stage-system-update.yml';
  const trustedRun = (run: Record<string, unknown>, id: number, attempt: number, name: string, workflowId: number) =>
    run.id === id && run.run_attempt === attempt && run.name === name && run.workflow_id === workflowId && run.head_branch === 'main' &&
    gitCommit(run.head_sha) === mainSha && run.event === 'workflow_dispatch' && object(run.head_repository).full_name === systemUpdateRepository &&
    run.status === 'completed' && run.conclusion === 'success';
  let stageApprovalVerified = false;
  if (staged && stageTree && sourceSha && stageRunId && stageAttempt && approval.mainSha === mainSha &&
      ['combined', 'routine', 'tinacms-v4', 'typescript-7', 'technology-major'].includes(String(approval.kind)) &&
      list(staged.parents).map(object).some(parent => gitCommit(parent.sha) === sourceSha)) {
    const [source, stageRunResult, stageWorkflowResult] = await Promise.all([readCommit(sourceSha, read),
      read(`${githubApi}/actions/runs/${stageRunId}/attempts/${stageAttempt}`), read(`${githubApi}/actions/workflows/${approvalPath}`)]);
    const stageWorkflow = stageWorkflowResult.state === 'ok' ? object(stageWorkflowResult.data) : {};
    const stageWorkflowId = integer(stageWorkflow.id);
    const stageRun = stageRunResult.state === 'ok' ? object(stageRunResult.data) : {};
    stageApprovalVerified = commitTree(source) === stageTree && Boolean(stageWorkflowId && stageWorkflow.name === approvalName &&
      stageWorkflow.path === `.github/workflows/${approvalPath}` && trustedRun(stageRun, stageRunId, stageAttempt, approvalName, stageWorkflowId));
  }
  return Promise.all(requests.map(async request => {
    if (!candidates.includes(request) || request.releaseReason) return request;
    const blocked = (releaseReason: string): UpdateRequest => ({ ...request, releaseReason });
    const match = /^cms-release\/([a-f0-9]{40})-(\d+)-(\d+)$/.exec(request.branch);
    if (!match || !mainSha || !staged || !stageTree || !stageApprovalVerified || match[1] !== staging.sha || !candidates.slice(0, 5).includes(request)) {
      return blocked('The exact approved current-main private stage and its workflow receipt could not be verified.');
    }
    if (request.qa?.state !== 'passed') return blocked(request.qa?.reason ?? 'The final release PR compatibility and security tests must pass on the current main revision.');
    const runId = integer(Number(match[2])), attempt = integer(Number(match[3]));
    const workflowId = integer(workflow.id);
    if (!runId || !attempt || !workflowId || workflow.name !== 'Prepare System Release' || workflow.path !== '.github/workflows/prepare-system-release.yml') return blocked('The trusted release preparation workflow could not be verified.');
    const [release, qa, runResult] = await Promise.all([readCommit(request.sha, read), loadQaSteps(request.qa, read), read(`${githubApi}/actions/runs/${runId}/attempts/${attempt}`)]);
    if (qa.state !== 'passed' || !qa.steps || !requiredQaSteps.every(name => qa.steps?.some(step => step.name === name && step.state === 'success'))) return blocked('Every required final release QA step must pass for this exact candidate.');
    const run = runResult.state === 'ok' ? object(runResult.data) : {};
    const receipt = readReceipt(object(release.commit).message, 'DALAYON_SYSTEM_RELEASE_V1: ');
    const deployment = object(receipt.deployment), privacy = object(deployment.anonymousAccess);
    const parents = list(release.parents).map(object);
    if (!trustedRun(run, runId, attempt, 'Prepare System Release', workflowId) || receipt.mainSha !== mainSha || receipt.stagingSha !== staging.sha ||
        receipt.candidateSha !== sourceSha || receipt.kind !== approval.kind || receipt.runId !== runId || receipt.runAttempt !== attempt ||
        receipt.stageApprovalRun !== stageRunId || receipt.stageApprovalAttempt !== stageAttempt || !integer(receipt.stageQaRun) || !integer(receipt.stageQaAttempt) ||
        (approval.kind === 'typescript-7' && receipt.typescriptVersion !== approval.typescriptVersion) ||
        (approval.kind === 'technology-major' && JSON.stringify(receipt.majorVersions) !== JSON.stringify(approval.majorVersions)) ||
        !['github-netlify-deployment', 'owner-verified-private-deploy'].includes(String(deployment.kind)) || typeof deployment.deployId !== 'string' || !/^[a-f0-9]{24}$/.test(deployment.deployId) ||
        !['staging', 'deployment', 'editor'].every(name => privacy[name] === 401 || privacy[name] === 403) ||
        parents.length !== 1 || gitCommit(parents[0].sha) !== mainSha || commitTree(release) !== stageTree) {
      return blocked('The release commit, trusted preparation receipt, exact private deployment or approved staging tree does not match.');
    }
    return { ...request, qa, releaseCandidate: { baseSha: mainSha, stagingSha: match[1], deploymentId: deployment.deployId, preparationUrl: `${github}/actions/runs/${runId}` } };
  }));
}

// A prepared combined release has a single current-main parent and the exact
// approved staging tree. Retain staging history after applying that release.
// Only verified immutable workflow evidence can mark a stage as already used.
async function findAppliedStage(stagingSha: string, currentMain: string, read: Reader): Promise<Pick<StagingStatus, 'appliedRelease' | 'appliedMigration'> | undefined> {
  const staged = await readCommit(stagingSha, read);
  const stageTree = commitTree(staged);
  const approval = readReceipt(object(staged.commit).message, 'DALAYON_STAGE_APPROVAL_V1: ');
  const base = gitCommit(approval.mainSha);
  const candidateSha = gitCommit(approval.candidateSha);
  const compilerVersion = approval.kind === 'typescript-7' && isTypeScript7Version(approval.typescriptVersion) ? approval.typescriptVersion : undefined;
  const versions = list(approval.majorVersions).map(object);
  const majorVersions = approval.kind === 'technology-major' && versions.length > 0 && versions.length <= 80 && new Set(versions.map(entry => entry.name)).size === versions.length &&
    versions.every(entry => typeof entry.name === 'string' && /^(?:@[a-z0-9_.-]+\/)?[a-z0-9_.-]+$/.test(entry.name) && stableVersion(entry.from) && stableVersion(entry.to) && Number(String(entry.from).split('.')[0]) < Number(String(entry.to).split('.')[0]))
    ? versions.map(entry => ({ name: String(entry.name), from: String(entry.from), to: String(entry.to) })) : undefined;
  const migrationPR = (compilerVersion || majorVersions) && integer(approval.pullRequest);
  if ((approval.kind !== 'combined' && !(compilerVersion && (migrationPR || approval.automatic === true)) && !(majorVersions && migrationPR)) || !base || !candidateSha || !stageTree || !integer(approval.runId) || !integer(approval.runAttempt) ||
    !list(staged.parents).map(object).some(parent => gitCommit(parent.sha) === candidateSha)) return undefined;

  const [candidate, releases] = await Promise.all([
    readCommit(candidateSha, read),
    read(`${githubApi}/actions/workflows/prepare-system-release.yml/runs?branch=main&event=workflow_dispatch&head_sha=${base}&per_page=100`),
  ]);
  const report = readBatchReport(object(candidate.commit).message);
  if (commitTree(candidate) !== stageTree) return undefined;
  if (approval.kind === 'combined' && (!report || report.mainSha !== base || !hasBatchChanges(report) || report.blocked.length ||
    !list(candidate.parents).map(object).some(parent => gitCommit(parent.sha) === base))) return undefined;
  if (compilerVersion || majorVersions) {
    // Unlike a combined batch, the compiler PR descends from a preparation
    // receipt and can have multiple commits. Require the exact trusted owner
    // staging run before accepting any historical release proof.
    const approved = await read(`${githubApi}/actions/runs/${approval.runId}/attempts/${approval.runAttempt}`);
    const stageRun = approved.state === 'ok' ? object(approved.data) : {};
    if (stageRun.id !== approval.runId || stageRun.run_attempt !== approval.runAttempt || stageRun.name !== 'Stage System Update' ||
      stageRun.event !== 'workflow_dispatch' || stageRun.head_branch !== 'main' || gitCommit(stageRun.head_sha) !== base ||
      object(stageRun.head_repository).full_name !== systemUpdateRepository || stageRun.status !== 'completed' || stageRun.conclusion !== 'success') return undefined;
  }
  const runs = workflowRuns(releases, 'Prepare System Release', 'main')?.filter(run => gitCommit(run.head_sha) === base &&
    run.status === 'completed' && run.conclusion === 'success' && integer(run.run_attempt)) ?? [];

  for (const run of runs.slice(0, 5)) {
    const branch = `cms-release/${stagingSha}-${run.id}-${run.run_attempt}`;
    const branchResult = await read(`${githubApi}/branches/${branch}`);
    const ref = branchResult.state === 'ok' ? object(branchResult.data) : {};
    const releaseSha = ref.name === branch ? gitCommit(object(ref.commit).sha) : undefined;
    if (!releaseSha) continue;
    const release = await readCommit(releaseSha, read);
    const receipt = readReceipt(object(release.commit).message, 'DALAYON_SYSTEM_RELEASE_V1: ');
    const deployment = object(receipt.deployment);
    const parents = list(release.parents).map(object);
    if (receipt.kind !== approval.kind || (compilerVersion && receipt.typescriptVersion !== compilerVersion) || (majorVersions && JSON.stringify(receipt.majorVersions) !== JSON.stringify(majorVersions)) || receipt.mainSha !== base || receipt.stagingSha !== stagingSha || receipt.candidateSha !== candidateSha ||
      receipt.runId !== run.id || receipt.runAttempt !== run.run_attempt || receipt.stageApprovalRun !== approval.runId ||
      receipt.stageApprovalAttempt !== approval.runAttempt || !integer(receipt.stageQaRun) || !integer(receipt.stageQaAttempt) ||
      (deployment.kind !== 'github-netlify-deployment' && deployment.kind !== 'owner-verified-private-deploy') ||
      typeof deployment.deployId !== 'string' || !/^[a-f0-9]{24}$/.test(deployment.deployId) ||
      parents.length !== 1 || gitCommit(parents[0].sha) !== base || commitTree(release) !== stageTree) continue;
    let dependenciesMatch = releaseSha === currentMain;
    if (!dependenciesMatch) {
      const comparisonResult = await read(`${githubApi}/compare/${releaseSha}...${currentMain}?per_page=1`);
      const comparison = comparisonResult.state === 'ok' ? object(comparisonResult.data) : {};
      if (comparison.status !== 'ahead' || comparison.behind_by !== 0 || gitCommit(object(comparison.base_commit).sha) !== releaseSha ||
        gitCommit(object(comparison.merge_base_commit).sha) !== releaseSha) continue;

      // Later content changes preserve release history. A dependency rollback or
      // changed lockfile must make unresolved exact PRs visible again.
      const mainTree = commitTree(await readCommit(currentMain, read));
      const [releasedBlobs, mainBlobs] = mainTree && mainTree !== stageTree ? await Promise.all([
        dependencyBlobs(stageTree, read), dependencyBlobs(mainTree, read),
      ]) : [];
      dependenciesMatch = mainTree === stageTree || Boolean(releasedBlobs && mainBlobs && releasedBlobs.every((blob, index) => blob === mainBlobs[index]));
    }
    const proof: Omit<NonNullable<StagingStatus['appliedRelease']>, 'report'> = { sha: releaseSha, candidateSha, treeSha: stageTree, dependenciesMatch, deployment: deployment.kind };
    if (compilerVersion) return { appliedMigration: { ...proof, typescriptVersion: compilerVersion, ...(migrationPR ? { pullRequest: migrationPR } : {}) } };
    if (majorVersions && migrationPR) return { appliedMigration: { ...proof, majorVersions, pullRequest: migrationPR } };
    if (report) return { appliedRelease: { ...proof, report } };
  }
  return undefined;
}

function batchSnapshotMatches(report: BatchReport, pulls: JsonResult) {
  if (pulls.state !== 'ok' || !Array.isArray(pulls.data) || pulls.data.length >= 50) return false;
  const requests = pulls.data.map(object);
  const byNumber = new Map(requests.map(request => [integer(request.number), request]));
  const listed = [...report.included, ...report.blocked, ...report.excluded];
  if (!listed.every(entry => {
    const request = byNumber.get(entry.number);
    return request?.state === 'open' && gitCommit(object(request.head).sha) === entry.sha;
  })) return false;
  const tracked = new Set(listed.map(entry => entry.number));
  return requests.filter(request => object(object(request.base).repo).full_name === systemUpdateRepository && object(request.base).ref === 'main' &&
    (object(request.user).login === 'dependabot[bot]' || /^cms-migration\/(?:v4(?:[-/]|$)|typescript-7-|technology-|runtime-|actions-)/.test(String(object(request.head).ref ?? ''))))
    .every(request => tracked.has(Number(request.number)));
}

export async function loadSystemUpdateBatchStatus(currentMain: string | undefined, pulls: JsonResult, staging: StagingStatus, read: Reader): Promise<SystemUpdateBatchStatus> {
  const [prepareRuns, branch] = await Promise.all([
    read(`${githubApi}/actions/workflows/${systemUpdateBatchWorkflow}/runs?branch=main&event=workflow_dispatch&per_page=100`),
    read(`${githubApi}/branches/${systemUpdateBatchBranch}`),
  ]);
  // GitHub's workflow-scoped endpoint can return the dynamic run-name in
  // place of the configured workflow name. Recognize both trusted formats.
  const runs = workflowRuns(prepareRuns, /^(?:Update All - Prepare|Prepare DALAYON Update All (?:manual|[a-f0-9]{64}))$/, 'main', true);
  if (!runs) return { state: 'unverified', reason: 'The Update All workflow status could not be verified.' };
  const run = runs[0];
  if (!run) return branch.state === 'missing' ? { state: 'not-run' } : { state: 'unverified', reason: 'No matching preparation run could be confirmed.' };
  const runId = integer(run.id);
  const preparationUrl = `${github}/actions/runs/${runId}`;
  const released = staging.appliedRelease;
  if (released && run.status === 'completed' && run.conclusion === 'success' && released.report.mainSha === gitCommit(run.head_sha)) {
    let alreadyApplied = released.report.runId === runId && released.report.runAttempt === integer(run.run_attempt);
    // A preparation may have been repeated before the merge. The repeat is
    // historical only when its complete request scope and exact tree match the
    // immutable released batch and those dependencies remain installed.
    if (!alreadyApplied && released.dependenciesMatch && branch.state === 'ok' && object(branch.data).name === systemUpdateBatchBranch) {
      const duplicateSha = gitCommit(object(object(branch.data).commit).sha);
      const duplicate = duplicateSha ? await readCommit(duplicateSha, read) : {};
      const duplicateReport = readBatchReport(object(duplicate.commit).message);
      const identities = (entries: (BatchRequest | BatchNotice)[]) => JSON.stringify(entries.map(entry =>
        [entry.number, entry.sha, 'reason' in entry ? entry.reason : '']).sort((a, b) => Number(a[0]) - Number(b[0])));
      if (duplicateReport && duplicateReport.mainSha === released.report.mainSha && duplicateReport.runId === runId &&
        duplicateReport.runAttempt === integer(run.run_attempt) && duplicateReport.blocked.length === 0 && commitTree(duplicate) === released.treeSha &&
        list(duplicate.parents).map(object).some(parent => gitCommit(parent.sha) === released.report.mainSha)) {
        alreadyApplied = identities(duplicateReport.included) === identities(released.report.included) &&
          identities(duplicateReport.excluded) === identities(released.report.excluded) &&
          JSON.stringify(duplicateReport.prepared ?? []) === JSON.stringify(released.report.prepared ?? []) &&
          duplicateReport.maintenanceMode === released.report.maintenanceMode && duplicateReport.maintenancePackage === released.report.maintenancePackage;
      }
    }
    if (alreadyApplied) return { state: 'released', sha: released.candidateSha, report: released.report,
      preparationUrl: `${github}/actions/runs/${released.report.runId}`, reason: 'The tested batch was applied to main. Website publication is a separate step.' };
  }
  if (!currentMain || gitCommit(run.head_sha) !== currentMain) {
    if (currentMain && staging.appliedMigration?.dependenciesMatch && pulls.state === 'ok' && Array.isArray(pulls.data) && pulls.data.length < 50 &&
      pulls.data.every(value => {
        const pull = object(value), head = object(pull.head), base = object(pull.base);
        return pull.state === 'open' && integer(pull.number) && typeof pull.title === 'string' && pull.title.trim() &&
          gitCommit(head.sha) && typeof head.ref === 'string' && typeof object(head.repo).full_name === 'string' &&
          typeof base.ref === 'string' && object(base.repo).full_name === systemUpdateRepository && typeof object(pull.user).login === 'string';
      }) &&
      !updateRequests(pulls, { state: 'missing' }, currentMain).requests.some(request => request.state === 'open' && request.stageEligible)) {
      return { state: 'no-updates', preparationUrl, reason: 'After the verified major migration, no compatible dependency requests remain open. Previous batch results are historical.' };
    }
    return { state: 'stale', preparationUrl, reason: 'Main has changed or could not be verified. Prepare a new batch against current main.' };
  }
  if (run.status !== 'completed') return { state: 'preparing', preparationUrl };
  const sha = branch.state === 'ok' && object(branch.data).name === systemUpdateBatchBranch ? gitCommit(object(object(branch.data).commit).sha) : undefined;
  if (!sha) return { state: run.conclusion === 'success' ? 'unverified' : 'failed', preparationUrl, reason: 'No report from the latest preparation could be verified.' };
  const commitResult = await read(`${githubApi}/commits/${sha}`);
  const commit = commitResult.state === 'ok' ? object(commitResult.data) : {};
  const report = gitCommit(commit.sha) === sha ? readBatchReport(object(commit.commit).message) : undefined;
  const parents = list(commit.parents).map(object);
  if (!report || report.runId !== runId || report.runAttempt !== integer(run.run_attempt) || report.mainSha !== currentMain || parents.length < 1 || parents.length > 2 ||
    !parents.some(parent => gitCommit(parent.sha) === currentMain)) return { state: run.conclusion === 'success' ? 'unverified' : 'failed', preparationUrl, reason: 'The candidate report does not match the latest preparation and current main.' };
  const details = { sha, report, preparationUrl };
  if (!batchSnapshotMatches(report, pulls)) return { state: 'stale', ...details, reason: 'The open update requests changed or could not be checked. Prepare a new batch.' };
  if (run.conclusion !== 'success') return { state: 'failed', ...details, reason: 'The preparation workflow did not complete successfully.' };
  if (!hasBatchChanges(report)) return { state: report.blocked.length ? 'blocked' : 'no-updates', ...details };
  const qaResult = await read(`${githubApi}/actions/workflows/${systemUpdateWorkflow}/runs?branch=${systemUpdateBatchBranch}&event=workflow_dispatch&head_sha=${sha}&per_page=100`);
  const qaRuns = workflowRuns(qaResult, 'System Updates QA', systemUpdateBatchBranch);
  const exactRuns = qaRuns?.filter(candidate => gitCommit(candidate.head_sha) === sha);
  let qa: QaStatus = exactRuns ? qaStatus({ state: 'ok', data: { workflow_runs: exactRuns } }, sha, systemUpdateBatchBranch) : { state: 'unknown' };
  qa = await loadQaSteps(qa, read);
  if (qa.state === 'passed') {
    if (!qa.steps || !requiredQaSteps.every(name => qa.steps?.some(step => step.name === name && step.state === 'success'))) {
      qa = { ...qa, state: 'unknown', reason: 'Every required compatibility and security step could not be confirmed for this exact test attempt.' };
    }
  }
  if (report.blocked.length) return { state: 'blocked', ...details, qa };
  const candidate = { ...details, qa };
  if (qa.state !== 'passed') return { ...candidate, state: qa.state === 'not-run' ? 'awaiting-tests' : qa.state === 'running' ? 'testing' : qa.state === 'failed' ? 'failed' : qa.state === 'stale' ? 'stale' : 'unverified' };
  if (staging.sha && staging.mainFreshness === 'current') {
    if (staging.sha === sha) return { ...candidate, state: 'staged' };
    const stageResult = await read(`${githubApi}/commits/${staging.sha}`);
    const stageCommit = stageResult.state === 'ok' ? object(stageResult.data) : {};
    const stageMessage = object(stageCommit.commit).message;
    const candidateTree = gitCommit(object(object(commit.commit).tree).sha);
    if (gitCommit(stageCommit.sha) === staging.sha && typeof stageMessage === 'string' &&
      stageMessage.split(/\r?\n/).includes(`Update-All approved: ${sha}`) && candidateTree &&
      gitCommit(object(object(stageCommit.commit).tree).sha) === candidateTree &&
      list(stageCommit.parents).map(object).some(parent => gitCommit(parent.sha) === sha)) return { ...candidate, state: 'staged' };
  }
  return { ...candidate, state: 'ready' };
}

export type AutomaticTypeScriptCandidate = {
  state: 'waiting' | 'preparing' | 'testing' | 'ready' | 'failed' | 'unverified' | 'staged' | 'installed';
  reason: string;
  version?: string;
  sha?: string;
  compareUrl?: string;
  stageSha?: string;
  automationUrl: string;
  qa?: QaStatus;
};

const automaticTypeScriptWorkflow = 'auto-typescript-7.yml';
const automaticTypeScriptName = 'Automatic TypeScript 7 migration candidate';
const automaticTypeScriptPath = '.github/workflows/' + automaticTypeScriptWorkflow;

function exactAutomaticRun(run: Record<string, unknown>, workflowId: unknown, mainSha: string) {
  return run.workflow_id === workflowId && run.name === automaticTypeScriptName &&
    ['workflow_run', 'workflow_dispatch'].includes(String(run.event)) && run.head_sha === mainSha &&
    run.head_branch === 'main' && object(run.head_repository).full_name === systemUpdateRepository &&
    integer(run.id) && integer(run.run_attempt);
}

// The owner dashboard confirms the exact publication and QA records. The
// privileged staging policy independently rechecks the candidate and lock.
export async function loadAutomaticTypeScriptCandidate(ecosystem: TypeScriptMigrationStatus | undefined,
  mainSha: string | undefined, staging: StagingStatus, read: Reader, fetcher: typeof fetch = fetch): Promise<AutomaticTypeScriptCandidate> {
  const base: AutomaticTypeScriptCandidate = { state: 'waiting', version: ecosystem?.target,
    reason: 'The scheduled workflow waits for verified compatible toolchain releases.',
    automationUrl: github + '/actions/workflows/' + automaticTypeScriptWorkflow };
  if (ecosystem?.state === 'installed') return { ...base, state: 'installed', reason: 'TypeScript 7 is installed in this build.' };
  if (!ecosystem || ecosystem.state === 'unknown' || !mainSha) return { ...base, state: 'unverified', reason: 'The current main revision or compatibility evidence could not be verified.' };
  if (!ecosystem.prepareAllowed || !ecosystem.target || !/^[a-f0-9]{64}$/.test(ecosystem.revision)) return base;
  const version = ecosystem.target;
  const branch = 'cms-migration/typescript-7-' + version + '-' + mainSha + '-auto-' + ecosystem.revision.slice(0, 16);
  const [refResult, workflowResult, runsResult] = await Promise.all([
    read(githubApi + '/branches/' + branch),
    read(githubApi + '/actions/workflows/' + automaticTypeScriptWorkflow),
    read(githubApi + '/actions/workflows/' + automaticTypeScriptWorkflow + '/runs?branch=main&head_sha=' + mainSha + '&per_page=100'),
  ]);
  const workflow = workflowResult.state === 'ok' ? object(workflowResult.data) : {};
  if (workflow.name !== automaticTypeScriptName || workflow.path !== automaticTypeScriptPath || !integer(workflow.id)) {
    return { ...base, state: 'unverified', reason: 'The trusted automatic migration workflow could not be verified.' };
  }
  const runs = runsResult.state === 'ok' ? list(object(runsResult.data).workflow_runs).map(object)
    .filter(run => exactAutomaticRun(run, workflow.id, mainSha)).sort((a, b) =>
      (Date.parse(date(b.created_at) ?? '') || 0) - (Date.parse(date(a.created_at) ?? '') || 0) || (integer(b.id) ?? 0) - (integer(a.id) ?? 0)) : [];
  const latest = runs[0];
  const activity = latest?.id ? github + '/actions/runs/' + latest.id : base.automationUrl;
  if (refResult.state === 'missing') {
    if (latest && latest.status !== 'completed') return { ...base, state: 'preparing', automationUrl: activity,
      reason: 'The automatic workflow is checking and preparing the isolated migration.' };
    if (latest?.status === 'completed' && latest.conclusion !== 'success') return { ...base, state: 'failed', automationUrl: activity,
      reason: 'The latest preparation attempt ended unsuccessfully. Open its results before retrying.' };
    return { ...base, reason: 'Compatibility supports a fresh review. The next scheduled workflow will try to prepare the isolated migration.' };
  }
  const ref = refResult.state === 'ok' ? object(refResult.data) : {};
  const sha = ref.name === branch ? gitCommit(object(ref.commit).sha) : undefined;
  if (!sha) return { ...base, state: 'unverified', reason: 'The exact isolated branch could not be verified.' };
  const candidateInfo = { ...base, sha, compareUrl: github + '/compare/' + mainSha + '...' + sha };
  const unavailable = (reason: string): AutomaticTypeScriptCandidate => ({ ...candidateInfo, state: 'unverified', reason });
  const [candidate, baseline, comparisonResult, manifest] = await Promise.all([
    readCommit(sha, read), readCommit(mainSha, read), read(githubApi + '/compare/' + mainSha + '...' + sha + '?per_page=100'),
    readCandidateManifest({ sha }, read),
  ]);
  const comparison = comparisonResult.state === 'ok' ? object(comparisonResult.data) : {};
  const commits = list(comparison.commits).map(object);
  const prep = commits[0];
  const prepSha = gitCommit(prep?.sha);
  const receipt = readReceipt(object(prep?.commit).message, 'DALAYON_TYPESCRIPT7_PREPARATION_V1: ');
  const published = readReceipt(object(candidate.commit).message, 'DALAYON_TYPESCRIPT7_AUTOMATIC_CANDIDATE_V1: ');
  const changed = list(comparison.files).map(object);
  if (!prepSha || comparison.status !== 'ahead' || comparison.behind_by !== 0 || comparison.total_commits !== 2 ||
    commits.length !== 2 || gitCommit(commits[1].sha) !== sha || gitCommit(object(comparison.base_commit).sha) !== mainSha ||
    gitCommit(object(comparison.merge_base_commit).sha) !== mainSha || !commitTree(baseline) ||
    gitCommit(object(object(prep?.commit).tree).sha) !== commitTree(baseline) ||
    list(prep?.parents).length !== 1 || gitCommit(object(list(prep?.parents)[0]).sha) !== mainSha ||
    list(candidate.parents).length !== 1 || gitCommit(object(list(candidate.parents)[0]).sha) !== prepSha ||
    receipt.mode !== 'automatic' || receipt.mainSha !== mainSha || receipt.version !== version ||
    receipt.observationRevision !== ecosystem.revision || !integer(receipt.runId) || !integer(receipt.runAttempt) ||
    published.mainSha !== mainSha || published.version !== version || published.branch !== branch ||
    published.preparationSha !== prepSha || published.observationRevision !== ecosystem.revision ||
    published.runId !== receipt.runId || published.runAttempt !== receipt.runAttempt ||
    typeof published.artifactDigest !== 'string' || !/^[a-f0-9]{64}$/.test(published.artifactDigest) ||
    changed.length < 2 || changed.length > 3 || new Set(changed.map(file => file.filename)).size !== changed.length ||
    !changed.every(file => ['package.json', 'package-lock.json', 'tsconfig.json'].includes(String(file.filename)) && file.status === 'modified' && !file.previous_filename) ||
    !['package.json', 'package-lock.json'].every(path => changed.some(file => file.filename === path)) ||
    object(manifest?.devDependencies).typescript !== version || Object.hasOwn(object(manifest?.dependencies), 'typescript')) {
    return unavailable('The exact automatic candidate, preparation receipt and changed files could not be verified.');
  }
  const originUrl = githubApi + '/actions/runs/' + receipt.runId + '/attempts/' + receipt.runAttempt;
  const artifactName = 'typescript7-publication-' + receipt.runId + '-' + receipt.runAttempt;
  const [originResult, jobsResult, artifactsResult, qaWorkflowResult, qaRunsResult] = await Promise.all([
    read(originUrl), read(originUrl + '/jobs?per_page=100'),
    read(githubApi + '/actions/runs/' + receipt.runId + '/artifacts?name=' + artifactName + '&per_page=100'),
    read(githubApi + '/actions/workflows/' + systemUpdateWorkflow),
    read(githubApi + '/actions/workflows/' + systemUpdateWorkflow + '/runs?event=workflow_dispatch&head_sha=' + sha + '&per_page=100'),
  ]);
  const origin = originResult.state === 'ok' ? object(originResult.data) : {};
  if (origin.id !== receipt.runId || origin.run_attempt !== receipt.runAttempt || !exactAutomaticRun(origin, workflow.id, mainSha)) {
    return unavailable('The exact trusted preparation run could not be verified.');
  }
  candidateInfo.automationUrl = github + '/actions/runs/' + receipt.runId;
  const publicationJob = jobsResult.state === 'ok' ? list(object(jobsResult.data).jobs).map(object).find(job => job.name === 'Publish guarded review branch') : undefined;
  if (!publicationJob || !['Validate candidate artifact and publish guarded branch', 'Upload publication receipt']
    .every(name => list(publicationJob.steps).map(object).some(step => step.name === name && step.conclusion === 'success'))) {
    if (origin.status !== 'completed') return { ...candidateInfo, state: 'preparing', reason: 'The isolated migration is being prepared and validated.' };
    return { ...candidateInfo, state: 'failed', reason: 'The trusted candidate preparation job failed or its publication proof is incomplete.' };
  }
  const artifactData = artifactsResult.state === 'ok' ? object(artifactsResult.data) : {};
  const artifacts = list(artifactData.artifacts).map(object).filter(artifact => artifact.name === artifactName);
  const artifact = artifacts[0];
  const artifactRun = object(artifact?.workflow_run);
  if (artifactData.total_count !== 1 || artifacts.length !== 1 || !integer(artifact?.id) || artifact.expired !== false ||
    artifactRun.id !== receipt.runId || artifactRun.head_sha !== mainSha || artifactRun.head_branch !== 'main' ||
    artifact.archive_download_url !== githubApi + '/actions/artifacts/' + artifact.id + '/zip' ||
    typeof artifact.size_in_bytes !== 'number' || artifact.size_in_bytes <= 0 || artifact.size_in_bytes > 128 * 1024 ||
    typeof artifact.digest !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(artifact.digest)) return unavailable('The exact publication artifact is missing or expired.');
  const proofText = await downloadSecurityArtifact(integer(artifact.id)!, artifact.digest, fetcher, 'publication.json');
  let proof: Record<string, unknown> = {};
  try { if (proofText) proof = object(JSON.parse(proofText)); } catch { /* unverified proof */ }
  const expectedProof = { ...published, headSha: sha };
  if (Object.keys(proof).length !== Object.keys(expectedProof).length ||
    Object.entries(expectedProof).some(([key, value]) => proof[key] !== value)) return unavailable('The trusted publication proof does not match the exact candidate.');
  const qaWorkflow = qaWorkflowResult.state === 'ok' ? object(qaWorkflowResult.data) : {};
  if (qaWorkflow.name !== 'System Updates QA' || qaWorkflow.path !== '.github/workflows/' + systemUpdateWorkflow || !integer(qaWorkflow.id) ||
    qaRunsResult.state !== 'ok') return unavailable('The trusted compatibility checks could not be verified.');
  const qaData = object(qaRunsResult.data);
  if (!Array.isArray(qaData.workflow_runs) || typeof qaData.total_count !== 'number' || qaData.total_count > 100 ||
    qaData.workflow_runs.length !== qaData.total_count) return unavailable('The complete candidate test history could not be verified.');
  const matching = list(qaData.workflow_runs).map(object).filter(run => run.event === 'workflow_dispatch' && run.workflow_id === qaWorkflow.id &&
    run.name === 'System Updates QA' && object(run.head_repository).full_name === systemUpdateRepository && run.head_sha === sha && run.head_branch === branch);
  const qa = await loadQaSteps(qaStatus({ state: 'ok', data: { workflow_runs: matching } }, sha, branch), read);
  if (qa.state === 'failed') return { ...candidateInfo, qa, state: 'failed', reason: 'The exact candidate failed compatibility or security checks. Review the results before retrying.' };
  if (qa.state === 'running' || qa.state === 'not-run') return { ...candidateInfo, qa, state: 'testing', reason: 'Waiting for the exact candidate compatibility and security results.' };
  if (qa.state !== 'passed' || !qa.steps || !requiredQaSteps.every(name => qa.steps?.some(step => step.name === name && step.state === 'success'))) {
    return { ...unavailable('Every required compatibility and security test must be verified before approval.'), qa };
  }
  if (staging.state === 'available' && staging.sha && staging.mainFreshness === 'current') {
    const staged = await readCommit(staging.sha, read);
    const approval = readReceipt(object(staged.commit).message, 'DALAYON_STAGE_APPROVAL_V1: ');
    if (approval.automatic === true && approval.mainSha === mainSha && approval.candidateSha === sha &&
      approval.kind === 'typescript-7' && approval.typescriptVersion === version && commitTree(candidate) && commitTree(candidate) === commitTree(staged) &&
      list(staged.parents).map(object).some(parent => gitCommit(parent.sha) === sha) && integer(approval.runId) && integer(approval.runAttempt)) {
      const result = await read(githubApi + '/actions/runs/' + approval.runId + '/attempts/' + approval.runAttempt);
      const run = result.state === 'ok' ? object(result.data) : {};
      if (run.id === approval.runId && run.run_attempt === approval.runAttempt && run.name === 'Stage System Update' &&
        run.event === 'workflow_dispatch' && run.head_branch === 'main' && run.head_sha === mainSha &&
        object(run.head_repository).full_name === systemUpdateRepository && run.status === 'completed' && run.conclusion === 'success') {
        return { ...candidateInfo, qa, state: 'staged', stageSha: staging.sha,
          reason: 'The approved migration is in private staging. Verify the staged website and TinaCMS before release.' };
      }
    }
  }
  return { ...candidateInfo, qa, state: 'ready', reason: 'The exact current candidate passed all required checks. Review and approve it for private staging.' };
}


export type SystemUpdateStatus = {
  checkedAt: string;
  packages: PackageStatus[];
  v4: V4ReleaseStatus;
  typescriptMigration?: TypeScriptMigrationStatus;
  automaticTypeScript?: AutomaticTypeScriptCandidate;
  technologyStack?: TechnologyStackStatus;
  openRequests: UpdateRequest[];
  history: UpdateRequest[];
  githubState: 'available' | 'unavailable';
  githubHistoryState: 'available' | 'unavailable';
  staging: StagingStatus;
  batch: SystemUpdateBatchStatus;
  affectedZodVersions: string[];
  currentMain?: string;
  mainQa?: QaStatus;
  mainVersions?: Record<string, string>;
  stagingVersions?: Record<string, string>;
  platformBaseline?: { node?: QaStatus; actions?: QaStatus };
  activity?: { kind: string; label: string; state: string; at?: string; url?: string; sha?: string; actor?: string }[];
};

const platformReviews = {
  'node-runtime': { workflow: 'review-node-runtime.yml', name: 'Review Node.js Runtime',
    jobs: ['Verify trusted runtime and candidate scope', 'Exact Node runtime website and integration compatibility', 'Confirm exact successful runtime review'] },
  'github-actions': { workflow: 'review-github-actions.yml', name: 'Review GitHub Actions Updates',
    jobs: ['Verify exact official action releases and protected changes', 'Isolated least-privilege action and application compatibility', 'Confirm the exact successful action review'] },
} as const;

export async function loadPlatformReviewStatus(kind: 'node-runtime' | 'github-actions', currentMain: string | undefined,
  read: Reader, target?: string, request?: Pick<UpdateRequest, 'number' | 'sha'>): Promise<QaStatus> {
  if (!currentMain) return { state: 'unknown', reason: 'Current main revision is unavailable.' };
  const specification = platformReviews[kind];
  const response = await read(`${githubApi}/actions/workflows/${specification.workflow}/runs?event=workflow_dispatch&head_sha=${currentMain}&per_page=100`);
  if (response.state !== 'ok' || !Array.isArray(object(response.data).workflow_runs) ||
      !Number.isSafeInteger(object(response.data).total_count) || Number(object(response.data).total_count) > 100) return { state: 'unknown' };
  const runs = list(object(response.data).workflow_runs).map(object).filter(run => {
    if (run.event !== 'workflow_dispatch' || run.head_branch !== 'main' ||
        gitCommit(run.head_sha) !== currentMain || object(run.head_repository).full_name !== systemUpdateRepository) return false;
    // GitHub may expose the configured workflow name or the dynamic run-name.
    // Both still have to match the exact platform target on this workflow.
    const title = typeof run.display_title === 'string' ? run.display_title : String(run.name ?? '');
    if (run.name !== specification.name && run.name !== title) return false;
    if (kind === 'github-actions') return title === `GitHub Actions review ${request?.number ?? 'baseline'} ${request?.sha ?? 'baseline'}`;
    if (target) return title === `Node runtime ${target} ${request?.sha ?? 'baseline'}`;
    const match = /^Node runtime (\d+\.\d+\.\d+) ([a-f0-9]{40}|baseline)$/.exec(title);
    return request && Boolean(match && match[2] === request.sha && stableVersion(match[1]));
  }).sort((a, b) => (Date.parse(date(b.created_at) ?? '') || 0) - (Date.parse(date(a.created_at) ?? '') || 0) || (integer(b.id) ?? 0) - (integer(a.id) ?? 0));
  const run = runs[0];
  if (!run) return { state: 'not-run', reason: 'No matching platform review for this exact current-main candidate.' };
  const runId = integer(run.id);
  const attempt = integer(run.run_attempt);
  const qa: QaStatus = { state: run.status === 'completed' ? run.conclusion === 'success' ? 'passed' : 'failed' : 'running',
    runId, attempt, checkedAt: date(run.updated_at), url: runId ? `${github}/actions/runs/${runId}` : undefined };
  if (!runId || !attempt) return { ...qa, state: 'unknown' };
  if (qa.state === 'passed' && qaReviewExpired(run)) return { ...qa, state: 'stale', reason: 'The exact platform review needs fresh tests before approval.' };
  if (qa.state === 'running') return qa;
  const result = await read(`${githubApi}/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=100`);
  const jobs = result.state === 'ok' ? list(object(result.data).jobs).map(object) : [];
  const steps = specification.jobs.map(name => ({ name, state: String(jobs.find(job => job.name === name)?.conclusion ?? 'unknown') }));
  const incomplete = steps.some(step => step.state !== 'success');
  const failedJob = jobs.find(job => job.conclusion === 'failure' || job.conclusion === 'timed_out');
  const failedStep = list(failedJob?.steps).map(object).find(step => step.conclusion === 'failure' || step.conclusion === 'timed_out');
  return { ...qa, steps, ...(qa.state === 'passed' && incomplete ? { state: 'unknown' as const, reason: 'Exact required platform jobs could not all be verified.' } : {}),
    ...(qa.state === 'failed' && failedJob ? { reason: `${String(failedJob.name).slice(0, 150)}${failedStep ? ` · ${String(failedStep.name).slice(0, 150)}` : ''}` } : {}) };
}

// Workflow activity comes from GitHub's exact repository runs, independent of
// closed PR history. It shows preparation, testing, approval, release and recovery.
function updateActivity(result: JsonResult): NonNullable<SystemUpdateStatus['activity']> {
  if (result.state !== 'ok') return [];
  const labels: Record<string, string> = {
    'update-all.yml': 'Combined update preparation', 'approve-update-all.yml': 'Private staging approval',
    'stage-system-update.yml': 'Individual staging approval', 'system-updates.yml': 'Compatibility and security tests',
    'prepare-system-release.yml': 'Private release preparation', 'apply-system-release.yml': 'Final approved release application', 'prepare-system-recovery.yml': 'Recovery preparation',
    'prepare-tinacms-v4.yml': 'TinaCMS v4 migration preparation',
    'prepare-typescript-7.yml': 'TypeScript 7 migration preparation', 'monitor-typescript-7.yml': 'TypeScript 7 compatibility monitor',
    'auto-typescript-7.yml': 'Automatic TypeScript 7 migration candidate',
    'auto-review-technology.yml': 'Automatic full-stack update review',
    'owner-cloud-update-approval.yml': 'Owner-approved version permission',
    'owner-cloud-updates.yml': 'Owner-approved cloud updates',
    'review-node-runtime.yml': 'Node runtime compatibility review',
    'review-github-actions.yml': 'GitHub Actions pin review',
    'retest-system-update.yml': 'Exact compatibility retest',
  };
  return list(object(result.data).workflow_runs).map(object).flatMap(run => {
    const file = typeof run.path === 'string' ? /^\.github\/workflows\/([\w-]+\.yml)(?:@.*)?$/.exec(run.path)?.[1] : undefined;
    const id = integer(run.id);
    const sha = gitCommit(run.head_sha);
    if (!file || !Object.hasOwn(labels, file) || !id || !sha || object(run.head_repository).full_name !== systemUpdateRepository ||
      !['workflow_dispatch', 'push', 'schedule', 'workflow_run'].includes(String(run.event))) return [];
    const login = object(run.triggering_actor ?? run.actor).login;
    const actor = typeof login === 'string' && /^[\w.\[\]-]{1,100}$/.test(login) ? login : undefined;
    return [{ kind: file, label: labels[file], state: run.status === 'completed' ? String(run.conclusion ?? 'unknown') : String(run.status ?? 'unknown'),
      at: date(run.updated_at), url: `${github}/actions/runs/${id}`, sha, actor }];
  }).slice(0, 12);
}

export async function loadSystemUpdateStatus(build: SystemUpdateBuild, fetcher: typeof fetch = fetch): Promise<SystemUpdateStatus> {
  const authenticatedFetch = githubSystemUpdateReadFetcher(fetcher);
  const reads = new Map<string, Promise<JsonResult>>();
  const read: Reader = url => {
    const immutableGitRead = url.startsWith(`${githubApi}/`) &&
      /(?:\/commits\/[a-f0-9]{40}$|\/git\/(?:trees|blobs)\/[a-f0-9]{40}$|\?ref=[a-f0-9]{40}$|\/compare\/[a-f0-9]{40}\.\.\.[a-f0-9]{40}\?)/.test(url);
    if (!url.startsWith('https://registry.npmjs.org/') && !immutableGitRead) return readSystemUpdateJson(url, authenticatedFetch);
    const previous = reads.get(url);
    if (previous) return previous;
    const result = readSystemUpdateJson(url, authenticatedFetch);
    reads.set(url, result);
    return result;
  };
  const checkedAt = new Date().toISOString();
  const [packageResults, scoped, pulls, closed, runs, branch, main, activityRuns] = await Promise.all([
    Promise.all(systemUpdatePackages.map(async pkg => ({ pkg, result: await read(`https://registry.npmjs.org/${encodeURIComponent(pkg.name)}/latest`) }))),
    read(tinaV4RegistryUrl('@tinacms/tinacms')),
    read(`${githubApi}/pulls?state=open&sort=updated&direction=desc&per_page=50`),
    read(`${githubApi}/pulls?state=closed&sort=updated&direction=desc&per_page=40`),
    read(`${githubApi}/actions/workflows/${systemUpdateWorkflow}/runs?event=pull_request&per_page=40`),
    read(`${githubApi}/branches/${systemUpdateBranch}`),
    read(`${githubApi}/branches/main`),
    read(`${githubApi}/actions/runs?per_page=50`),
  ]);
  const reportedPackages = packageResults.map(({ pkg, result }) => packageStatus(build, pkg, result));
  const v4 = evaluateTinaV4ReleaseStatus({
    tinacms: packageResults.find(({ pkg }) => pkg.name === 'tinacms')?.result ?? { state: 'unavailable' },
    '@tinacms/tinacms': scoped,
  }, build.coreVersions ?? {}, checkedAt);
  const currentMain = main.state === 'ok' && object(main.data).name === 'main' ? gitCommit(object(object(main.data).commit).sha) : undefined;
  const updates = updateRequests(pulls, runs, currentMain);
  const history = updateRequests(closed, runs);
  const requestedTypeScript = updates.requests.filter(request => request.state === 'open' && isTypeScript7Version(request.typescriptTarget))
    .map(request => request.typescriptTarget!).sort(compareStableVersions).at(-1);
  // Keep additional registry and upstream Actions reads within one dashboard
  // budget. Slow providers can only make the inventory partial, and must not
  // block the existing staging and approval verification routes.
  const stackDeadline = Date.now() + 14_000;
  const stackRead: Reader = async url => {
    const remaining = stackDeadline - Date.now();
    if (remaining <= 0) return { state: 'unavailable' };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([read(url), new Promise<JsonResult>(resolve => { timer = setTimeout(() => resolve({ state: 'unavailable' }), remaining); })]); }
    finally { if (timer) clearTimeout(timer); }
  };
  const stackStatus = build.technologyStack ? loadTechnologyStackStatus(build.technologyStack, currentMain, stackRead, checkedAt) : Promise.resolve(undefined);
  const packageMaintenance = Promise.all(reportedPackages.map(pkg => packageMaintenanceStatus(pkg, Boolean(currentMain && build.commit === currentMain), stackRead, checkedAt)));
  const mainQaStatus = currentMain ? read(`${githubApi}/actions/workflows/${systemUpdateWorkflow}/runs?branch=main&head_sha=${currentMain}&per_page=50`)
    .then(result => loadQaSteps(qaStatus(result, currentMain, 'main'), read))
    .then((qa): QaStatus => qa.state === 'passed' && !requiredQaSteps.every(name => qa.steps?.some(step => step.name === name && step.state === 'success'))
      ? { ...qa, state: 'unknown', reason: 'Every required main compatibility and security step could not be confirmed.' } : qa) : Promise.resolve(undefined);
  const scopeStatus = verifyDependencyScopes(updates.requests.filter(request => request.state === 'open'), currentMain, stackRead);
  const stageCommit = branch.state === 'ok' ? gitCommit(object(object(branch.data).commit).sha) : undefined;
  const mainLockStatus = currentMain && currentMain !== build.commit ? readDependencyLock(currentMain, stackRead) : Promise.resolve(undefined);
  const stageLockStatus = stageCommit && stageCommit !== build.commit ? readDependencyLock(stageCommit, stackRead) : Promise.resolve(undefined);
  const [staging, ancestryVerified, typescriptMigration] = await Promise.all([
    stagingStatus(branch, build, read, currentMain),
    verifyCandidateAncestry(updates.requests.filter(pr => pr.state === 'open'), currentMain, read)
      .then(requests => verifyMigrationCandidates(requests, v4, build, read)),
    build.typescriptToolchain || build.compiler || requestedTypeScript
      ? loadTypeScriptMigrationStatus(build, read, undefined, checkedAt, requestedTypeScript) : Promise.resolve(undefined),
  ]);
  const openRequests = await verifyTypeScriptCompatibility(ancestryVerified, build, read, typescriptMigration)
    .then(requests => Promise.all([
      verifyTypeScriptMigrationCandidates(requests, typescriptMigration, currentMain, read),
      verifyTechnologyMajorCandidates(requests, currentMain, read),
    ]).then(([compiler, generic]) => compiler.map((request, index) => request.candidateType === 'technology-major' ? generic[index] : request)));
  const affectedZodVersions = build.zodVersions.filter(version => {
    const stable = stableVersion(version);
    return !stable || compareStableVersions(stable, '4.6.6') < 0;
  });
  const [batch, automaticTypeScript, technologyStack, scopes, mainLock, stageLock, packages, mainQa] = await Promise.all([loadSystemUpdateBatchStatus(currentMain, pulls, staging, read),
    loadAutomaticTypeScriptCandidate(typescriptMigration, currentMain, staging, read, fetcher), stackStatus, scopeStatus, mainLockStatus, stageLockStatus, packageMaintenance, mainQaStatus]);
  const scopedRequests = openRequests.map(request => {
    const scope = scopes.find(entry => entry.number === request.number && entry.sha === request.sha);
    return scope ? { ...request, dependencyScopeState: scope.dependencyScopeState, dependencyScope: scope.dependencyScope } : request;
  });
  const [nodeBaseline, actionsBaseline, platformRequests, releaseRequests] = await Promise.all([
    technologyStack?.node.latest ? loadPlatformReviewStatus('node-runtime', currentMain, read, technologyStack.node.latest) : Promise.resolve(undefined),
    technologyStack ? loadPlatformReviewStatus('github-actions', currentMain, read) : Promise.resolve(undefined),
    Promise.all(scopedRequests.map(request => request.reviewPath ? loadPlatformReviewStatus(request.reviewPath, currentMain, read, undefined, request)
      .then(platformQa => ({ ...request, platformQa })) : Promise.resolve(request))),
    verifyPreparedReleaseCandidates(scopedRequests, currentMain, staging, read),
  ]);
  const checkedRequests = platformRequests.map((request, index) => request.branch.startsWith('cms-release/') ? releaseRequests[index] : request);
  const buildVersions = Object.fromEntries(build.technologyStack?.dependencies.flatMap(dependency => dependency.installed ? [[dependency.name, dependency.installed]] : []) ?? []);
  const mainDirect = mainLock ? directLockVersions(mainLock) : undefined;
  const stageDirect = stageLock ? directLockVersions(stageLock) : undefined;
  const appliedEntries = staging.appliedRelease?.dependenciesMatch ? staging.appliedRelease.report.included : [];
  const migration = staging.appliedMigration;
  const wasApplied = (request: UpdateRequest) => appliedEntries.some(entry => entry.number === request.number && entry.sha === request.sha) ||
    Boolean(migration?.dependenciesMatch && request.number === migration.pullRequest && request.sha === migration.candidateSha);
  const appliedRequests = checkedRequests.filter(wasApplied)
    .map(request => ({ ...request, state: 'applied' as const, stageEligible: false, qa: undefined }));
  const reviewedRequests = checkedRequests.filter(request => !appliedRequests.some(applied => applied.number === request.number)).map(request => {
    const exclusion = batch.report?.excluded.find(entry => entry.number === request.number && entry.sha === request.sha);
    return exclusion ? { ...request, stageEligible: false, reviewReason: exclusion.reason } : request;
  });
  return { checkedAt, packages, v4, typescriptMigration, automaticTypeScript, technologyStack, platformBaseline: { node: nodeBaseline, actions: actionsBaseline }, openRequests: reviewedRequests, currentMain, mainQa, activity: updateActivity(activityRuns),
    ...(currentMain && currentMain === build.commit ? { mainVersions: buildVersions } : mainDirect ? { mainVersions: Object.fromEntries(mainDirect) } : {}),
    ...(staging.sha && staging.sha === build.commit ? { stagingVersions: buildVersions } : stageDirect ? { stagingVersions: Object.fromEntries(stageDirect) } : {}),
    history: [...appliedRequests, ...history.requests.filter(pr => pr.state !== 'open').map(pr =>
      pr.state === 'closed' && wasApplied(pr) ? { ...pr, state: 'applied' as const } : pr)].slice(0, 8),
    githubState: updates.state, githubHistoryState: history.state, staging, batch, affectedZodVersions };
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
