import { isDeepStrictEqual } from 'node:util';
import { appendFileSync } from 'node:fs';

const repositoryName = 'dalayonwebsite-continuum/company-portfolio';
const mainBranch = 'main';
const stagingBranch = 'cms-updates';
const qaWorkflow = 'system-updates.yml';
const allowedPaths = new Set(['package.json', 'package-lock.json', 'tina/tina-lock.json']);
const typescriptMigrationPaths = new Set(['package.json', 'package-lock.json', 'tsconfig.json']);
const technologyMajorPaths = new Set(['package.json', 'package-lock.json']);
const stableVersion = /^(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/;
const npmPackageName = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const compilerToolchainNames = new Set(['typescript', 'astro', '@astrojs/check', '@astrojs/ts-content-mapper',
  '@astrojs/netlify', '@astrojs/node', '@astrojs/sitemap']);
const dependencyFields = new Set(['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'overrides']);
const directDependencyFields = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
const corePackages = ['tinacms', '@tinacms/tinacms'];
const maxMigrationFiles = 200;
export const maximumQaAgeMs = 72 * 60 * 60 * 1000;
const migrationEditorPaths = new Set([
  'src/editor/BlogPreview.astro', 'src/editor/EditorArticle.astro', 'src/editor/HomePreview.astro',
  'src/editor/PagePreview.astro', 'src/editor/ProjectPreview.astro', 'src/editor/SettingsBody.astro',
  'src/editor/SettingsPreview.astro', 'src/editor/SitePagePreview.astro', 'src/editor/StandalonePreview.astro',
  'src/editor/WorkPreview.astro', 'src/editor/content-updates.mjs', 'src/editor/data.ts', 'src/editor/islands.ts',
]);
const requiredQaSteps = [
  'Verify checked-out revision',
  'Install locked dependencies',
  'Test the security policy',
  'Test the staging policy',
  'Evaluate production and development advisories',
  'Install Chromium for browser checks',
  'Run isolated update compatibility tests',
];

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function isSha(value) {
  return typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
}

function isStableV4(value) {
  return typeof value === 'string' && /^4\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/.test(value);
}

function isStableV7(value) {
  return typeof value === 'string' && /^7\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/.test(value);
}

function verifyTypeScriptMigrationSelection(migration) {
  requireCondition(migration?.reviewed === true && isStableV7(migration.version),
    'Explicit review of the TypeScript migration and an exact stable 7.x.y release are required.');
}

function isTypeScriptMigration(migration) {
  return migration?.kind === 'typescript-7';
}

function isTechnologyMajor(migration) {
  return migration?.kind === 'technology-major';
}

function verifyTechnologyMajorSelection(migration) {
  requireCondition(migration?.reviewed === true, 'Explicit owner review of the major technology migration is required.');
}

function isTechnologyMajorBranch(branch) {
  return typeof branch === 'string' && branch.length <= 150 &&
    /^cms-migration\/technology-[A-Za-z0-9][A-Za-z0-9._-]*$/.test(branch);
}

function typeScriptMigrationBranch(version, mainSha) {
  return 'cms-migration/typescript-7-' + version + '-' + mainSha;
}

function verifyMigrationSelection(migration) {
  requireCondition(migration?.reviewed === true, 'Explicit review of the v4 migration is required.');
  requireCondition(corePackages.includes(migration.packageName), 'Select the official TinaCMS core package for the migration.');
  requireCondition(isStableV4(migration.version), 'Enter the exact stable TinaCMS v4 version (4.x.y).');
}

function isMigrationBranch(branch) {
  return typeof branch === 'string' && branch.length <= 150 &&
    /^cms-migration\/v4(?:[-/][A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*)?$/.test(branch);
}

export function readStageInputs(env) {
  const candidateType = env.CANDIDATE_TYPE || 'dependabot';
  requireCondition(['dependabot', 'tinacms-v4', 'typescript-7', 'typescript-7-auto', 'technology-major'].includes(candidateType), 'Choose a supported update type.');
  const automatic = candidateType === 'typescript-7-auto';
  const number = automatic ? undefined : Number(env.UPDATE_PR);
  requireCondition(automatic ? !env.UPDATE_PR : /^[1-9]\d*$/.test(env.UPDATE_PR ?? '') && Number.isSafeInteger(number),
    automatic ? 'Leave the pull request number blank for the automated TypeScript migration.' : 'Enter a valid positive candidate pull request number.');
  requireCondition(isSha(env.EXPECTED_HEAD_SHA), 'Enter the full, lowercase 40-character tested PR head SHA.');
  requireCondition(env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REF === 'refs/heads/main' &&
    env.GITHUB_REPOSITORY === repositoryName && isSha(env.GITHUB_SHA), 'Dispatch the workflow from DALAYON main only.');
  const actors = [...new Set([env.GITHUB_ACTOR, env.GITHUB_TRIGGERING_ACTOR])];
  requireCondition(actors.every(actor => typeof actor === 'string' && /^[\w.-]+$/.test(actor)),
    'An authenticated repository administrator must dispatch this workflow.');
  const runId = Number(env.GITHUB_RUN_ID);
  const runAttempt = Number(env.GITHUB_RUN_ATTEMPT);
  requireCondition(Number.isSafeInteger(runId) && runId > 0 && Number.isSafeInteger(runAttempt) && runAttempt > 0,
    'Invalid staging workflow identity.');
  const migration = candidateType === 'tinacms-v4' ? {
    reviewed: env.REVIEWED_MIGRATION === 'true',
    packageName: env.V4_CORE_PACKAGE,
    version: env.EXPECTED_V4_VERSION,
  } : candidateType === 'typescript-7' || automatic ? {
    kind: 'typescript-7', reviewed: env.REVIEWED_MIGRATION === 'true', version: env.EXPECTED_TYPESCRIPT_VERSION,
    ...(automatic ? { automatic: true } : {}),
  } : candidateType === 'technology-major' ? { kind: 'technology-major', reviewed: env.REVIEWED_MIGRATION === 'true' } : undefined;
  if (isTypeScriptMigration(migration)) verifyTypeScriptMigrationSelection(migration);
  else if (isTechnologyMajor(migration)) verifyTechnologyMajorSelection(migration);
  else if (migration) verifyMigrationSelection(migration);
  return {
    number,
    headSha: env.EXPECTED_HEAD_SHA,
    workflowSha: env.GITHUB_SHA,
    runId, runAttempt,
    reviewedTinaLock: env.REVIEWED_TINA_LOCK === 'true',
    actors,
    ...(migration ? { migration } : {}),
  };
}

export const stageApprovalMarker = 'DALAYON_STAGE_APPROVAL_V1: ';

export function stageApprovalReceipt(inputs, kind, candidateSha, majorVersions) {
  return stageApprovalMarker + JSON.stringify({ kind, mainSha: inputs.workflowSha, candidateSha,
    runId: inputs.runId, runAttempt: inputs.runAttempt,
    reviewedTinaLock: inputs.reviewedTinaLock === true,
    ...(kind === 'typescript-7' ? { typescriptVersion: inputs.migration.version, ...(inputs.migration.automatic ? { automatic: true } : {}) } : {}),
    ...(kind === 'technology-major' ? { majorVersions: verifyTechnologyMajorReceipt(majorVersions) } : {}),
    ...(inputs.number ? { pullRequest: inputs.number } : {}),
  });
}

export function verifyPullRequest(pr, inputs, mainSha) {
  requireCondition(pr?.number === inputs.number && pr.state === 'open' && !pr.merged && pr.draft === false,
    'The candidate PR must be open and ready for review.');
  const sameRepository = pr.head?.repo?.full_name === repositoryName && pr.base?.repo?.full_name === repositoryName;
  if (inputs.migration) {
    if (isTypeScriptMigration(inputs.migration)) {
      verifyTypeScriptMigrationSelection(inputs.migration);
      requireCondition(sameRepository && pr.user?.type === 'User' && typeof pr.user.login === 'string' &&
        pr.head.ref === typeScriptMigrationBranch(inputs.migration.version, mainSha),
        'A TypeScript migration must be a reviewed, same-repository human-authored prepared branch PR from current main.');
    } else if (isTechnologyMajor(inputs.migration)) {
      verifyTechnologyMajorSelection(inputs.migration);
      const dependabot = pr.user?.login === 'dependabot[bot]' && pr.user?.type === 'Bot' && /^dependabot\/npm_and_yarn\//.test(pr.head?.ref ?? '');
      const reviewedDeveloper = pr.user?.type === 'User' && typeof pr.user.login === 'string' && isTechnologyMajorBranch(pr.head?.ref);
      requireCondition(sameRepository && (dependabot || reviewedDeveloper),
        'A major technology migration requires a same-repository npm Dependabot PR or a human-authored cms-migration/technology-* review PR.');
    } else {
      verifyMigrationSelection(inputs.migration);
      requireCondition(sameRepository && pr.user?.type === 'User' && typeof pr.user.login === 'string' &&
        isMigrationBranch(pr.head.ref), 'A v4 migration must be a reviewed, same-repository human-authored cms-migration/v4 branch PR.');
    }
  } else {
    requireCondition(sameRepository && pr.user?.login === 'dependabot[bot]' && pr.user?.type === 'Bot' &&
      pr.head?.ref?.startsWith('dependabot/'), 'Only same-repository Dependabot update PRs can use this staging workflow.');
  }
  requireCondition(pr.base.ref === mainBranch && pr.base.sha === mainSha,
    'The candidate must target the current main commit.');
  requireCondition(pr.head.sha === inputs.headSha, 'The PR head changed after review. Verify the new SHA and run QA again.');
  requireCondition(Number.isInteger(pr.changed_files) && pr.changed_files >= 1 &&
    pr.changed_files <= (isTechnologyMajor(inputs.migration) ? technologyMajorPaths.size : isTypeScriptMigration(inputs.migration) ? typescriptMigrationPaths.size : inputs.migration ? maxMigrationFiles : allowedPaths.size),
    inputs.migration ? 'The migration file set is too large for this reviewed workflow.' :
      'The update must contain dependency manifest or lockfile changes only.');
}

function isMigrationPath(path) {
  if (typeof path !== 'string' || !path.split('/').every(segment => /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(segment)) ||
    path.split('/').some(segment => ['node_modules', '__generated__'].includes(segment))) return false;
  return allowedPaths.has(path) || migrationEditorPaths.has(path) ||
    /^tina\.config\.(?:ts|mts|js|mjs)$/.test(path) ||
    /^tina\/.+\.(?:ts|tsx|mts|js|jsx|mjs|astro|css)$/.test(path);
}

function verifyMigrationFiles(files, reviewedTinaLock) {
  const touched = files.flatMap(file => [file.filename, ...(file.previous_filename ? [file.previous_filename] : [])]);
  requireCondition(new Set(touched.map(path => String(path).toLowerCase())).size === touched.length &&
    files.every(file => isMigrationPath(file.filename) &&
      (file.status === 'renamed' ? isMigrationPath(file.previous_filename) :
        ['added', 'modified', 'removed'].includes(file.status) && !file.previous_filename)),
    'The migration changes protected files or unsupported paths. Review outside the migration staging workflow.');
  requireCondition(['package.json', 'package-lock.json'].every(path =>
    files.some(file => file.filename === path && file.status === 'modified')),
    'A v4 migration must change the existing package.json and resolved package-lock.json.');
  requireCondition(reviewedTinaLock || !touched.includes('tina/tina-lock.json'),
    'Review the generated Tina schema lock changes and confirm them in the dispatch before staging.');
  return files;
}

function verifyTypeScriptMigrationFiles(files) {
  requireCondition(new Set(files.map(file => file.filename)).size === files.length &&
    files.every(file => typescriptMigrationPaths.has(file.filename) && file.status === 'modified' && !file.previous_filename),
    'The TypeScript migration changes protected files. Only the existing package manifest, resolved lockfile and reviewed tsconfig are permitted.');
  requireCondition(['package.json', 'package-lock.json'].every(path => files.some(file => file.filename === path)),
    'A TypeScript 7 migration must change the existing package manifest and resolved lockfile.');
  return files;
}

export function verifyComparison(compare, pr, mainSha, reviewedTinaLock, migration = false) {
  requireCondition(compare?.status === 'ahead' && compare.behind_by === 0 && compare.ahead_by > 0 &&
    compare.base_commit?.sha === mainSha && compare.merge_base_commit?.sha === mainSha,
    'Main must be an ancestor of the tested candidate. Update the PR from main and rerun QA.');
  const files = compare.files;
  requireCondition(Array.isArray(files) && (pr ? files.length === pr.changed_files : migration === 'typescript-7' && files.length <= typescriptMigrationPaths.size),
    'Could not confirm the complete candidate file change list.');
  if (migration === 'technology-major') {
    requireCondition(files.length === technologyMajorPaths.size && new Set(files.map(file => file.filename)).size === files.length &&
      files.every(file => technologyMajorPaths.has(file.filename) && file.status === 'modified' && !file.previous_filename),
      'A major technology migration must change the existing package manifest and resolved lockfile only. Code or infrastructure changes need normal developer review.');
    return files.map(file => file.filename);
  }
  if (migration === 'typescript-7') return verifyTypeScriptMigrationFiles(files);
  if (migration) return verifyMigrationFiles(files, reviewedTinaLock);
  requireCondition(new Set(files.map(file => file.filename)).size === files.length &&
    files.every(file => allowedPaths.has(file.filename) && file.status === 'modified' && !file.previous_filename),
    'Candidates changing anything outside existing dependency and schema lockfiles require separate review.');
  requireCondition(files.some(file => file.filename === 'package-lock.json'),
    'A dependency update must include the resolved package-lock.json.');
  requireCondition(reviewedTinaLock || !files.some(file => file.filename === 'tina/tina-lock.json'),
    'Review the generated Tina schema lock changes and confirm them in the dispatch before staging.');
  return files.map(file => file.filename);
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Dependabot updates normally retain the direct dependency names and replace
// version specifications. Manifest scripts and dependency sources must not
// change in the automatic staging path.
function safeVersionChanges(previous, proposed) {
  if (isDeepStrictEqual(previous, proposed)) return true;
  if (isObject(previous) && isObject(proposed)) {
    const keys = Object.keys(previous);
    return keys.length === Object.keys(proposed).length &&
      keys.every(key => Object.hasOwn(proposed, key) && safeVersionChanges(previous[key], proposed[key]));
  }
  // Allow standard stable registry versions and ranges, never URLs, paths,
  // package aliases or executable scripts.
  return typeof previous === 'string' && isRegistryVersionRange(proposed);
}

function isRegistryVersionRange(value) {
  return typeof value === 'string' && value.length <= 150 &&
    /^(?=[0-9~^*<>=xX|\s.]*\d)[0-9~^*<>=xX|\s.]+$/.test(value);
}

export function verifyManifest(previous, proposed) {
  requireCondition(isObject(previous) && isObject(proposed), 'Invalid dependency manifest.');
  for (const key of new Set([...Object.keys(previous), ...Object.keys(proposed)])) {
    if (isDeepStrictEqual(previous[key], proposed[key])) continue;
    requireCondition(dependencyFields.has(key) && safeVersionChanges(previous[key], proposed[key]),
      'The manifest contains changes beyond existing registry dependency versions. Use normal developer review.');
  }
}

function isTinaPackage(name) {
  return name === 'tinacms' || /^@tinacms\/[a-z0-9][a-z0-9._-]*$/.test(name);
}

function directCores(manifest) {
  return directDependencyFields.flatMap(field => corePackages.flatMap(packageName => {
    const dependencies = manifest[field] ?? {};
    return Object.hasOwn(dependencies, packageName) ? [{ field, packageName, version: dependencies[packageName] }] : [];
  }));
}

export function verifyMigrationManifest(previous, proposed, migration) {
  verifyMigrationSelection(migration);
  requireCondition(isObject(previous) && isObject(proposed), 'Invalid migration dependency manifest.');
  requireCondition(directDependencyFields.every(field => [previous, proposed].every(manifest =>
    !Object.hasOwn(manifest, field) || isObject(manifest[field]))), 'Invalid migration dependency manifest.');
  for (const field of new Set([...Object.keys(previous), ...Object.keys(proposed)])) {
    if (isDeepStrictEqual(previous[field], proposed[field])) continue;
    const before = previous[field] ?? {};
    const after = proposed[field] ?? {};
    if (directDependencyFields.includes(field)) {
      requireCondition(isObject(before) && isObject(after) &&
        Object.keys(before).every(name => Object.hasOwn(after, name) || isTinaPackage(name)) &&
        Object.entries(after).every(([name, spec]) => (Object.hasOwn(before, name) || isTinaPackage(name)) && isRegistryVersionRange(spec)),
        'Migration dependency changes must use supported registry versions and add or remove TinaCMS packages only.');
    } else {
      requireCondition(field === 'overrides' && safeVersionChanges(before, after),
        'Migration changes to manifest scripts, runtime settings or unsupported dependency overrides require separate review.');
    }
  }
  const cores = directCores(proposed);
  requireCondition(cores.length === 1 && ['dependencies', 'devDependencies'].includes(cores[0].field) &&
    cores[0].packageName === migration.packageName && cores[0].version === migration.version,
    'The reviewed migration must pin exactly one official TinaCMS core directly to the selected stable v4 version.');
}

export function verifyTypeScriptMigrationManifest(previous, proposed, migration) {
  verifyTypeScriptMigrationSelection(migration);
  requireCondition(isObject(previous) && isObject(proposed) && directDependencyFields.every(field => [previous, proposed]
    .every(manifest => !Object.hasOwn(manifest, field) || isObject(manifest[field]))), 'Invalid TypeScript migration dependency manifest.');
  for (const field of new Set([...Object.keys(previous), ...Object.keys(proposed)])) {
    if (isDeepStrictEqual(previous[field], proposed[field])) continue;
    requireCondition(['dependencies', 'devDependencies'].includes(field),
      'The TypeScript migration may change coordinated registry toolchain dependencies only. Scripts, overrides and runtime settings are protected.');
    const before = previous[field] ?? {};
    const after = proposed[field] ?? {};
    for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (isDeepStrictEqual(before[name], after[name])) continue;
      requireCondition(compilerToolchainNames.has(name) &&
        (Object.hasOwn(before, name) || (field === 'devDependencies' && name === '@astrojs/ts-content-mapper')) &&
        (Object.hasOwn(after, name) ? isRegistryVersionRange(after[name]) : field === 'devDependencies' && name === '@astrojs/check'),
        'TypeScript migration dependency changes are limited to the reviewed toolchain. Unrelated dependency additions, removals and versions are protected.');
    }
  }
  requireCondition(proposed.devDependencies?.typescript === migration.version &&
    directDependencyFields.filter(field => Object.hasOwn(proposed[field] ?? {}, 'typescript')).length === 1,
    'Pin the reviewed official TypeScript 7 version exactly as a development dependency.');
  const checker = proposed.devDependencies?.['@astrojs/check'];
  const mapper = proposed.devDependencies?.['@astrojs/ts-content-mapper'];
  requireCondition(Boolean(checker) !== Boolean(mapper) && (!mapper || /^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(mapper)),
    'Retain a compatible Astro checker or pin the official stable Astro content mapper. Both diagnostic strategies cannot be selected together.');
}

export function verifyTypeScriptMigrationConfig(previous, proposed, manifest) {
  requireCondition(isObject(previous) && isObject(proposed), 'Invalid TypeScript configuration.');
  const usesMapper = Boolean(manifest.devDependencies?.['@astrojs/ts-content-mapper']);
  const expected = usesMapper ? { ...previous, contentMappers: [{ package: '@astrojs/ts-content-mapper', extensions: ['.astro'] }] } : previous;
  requireCondition(isDeepStrictEqual(expected, proposed),
    'TypeScript configuration must preserve the existing diagnostic coverage. Only the exact official Astro content mapper may be added.');
}

// Classify the resolved versions, independent of PR titles or declared ranges.
// The exact candidate lock also captures every transitive package resolution.
function directVersionChanges(previousManifest, proposedManifest, previousLock, proposedLock) {
  const names = [...new Set(directDependencyFields.flatMap(field => Object.keys(proposedManifest[field] ?? {})))].sort();
  return names.flatMap(name => {
    const before = previousLock?.packages?.['node_modules/' + name]?.version;
    const after = proposedLock?.packages?.['node_modules/' + name]?.version;
    requireCondition(npmPackageName.test(name) && typeof before === 'string' && typeof after === 'string' &&
      directDependencyFields.some(field => Object.hasOwn(previousManifest[field] ?? {}, name)),
    'Could not confirm existing direct dependency versions for ' + name + '.');
    if (before === after) return [];
    requireCondition(stableVersion.test(before) && stableVersion.test(after),
      'Non-stable direct dependency releases require normal developer review: ' + name + '.');
    return [{ name, from: before, to: after }];
  });
}

function majorVersion(version) {
  return Number(version.split('.')[0]);
}

export function verifyRoutineTechnologyMajorUpdate(previousManifest, proposedManifest, previousLock, proposedLock) {
  requireCondition(!directVersionChanges(previousManifest, proposedManifest, previousLock, proposedLock)
    .some(change => majorVersion(change.from) !== majorVersion(change.to)),
  'A direct major dependency change requires explicit review via the appropriate major migration staging path.');
}

export function verifyTechnologyMajorManifest(previous, proposed, migration) {
  verifyTechnologyMajorSelection(migration);
  verifyManifest(previous, proposed);
  requireCondition(isDeepStrictEqual(previous.overrides, proposed.overrides),
    'Major technology migrations may not change dependency overrides. Review override changes separately.');
}

export function verifyTechnologyMajorReceipt(changes) {
  requireCondition(Array.isArray(changes) && changes.length > 0 && changes.length <= 100 &&
    new Set(changes.map(change => change?.name)).size === changes.length && changes.every(change =>
      isObject(change) && typeof change.name === 'string' && npmPackageName.test(change.name) &&
      typeof change.from === 'string' && typeof change.to === 'string' && stableVersion.test(change.from) &&
      stableVersion.test(change.to) && Object.keys(change).sort().join(',') === 'from,name,to' &&
      majorVersion(change.to) > majorVersion(change.from)), 'Invalid exact technology major approval versions.');
  return changes;
}

export function verifyTechnologyMajorLock(previousManifest, proposedManifest, previousLock, proposedLock, pr) {
  verifyResolvedRegistryLock(previousManifest, previousLock);
  verifyResolvedRegistryLock(proposedManifest, proposedLock);
  const changes = directVersionChanges(previousManifest, proposedManifest, previousLock, proposedLock);
  const majors = changes.filter(change => majorVersion(change.from) !== majorVersion(change.to));
  verifyTechnologyMajorReceipt(majors);
  requireCondition(changes.length <= 100, 'Too many direct dependency releases in one major migration. Review a smaller candidate.');
  for (const name of [...corePackages, 'typescript']) {
    const baseline = coreMajor(previousLock, name);
    const target = coreMajor(proposedLock, name);
    const dedicated = name === 'typescript' ? 7 : 4;
    if (target === undefined || baseline === target || target < dedicated) continue;
    requireCondition(baseline !== undefined && baseline >= dedicated && majors.some(change => change.name === name),
      'The initial core or compiler major crossing (including transitive changes) requires its dedicated reviewed migration path: ' + name + '.');
  }
  for (const [path, current] of Object.entries(proposedLock.packages)) {
    const previous = previousLock.packages[path];
    if (!path || previous?.version !== current.version) continue;
    requireCondition(previous.resolved === current.resolved && previous.integrity === current.integrity,
      'An unchanged locked version has a different package artifact: ' + path + '.');
  }
  for (const change of majors) {
    const core = corePackages.includes(change.name);
    const compiler = change.name === 'typescript';
    if (!core && !compiler) continue;
    requireCondition(core ? majorVersion(change.from) >= 4 : majorVersion(change.from) >= 7,
      core ? 'The initial TinaCMS v4 core crossing requires its dedicated reviewed migration path.' :
        'The initial TypeScript 7 crossing requires its dedicated reviewed migration path.');
    requireCondition(pr?.user?.type === 'User' && isTechnologyMajorBranch(pr.head?.ref),
      'Future TinaCMS core and TypeScript majors require a developer-reviewed technology migration branch and supported diagnostic coverage.');
  }
  return { changes, majors };
}

export async function verifyOfficialTechnologyReleases(changes, proposedLock, fetcher = fetch) {
  const verified = [];
  // Bound concurrent calls against the public npm registry. No repository
  // credentials are sent and candidate code is never executed by this check.
  for (let index = 0; index < changes.length; index += 5) {
    const group = await Promise.all(changes.slice(index, index + 5).map(async change => {
      const { name, to } = change;
      requireCondition(typeof name === 'string' && npmPackageName.test(name) && typeof to === 'string' && stableVersion.test(to),
        'Invalid official registry release request.');
      const response = await fetcher('https://registry.npmjs.org/' + encodeURIComponent(name) + '/' + encodeURIComponent(to), {
        headers: { Accept: 'application/json', 'User-Agent': 'DALAYON-System-Updates' },
        redirect: 'error', signal: AbortSignal.timeout(15000),
      });
      requireCondition(response?.ok, 'Could not verify official stable registry release ' + name + '@' + to + '.');
      const raw = await response.text();
      requireCondition(raw.length <= 2 * 1024 * 1024, 'Invalid official release metadata for ' + name + '.');
      const release = JSON.parse(raw);
      const locked = proposedLock.packages['node_modules/' + name];
      const tarball = 'https://registry.npmjs.org/' + name + '/-/' + name.split('/').at(-1) + '-' + to + '.tgz';
      requireCondition(release?.name === name && release.version === to && release.dist?.tarball === tarball &&
        isIntegrity(release.dist?.integrity) && locked?.resolved === tarball && locked.integrity === release.dist.integrity,
      'The candidate does not resolve the exact official stable registry artifact for ' + name + '@' + to + '.');
      return { name, version: to, tarball, integrity: release.dist.integrity };
    }));
    verified.push(...group);
  }
  return verified;
}

function coreMajor(lock, name) {
  const entry = lock?.packages?.[`node_modules/${name}`];
  if (!entry) return undefined;
  const version = entry.version;
  requireCondition(typeof version === 'string' && /^\d{1,9}\.\d{1,9}\.\d{1,9}(?:[-+][A-Za-z0-9.-]+)?$/.test(version),
    'The resolved TinaCMS core version could not be verified.');
  return Number(version.split('.')[0]);
}

export function verifyRoutineCoreUpdate(previousLock, proposedLock, previousManifest, proposedManifest) {
  requireCondition(isObject(previousLock?.packages) && isObject(proposedLock?.packages),
    'The resolved dependency lockfiles could not be verified.');
  for (const [lock, manifest] of [[previousLock, previousManifest], [proposedLock, proposedManifest]]) {
    if (!manifest) continue;
    for (const direct of directCores(manifest)) {
      requireCondition(coreMajor(lock, direct.packageName) !== undefined &&
        lock.packages['']?.[direct.field]?.[direct.packageName] === direct.version,
        'The direct TinaCMS core declaration does not match the resolved lockfile.');
    }
  }
  for (const name of corePackages) {
    const previous = coreMajor(previousLock, name);
    const proposed = coreMajor(proposedLock, name);
    requireCondition(proposed === undefined || proposed < 4 || previous === proposed,
      'A TinaCMS core major migration requires the explicit reviewed v4 migration staging path.');
  }
  verifyRoutineTypeScriptUpdate(previousLock, proposedLock);
}

function verifyRoutineTypeScriptUpdate(previousLock, proposedLock) {
  const previous = previousLock?.packages?.['node_modules/typescript']?.version;
  const proposed = proposedLock?.packages?.['node_modules/typescript']?.version;
  const major = version => typeof version === 'string' && /^\d{1,9}\.\d{1,9}\.\d{1,9}(?:[-+].+)?$/.test(version) ? Number(version.split('.')[0]) : undefined;
  const proposedMajor = major(proposed);
  requireCondition(proposedMajor === undefined || proposedMajor < 7 || proposedMajor === major(previous),
    'A TypeScript major migration requires the explicit reviewed TypeScript 7 migration staging path.');
}

function isRegistryTarball(value) {
  if (typeof value !== 'string' || !value.startsWith('https://registry.npmjs.org/')) return false;
  try {
    const url = new URL(value);
    return url.origin === 'https://registry.npmjs.org' && !url.username && !url.password && !url.search && !url.hash &&
      url.pathname.endsWith('.tgz');
  } catch {
    return false;
  }
}

function isIntegrity(value) {
  return typeof value === 'string' && /^sha512-[A-Za-z0-9+/]{86}==$/.test(value);
}

const installedPackagePath = /^(?:node_modules\/(?:@[A-Za-z0-9][A-Za-z0-9._-]*\/)?[A-Za-z0-9][A-Za-z0-9._-]*)(?:\/node_modules\/(?:@[A-Za-z0-9][A-Za-z0-9._-]*\/)?[A-Za-z0-9][A-Za-z0-9._-]*)*$/;

export async function verifyOfficialV4Release(migration, fetcher = fetch) {
  verifyMigrationSelection(migration);
  const response = await fetcher('https://registry.npmjs.org/' + encodeURIComponent(migration.packageName) + '/latest', {
    headers: { Accept: 'application/json', 'User-Agent': 'DALAYON-System-Updates' },
    redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  requireCondition(response.ok, 'Could not verify the official stable TinaCMS v4 release. Check npm before retrying.');
  const raw = await response.text();
  requireCondition(raw.length <= 2 * 1024 * 1024, 'Invalid official TinaCMS release metadata.');
  const release = JSON.parse(raw);
  requireCondition(release.name === migration.packageName && release.version === migration.version && isStableV4(release.version) &&
    isRegistryTarball(release.dist?.tarball) && isIntegrity(release.dist?.integrity),
    'The selected exact version is not the verified latest stable official TinaCMS v4 release.');
  return { tarball: release.dist.tarball, integrity: release.dist.integrity };
}

export async function verifyOfficialTypeScript7Release(migration, fetcher = fetch) {
  verifyTypeScriptMigrationSelection(migration);
  const response = await fetcher('https://registry.npmjs.org/typescript/latest', {
    headers: { Accept: 'application/json', 'User-Agent': 'DALAYON-System-Updates' }, redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  requireCondition(response.ok, 'Could not verify the official stable TypeScript 7 release. Check npm before retrying.');
  const raw = await response.text();
  requireCondition(raw.length <= 2 * 1024 * 1024, 'Invalid official TypeScript release metadata.');
  const release = JSON.parse(raw);
  requireCondition(release.name === 'typescript' && release.version === migration.version &&
    release.dist?.tarball === `https://registry.npmjs.org/typescript/-/typescript-${migration.version}.tgz` && isIntegrity(release.dist?.integrity),
    'The selected exact version is not the verified latest stable official TypeScript 7 release.');
  return { tarball: release.dist.tarball, integrity: release.dist.integrity };
}

function verifyResolvedRegistryLock(manifest, lock) {
  requireCondition(isObject(lock) && lock.lockfileVersion === 3 && isObject(lock.packages) && isObject(lock.packages['']) &&
    lock.name === manifest.name && lock.packages[''].name === manifest.name && lock.version === manifest.version &&
    lock.packages[''].version === manifest.version && directDependencyFields.every(field =>
      isDeepStrictEqual(lock.packages[''][field] ?? {}, manifest[field] ?? {})),
    'The npm lockfile does not match the reviewed package manifest.');
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path) continue;
    requireCondition(installedPackagePath.test(path) && isObject(entry) && !entry.link && typeof entry.version === 'string' &&
      isRegistryTarball(entry.resolved) && isIntegrity(entry.integrity),
      'The migration lockfile must resolve regular npm registry packages with SHA-512 integrity only.');
  }
}

export function verifyMigrationLock(manifest, lock, migration, official) {
  verifyResolvedRegistryLock(manifest, lock);
  const core = lock.packages['node_modules/' + migration.packageName];
  requireCondition(core?.version === migration.version && core.resolved === official.tarball && core.integrity === official.integrity,
    'The selected core is not locked to the exact official stable v4 package.');
}

export function verifyTypeScriptMigrationLock(previousLock, manifest, lock, migration, official) {
  verifyResolvedRegistryLock(manifest, lock);
  const previousVersion = previousLock?.packages?.['node_modules/typescript']?.version;
  requireCondition(typeof previousVersion === 'string' && /^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(previousVersion) &&
    Number(previousVersion.split('.')[0]) < 7, 'The TypeScript 7 migration must start from the verified pre-v7 compiler baseline.');
  const compiler = lock.packages['node_modules/typescript'];
  requireCondition(compiler?.version === migration.version && compiler.resolved === official.tarball && compiler.integrity === official.integrity,
    'The compiler is not locked to the exact official stable TypeScript 7 artifact.');
  // Tina remains a separately reviewed major migration. Also preserve every
  // directly declared Tina core version in this coordinated compiler update.
  for (const name of corePackages) requireCondition(
    previousLock.packages?.['node_modules/' + name]?.version === lock.packages['node_modules/' + name]?.version,
    'The TypeScript migration may not replace TinaCMS core. Review that update separately.');
}

export function selectLatestQaRun(runs, pr, workflowId, mainSha) {
  requireCondition(Array.isArray(runs), 'GitHub did not return the candidate QA results.');
  const matches = runs.filter(run => run.event === 'pull_request' && run.workflow_id === workflowId &&
    run.head_sha === pr.head.sha && run.head_branch === pr.head.ref && run.head_repository?.full_name === repositoryName &&
    run.pull_requests?.some(link => link.number === pr.number && link.head?.sha === pr.head.sha));
  matches.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id);
  const latest = matches[0];
  requireCondition(latest?.name === 'System Updates QA' && latest.status === 'completed' && latest.conclusion === 'success' &&
    Number.isSafeInteger(latest.id) && Number.isInteger(latest.run_attempt) && latest.run_attempt > 0,
    'The latest System Updates QA pull-request run for this exact head must complete successfully.');
  requireCondition(latest.pull_requests.some(link => link.number === pr.number &&
    link.head.sha === pr.head.sha && link.base?.ref === mainBranch && link.base.sha === mainSha),
    'The successful run tested a different main commit. Refresh the candidate and run QA again.');
  assertFreshQaRun(latest);
  return latest;
}

// A passing result does not remain indefinitely valid if official advisories or
// the build environment change. Use the run start, not a mutable update timestamp.
export function assertFreshQaRun(run, now = Date.now()) {
  const startedAt = Date.parse(run?.run_started_at || run?.created_at);
  requireCondition(Number.isFinite(startedAt) && Number.isFinite(now) &&
    startedAt <= now + 5 * 60 * 1000 && now - startedAt <= maximumQaAgeMs,
  'Candidate QA or its security audit is older than 72 hours or has an unverifiable timestamp. Run fresh QA on this exact candidate.');
  return new Date(startedAt).toISOString();
}

export function verifyQaJobs(jobs) {
  const job = Array.isArray(jobs) && jobs.find(item => item.name === 'Compatibility and security');
  requireCondition(job && job.conclusion === 'success' && Array.isArray(job.steps) &&
    requiredQaSteps.every(name => job.steps.some(step => step.name === name && step.conclusion === 'success')),
    'The latest candidate QA did not pass every required compatibility and security check.');
}

export function createRepositoryApi(token) {
  requireCondition(typeof token === 'string' && token.length > 0, 'The staging workflow is missing its GitHub token.');
  const baseUrl = 'https://api.github.com/repos/' + repositoryName;
  async function request(path, options = {}) {
    const { method = 'GET', body, raw = false, allowMissing = false, redirectLocation = false } = options;
    const response = await fetch(baseUrl + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: redirectLocation ? 'manual' : 'error',
      signal: AbortSignal.timeout(30000),
    });
    if (redirectLocation) {
      requireCondition(response.status === 302 && response.headers.get('location'), 'Could not verify the publication artifact download.');
      return response.headers.get('location');
    }
    if (allowMissing && response.status === 404) return null;
    requireCondition(response.ok, 'GitHub API request failed: ' + method + ' ' + path + ' (HTTP ' + response.status + ').');
    if (response.status === 204) return null;
    return raw ? response.text() : response.json();
  }
  return { request };
}

async function readRef(api, branch, allowMissing = false) {
  const ref = await api.request('/git/ref/heads/' + branch, { allowMissing });
  if (ref === null && allowMissing) return null;
  requireCondition(ref?.ref === 'refs/heads/' + branch && ref.object?.type === 'commit' && isSha(ref.object.sha),
    'Could not verify the requested branch ref.');
  return ref.object.sha;
}

async function readCommit(api, sha) {
  const commit = await api.request('/git/commits/' + sha);
  requireCondition(commit?.sha === sha && isSha(commit.tree?.sha), 'Could not verify the candidate commit tree.');
  return commit;
}

async function verifyManifestFiles(api, commit, files) {
  const root = await api.request('/git/trees/' + commit.tree.sha);
  requireCondition(root && !root.truncated && Array.isArray(root.tree), 'Could not verify the dependency file types.');
  for (const file of files) {
    let entry;
    if (file === 'tina/tina-lock.json') {
      const directory = root.tree.find(item => item.path === 'tina');
      requireCondition(directory?.type === 'tree' && isSha(directory.sha), 'Invalid Tina schema directory.');
      const subtree = await api.request('/git/trees/' + directory.sha);
      requireCondition(subtree && !subtree.truncated && Array.isArray(subtree.tree), 'Could not verify the Tina schema lock file.');
      entry = subtree.tree.find(item => item.path === 'tina-lock.json');
    } else {
      entry = root.tree.find(item => item.path === file);
    }
    requireCondition(entry?.type === 'blob' && entry.mode === '100644' && isSha(entry.sha),
      'Dependency files must remain regular, non-executable files.');
  }
}

async function readRecursiveTree(api, commit) {
  const result = await api.request('/git/trees/' + commit.tree.sha + '?recursive=1');
  requireCondition(result && !result.truncated && Array.isArray(result.tree), 'Could not verify the complete migration file tree.');
  return result.tree;
}

function verifyRegularPath(tree, path) {
  const entries = tree.filter(item => typeof item.path === 'string' && item.path.toLowerCase() === path.toLowerCase());
  requireCondition(entries.length === 1 && entries[0].path === path && entries[0].type === 'blob' &&
    entries[0].mode === '100644' && isSha(entries[0].sha),
    'Migration files must remain regular, non-executable files without case collisions.');
}

async function verifyMigrationFileTypes(api, commit, mainSha, files) {
  const tree = await readRecursiveTree(api, commit);
  for (const file of files) {
    if (file.status !== 'removed') verifyRegularPath(tree, file.filename);
  }
  const removals = files.filter(file => file.status === 'removed' || file.status === 'renamed');
  if (removals.length) {
    const original = await readRecursiveTree(api, await readCommit(api, mainSha));
    for (const file of removals) verifyRegularPath(original, file.previous_filename ?? file.filename);
  }
}

async function readJsonFile(api, file, sha, maxBytes) {
  const text = await api.request('/contents/' + file + '?ref=' + sha, { raw: true });
  requireCondition(typeof text === 'string' && Buffer.byteLength(text, 'utf8') <= maxBytes, 'Could not read ' + file + '.');
  return JSON.parse(text);
}

const readManifest = (api, sha) => readJsonFile(api, 'package.json', sha, 1024 * 1024);
const readLockfile = (api, sha) => readJsonFile(api, 'package-lock.json', sha, 16 * 1024 * 1024);

export function selectLatestAutomaticQaRun(runs, headSha, branch, workflowId) {
  requireCondition(Array.isArray(runs), 'GitHub did not return the automatic candidate QA results.');
  const matches = runs.filter(run => run.event === 'workflow_dispatch' && run.workflow_id === workflowId &&
    run.head_sha === headSha && run.head_branch === branch && run.head_repository?.full_name === repositoryName);
  matches.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id);
  const latest = matches[0];
  requireCondition(latest?.name === 'System Updates QA' && latest.status === 'completed' && latest.conclusion === 'success' &&
    Number.isSafeInteger(latest.id) && Number.isInteger(latest.run_attempt) && latest.run_attempt > 0,
    'The latest System Updates QA dispatch for this exact automatic candidate must complete successfully.');
  assertFreshQaRun(latest);
  return latest;
}

async function readLatestQa(api, pr, mainSha, automaticBranch, sha) {
  const workflow = await api.request('/actions/workflows/' + qaWorkflow);
  requireCondition(workflow?.name === 'System Updates QA' && workflow.path === '.github/workflows/' + qaWorkflow &&
    Number.isSafeInteger(workflow.id), 'The expected System Updates QA workflow is missing.');
  const results = await api.request('/actions/workflows/' + qaWorkflow + '/runs?event=' + (automaticBranch ? 'workflow_dispatch' : 'pull_request') + '&head_sha=' + (automaticBranch ? sha : pr.head.sha) + '&per_page=100');
  requireCondition(results?.total_count <= 100, 'Too many candidate QA runs to verify safely.');
  const latest = automaticBranch ? selectLatestAutomaticQaRun(results?.workflow_runs, sha, automaticBranch, workflow.id) :
    selectLatestQaRun(results?.workflow_runs, pr, workflow.id, mainSha);
  const jobs = await api.request('/actions/runs/' + latest.id + '/attempts/' + latest.run_attempt + '/jobs?per_page=100');
  verifyQaJobs(jobs?.jobs);
  return latest;
}

async function verifyAdministrators(api, actors) {
  for (const actor of actors) {
    const access = await api.request('/collaborators/' + encodeURIComponent(actor) + '/permission');
    requireCondition(access?.permission === 'admin',
      'Only a DALAYON repository administrator may stage a candidate.');
  }
}

async function verifyCurrentCandidate(api, inputs, mainSha, originalQa, automaticBranch) {
  requireCondition(await readRef(api, mainBranch) === mainSha, 'Main advanced during staging. Refresh the candidate and rerun QA.');
  let pr;
  if (automaticBranch) {
    requireCondition(await readRef(api, automaticBranch) === inputs.headSha, 'The automatic candidate branch changed after review.');
  } else {
    pr = await api.request('/pulls/' + inputs.number);
    verifyPullRequest(pr, inputs, mainSha);
  }
  const latest = await readLatestQa(api, pr, mainSha, automaticBranch, inputs.headSha);
  requireCondition(latest.id === originalQa.id && latest.run_attempt === originalQa.run_attempt,
    'A newer candidate QA run appeared during staging. Review it before trying again.');
}

async function verifyTypeScriptPreparation(api, comparison, mainSha, migration, officialRelease, automaticBranch, candidateCommit, observation, readPublication) {
  requireCondition(Number.isInteger(comparison.total_commits) && comparison.total_commits >= 2 && comparison.total_commits <= 100 &&
    Array.isArray(comparison.commits) && comparison.commits.length === comparison.total_commits && isSha(comparison.commits[0]?.sha),
    'Could not verify the complete migration history and prepared baseline.');
  const [initial, baseline] = await Promise.all([readCommit(api, comparison.commits[0].sha), readCommit(api, mainSha)]);
  const marker = 'DALAYON_TYPESCRIPT7_PREPARATION_V1: ';
  const records = typeof initial.message === 'string' ? initial.message.split('\n').filter(line => line.startsWith(marker)) : [];
  requireCondition(initial.tree.sha === baseline.tree.sha && isDeepStrictEqual(initial.parents?.map(parent => parent.sha), [mainSha]) &&
    records.length === 1 && records[0].length <= 8192, 'The trusted TypeScript migration preparation receipt is missing or does not match current main.');
  const receipt = JSON.parse(records[0].slice(marker.length));
  requireCondition(receipt?.mainSha === mainSha && receipt.version === migration.version && receipt.tarball === officialRelease.tarball &&
    receipt.integrity === officialRelease.integrity && typeof receipt.observationRevision === 'string' && /^[a-f0-9]{64}$/.test(receipt.observationRevision) &&
    Number.isSafeInteger(receipt.runId) && receipt.runId > 0 && Number.isSafeInteger(receipt.runAttempt) && receipt.runAttempt > 0,
    'The migration preparation receipt does not match the reviewed official release.');
  const automatic = migration.automatic === true;
  if (automatic) {
    requireCondition(receipt.mode === 'automatic' && receipt.observationRevision === observation.revision &&
      comparison.total_commits === 2 && comparison.commits[1]?.sha === candidateCommit.sha &&
      isDeepStrictEqual(candidateCommit.parents?.map(parent => parent.sha), [initial.sha]),
      'The automatic candidate must descend directly from its exact current preparation receipt.');
    const marker = 'DALAYON_TYPESCRIPT7_AUTOMATIC_CANDIDATE_V1: ';
    const markers = typeof candidateCommit.message === 'string' ? candidateCommit.message.split('\n').filter(line => line.startsWith(marker)) : [];
    requireCondition(markers.length === 1 && markers[0].length <= 8192, 'The automatic candidate receipt is missing.');
    const candidate = JSON.parse(markers[0].slice(marker.length));
    requireCondition(candidate.mainSha === mainSha && candidate.version === migration.version && candidate.branch === automaticBranch &&
      candidate.preparationSha === initial.sha && candidate.observationRevision === receipt.observationRevision &&
      candidate.runId === receipt.runId && candidate.runAttempt === receipt.runAttempt && /^[a-f0-9]{64}$/.test(candidate.artifactDigest),
      'The automatic candidate receipt does not match its exact preparation.');
    const publication = await readPublication(api, receipt.runId, receipt.runAttempt, mainSha);
    requireCondition(isDeepStrictEqual(publication, { ...candidate, headSha: candidateCommit.sha }),
      'The trusted automatic publication artifact does not match the exact candidate.');
  } else requireCondition(receipt.mode !== 'automatic', 'Automatic migrations require their dedicated owner approval path.');
  const workflowFile = automatic ? 'auto-typescript-7.yml' : 'prepare-typescript-7.yml';
  const workflowName = automatic ? 'Automatic TypeScript 7 migration candidate' : 'Prepare TypeScript 7 migration';
  const workflow = await api.request('/actions/workflows/' + workflowFile);
  const run = await api.request('/actions/runs/' + receipt.runId + '/attempts/' + receipt.runAttempt);
  requireCondition(workflow?.name === workflowName && workflow.path === '.github/workflows/' + workflowFile &&
    Number.isSafeInteger(workflow.id) && run?.id === receipt.runId && run.run_attempt === receipt.runAttempt &&
    run.workflow_id === workflow.id && run.name === workflow.name && (run.event === 'workflow_dispatch' || automatic && run.event === 'workflow_run') && run.head_branch === mainBranch &&
    run.head_sha === mainSha && run.head_repository?.full_name === repositoryName && (automatic || run.status === 'completed' && run.conclusion === 'success'),
    'The trusted preparation workflow must match the exact receipt.');
  if (automatic) {
    const jobs = await api.request('/actions/runs/' + receipt.runId + '/attempts/' + receipt.runAttempt + '/jobs?per_page=100');
    const publication = jobs?.jobs?.find(job => job.name === 'Publish guarded review branch');
    requireCondition(publication && ['Validate candidate artifact and publish guarded branch', 'Upload publication receipt'].every(name =>
      publication.steps?.some(step => step.name === name && step.conclusion === 'success')),
      'The exact trusted automatic candidate publication job must pass.');
  }
}

async function verifyTypeScriptObservation(observeTypeScript, lock, version) {
  requireCondition(typeof observeTypeScript === 'function', 'The trusted TypeScript compatibility observation is unavailable.');
  const observation = await observeTypeScript(lock, version);
  requireCondition(observation?.target === version && observation.state === 'review' && observation.prepareAllowed === true,
    'Current upstream TypeScript compatibility evidence is incomplete or waiting. Refresh System Updates and review before staging.');
  return observation;
}

export async function stageUpdate(api, inputs, fetcher = fetch, observeTypeScript, readPublication = async (...args) =>
  (await import('./auto-typescript-7-artifact.mjs')).readPublicationArtifact(...args), verifyRegistryArtifacts = async (...args) =>
  (await import('./registry-release-evidence.mjs')).verifyRoutineRegistryArtifacts(...args)) {
  await verifyAdministrators(api, inputs.actors);
  const mainSha = await readRef(api, mainBranch);
  requireCondition(mainSha === inputs.workflowSha, 'Main advanced after dispatch. Run staging from the latest main branch.');
  const migration = inputs.migration;
  const typescriptMigration = isTypeScriptMigration(migration);
  const technologyMajor = isTechnologyMajor(migration);
  let automaticBranch, observation, pr;
  let typescriptBaseline;
  if (typescriptMigration && migration.automatic) {
    verifyTypeScriptMigrationSelection(migration);
    typescriptBaseline = await readLockfile(api, mainSha);
    observation = await verifyTypeScriptObservation(observeTypeScript, typescriptBaseline, migration.version);
    requireCondition(/^[a-f0-9]{64}$/.test(observation.revision), 'The exact current compatibility evidence revision is missing.');
    automaticBranch = typeScriptMigrationBranch(migration.version, mainSha) + '-auto-' + observation.revision.slice(0, 16);
    requireCondition(await readRef(api, automaticBranch, true) === inputs.headSha, 'The selected automatic candidate is missing, stale or changed.');
  } else {
    pr = await api.request('/pulls/' + inputs.number);
    verifyPullRequest(pr, inputs, mainSha);
  }
  const comparison = await api.request('/compare/' + mainSha + '...' + inputs.headSha + '?per_page=100');
  const files = verifyComparison(comparison, pr, mainSha, inputs.reviewedTinaLock,
    typescriptMigration ? 'typescript-7' : technologyMajor ? 'technology-major' : Boolean(migration));
  const candidateCommit = await readCommit(api, inputs.headSha);
  const previousManifest = await readManifest(api, mainSha);
  const proposedManifest = await readManifest(api, inputs.headSha);
  let officialRelease, technologyPlan, technologyLock;
  let baseRegistryLock, candidateRegistryLock;
  if (typescriptMigration) {
    await verifyMigrationFileTypes(api, candidateCommit, mainSha, files);
    verifyTypeScriptMigrationManifest(previousManifest, proposedManifest, migration);
    typescriptBaseline ??= await readLockfile(api, mainSha);
    const candidateLock = await readLockfile(api, inputs.headSha);
    [baseRegistryLock, candidateRegistryLock] = [typescriptBaseline, candidateLock];
    const previousConfig = await readJsonFile(api, 'tsconfig.json', mainSha, 64 * 1024);
    const candidateConfig = await readJsonFile(api, 'tsconfig.json', inputs.headSha, 64 * 1024);
    verifyTypeScriptMigrationConfig(previousConfig, candidateConfig, proposedManifest);
    officialRelease = await verifyOfficialTypeScript7Release(migration, fetcher);
    verifyTypeScriptMigrationLock(typescriptBaseline, proposedManifest, candidateLock, migration, officialRelease);
    await verifyTypeScriptPreparation(api, comparison, mainSha, migration, officialRelease, automaticBranch, candidateCommit, observation, readPublication);
    if (!automaticBranch) await verifyTypeScriptObservation(observeTypeScript, typescriptBaseline, migration.version);
  } else if (technologyMajor) {
    await verifyManifestFiles(api, candidateCommit, files);
    verifyTechnologyMajorManifest(previousManifest, proposedManifest, migration);
    technologyLock = await readLockfile(api, inputs.headSha);
    [baseRegistryLock, candidateRegistryLock] = [await readLockfile(api, mainSha), technologyLock];
    technologyPlan = verifyTechnologyMajorLock(previousManifest, proposedManifest, baseRegistryLock, technologyLock, pr);
    officialRelease = await verifyOfficialTechnologyReleases(technologyPlan.changes, technologyLock, fetcher);
  } else if (migration) {
    await verifyMigrationFileTypes(api, candidateCommit, mainSha, files);
    verifyMigrationManifest(previousManifest, proposedManifest, migration);
    officialRelease = await verifyOfficialV4Release(migration, fetcher);
    const candidateLock = await readLockfile(api, inputs.headSha);
    [baseRegistryLock, candidateRegistryLock] = [await readLockfile(api, mainSha), candidateLock];
    verifyMigrationLock(proposedManifest, candidateLock, migration, officialRelease);
    verifyRoutineTypeScriptUpdate(baseRegistryLock, candidateLock);
  } else {
    await verifyManifestFiles(api, candidateCommit, files);
    verifyManifest(previousManifest, proposedManifest);
    const [previousLock, proposedLock] = await Promise.all([readLockfile(api, mainSha), readLockfile(api, inputs.headSha)]);
    [baseRegistryLock, candidateRegistryLock] = [previousLock, proposedLock];
    verifyRoutineCoreUpdate(previousLock, proposedLock, previousManifest, proposedManifest);
    verifyRoutineTechnologyMajorUpdate(previousManifest, proposedManifest, previousLock, proposedLock);
  }
  const registryArtifacts = await verifyRegistryArtifacts(baseRegistryLock, candidateRegistryLock);
  const qa = await readLatestQa(api, pr, mainSha, automaticBranch, inputs.headSha);

  const previousStaging = await readRef(api, stagingBranch, true);
  const title = automaticBranch ? 'Stage Automatic TypeScript 7 Migration' :
    (typescriptMigration ? 'Stage TypeScript 7 Migration PR #' : technologyMajor ? 'Stage Major Technology Migration PR #' :
      migration ? 'Stage TinaCMS v4 Migration PR #' : 'Stage System Update PR #') + inputs.number;
  const reviewedRelease = typescriptMigration ? '\nReviewed compiler release: typescript@' + migration.version :
    technologyMajor ? '\nReviewed major versions: ' + technologyPlan.majors.map(change => change.name + '@' + change.to).join(', ') :
      migration ? '\nReviewed core release: ' + migration.packageName + '@' + migration.version : '';
  const kind = typescriptMigration ? 'typescript-7' : technologyMajor ? 'technology-major' : migration ? 'tinacms-v4' : 'routine';
  const message = title + '\n\nCandidate: ' + inputs.headSha + reviewedRelease +
    '\nVerified QA run: ' + qa.id + ' (attempt ' + qa.run_attempt + ')' +
    '\nVerified changed registry artifacts: ' + registryArtifacts + '\n' +
    stageApprovalReceipt(inputs, kind, inputs.headSha, technologyPlan?.majors);
  let stagedSha;
  let alreadyStaged = false;
  if (previousStaging) {
    const previousCommit = await readCommit(api, previousStaging);
    if (previousCommit.tree.sha === candidateCommit.tree.sha &&
      previousCommit.parents?.some(parent => parent.sha === inputs.headSha) && previousCommit.message === message) {
      // An earlier staging run may have written the branch successfully even
      // before dispatching QA. A different approval run records a new receipt.
      stagedSha = previousStaging;
      alreadyStaged = true;
    }
  }
  if (!alreadyStaged) {
    // Preserve the staging history while building the exact tested candidate
    // tree. A force update, reset or main merge is never required.
    const parents = [...new Set([...(previousStaging ? [previousStaging] : []), inputs.headSha])];
    const commit = await api.request('/git/commits', {
      method: 'POST',
      body: {
        message,
        tree: candidateCommit.tree.sha,
        parents,
      },
    });
    requireCondition(isSha(commit?.sha) && commit.tree?.sha === candidateCommit.tree.sha &&
      isDeepStrictEqual(commit.parents?.map(parent => parent.sha), parents),
      'The staging commit does not match the tested candidate tree and expected history.');
    stagedSha = commit.sha;
  }

  // Recheck mutable state immediately before the only branch write. A
  // non-forced ref update also rejects a concurrent non-ancestor change.
  if (typescriptMigration) {
    requireCondition(isDeepStrictEqual(await verifyOfficialTypeScript7Release(migration, fetcher), officialRelease),
      'Official TypeScript 7 release metadata changed during staging. Review the release and candidate again.');
    const currentObservation = await verifyTypeScriptObservation(observeTypeScript, typescriptBaseline, migration.version);
    requireCondition(!automaticBranch || currentObservation.revision === observation.revision, 'Upstream compatibility evidence changed during staging. Review the fresh candidate.');
  } else if (technologyMajor) {
    requireCondition(isDeepStrictEqual(await verifyOfficialTechnologyReleases(technologyPlan.changes, technologyLock, fetcher), officialRelease),
      'Official technology release metadata changed during staging. Review the exact candidate again.');
  } else if (migration) {
    requireCondition(isDeepStrictEqual(await verifyOfficialV4Release(migration, fetcher), officialRelease),
      'Official TinaCMS v4 release metadata changed during staging. Review the release and candidate again.');
  }
  requireCondition(await verifyRegistryArtifacts(baseRegistryLock, candidateRegistryLock) === registryArtifacts,
    'Changed official registry release evidence no longer matches the reviewed candidate.');
  await verifyCurrentCandidate(api, inputs, mainSha, qa, automaticBranch);
  requireCondition(await readRef(api, stagingBranch, true) === previousStaging,
    'Another staging update advanced the branch. Review the current stage and try again.');

  if (!previousStaging) {
    await api.request('/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + stagingBranch, sha: stagedSha } });
  } else if (stagedSha !== previousStaging) {
    await api.request('/git/refs/heads/' + stagingBranch, { method: 'PATCH', body: { sha: stagedSha, force: false } });
  }
  requireCondition(await readRef(api, stagingBranch) === stagedSha,
    'The staging branch changed during the ref update. Verify its current state before retrying.');
  console.log('Staged ' + (automaticBranch ? 'automatic TypeScript candidate' : 'candidate PR #' + inputs.number) + ' at ' + stagedSha + '.');

  // GITHUB_TOKEN-generated ref changes normally suppress push-triggered
  // Actions. workflow_dispatch is an exception. QA receives no write
  // credentials and verifies the expected staging SHA before any tests.
  try {
    await api.request('/actions/workflows/' + qaWorkflow + '/dispatches', {
      method: 'POST',
      body: { ref: stagingBranch, inputs: { expected_head_sha: stagedSha } },
    });
  } catch {
    throw new Error('The staging branch was updated to ' + stagedSha +
      ', but QA dispatch failed. Manually run System Updates QA on cms-updates for that exact commit.');
  }
  requireCondition(await readRef(api, mainBranch) === mainSha,
    'The candidate was staged and QA dispatched, but main advanced during staging. Refresh the candidate before release.');
  return { stagedSha, candidateSha: inputs.headSha, qaRun: qa.id, alreadyStaged };
}

export async function runStage(env = process.env) {
  const inputs = readStageInputs(env);
  // Only an immutable main checkout runs the official ecosystem observation.
  // The candidate tree is never executed by the privileged staging workflow.
  const observeTypeScript = isTypeScriptMigration(inputs.migration)
    ? (await import('./typescript-migration-observation.mjs')).readTypeScriptMigrationObservation : undefined;
  const result = await stageUpdate(createRepositoryApi(env.GH_TOKEN), inputs, fetch,
    observeTypeScript && ((lock, version) => observeTypeScript(lock, version, env.GH_TOKEN)));
  const summary = [
    '## System update staged',
    '',
    inputs.migration?.automatic ? '- Reviewed automatic TypeScript 7 candidate' : '- ' + (isTypeScriptMigration(inputs.migration) ? 'Reviewed TypeScript 7 migration' :
      isTechnologyMajor(inputs.migration) ? 'Reviewed major technology migration' : inputs.migration ? 'Reviewed TinaCMS v4 migration' : 'Dependabot') + ' PR: #' + inputs.number,
    ...(isTypeScriptMigration(inputs.migration) ? ['- Verified compiler release: typescript@' + inputs.migration.version] :
      inputs.migration && !isTechnologyMajor(inputs.migration) ? ['- Verified core release: ' + inputs.migration.packageName + '@' + inputs.migration.version] : []),
    '- Tested candidate: ' + result.candidateSha,
    '- Candidate QA: https://github.com/' + repositoryName + '/actions/runs/' + result.qaRun,
    '- Staging ref: ' + stagingBranch + ' at ' + result.stagedSha,
    '',
    'Read-only QA was requested for the exact staging commit. Review its successful result and the matching private Netlify deploy before approving release.',
    '',
  ].join('\n');
  console.log(summary);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
  return result;
}
