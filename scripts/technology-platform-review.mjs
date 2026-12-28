import { appendFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const repository = 'dalayonwebsite-continuum/company-portfolio';
const stable = /^(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/;
const shaPattern = /^[a-f0-9]{40}$/;
const actionNames = ['checkout', 'setup-node', 'upload-artifact', 'download-artifact'];
const maxFiles = 60;
const workflowPath = /^\.github\/workflows\/[\w.-]+\.ya?ml$/;
const nodePin = /^(\s*node-version\s*:\s*)(["']?)(\d+(?:\.\d+\.\d+)?)(\2)(\s*(?:#.*)?)$/;
const actionPin = /^(\s*(?:-\s*)?uses:\s*actions\/(checkout|setup-node|upload-artifact|download-artifact)@)([a-f0-9]{40})(\s*(?:#\s*v\d+\.\d+\.\d+)?\s*)$/;

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

export function readReviewInputs(env) {
  requireCondition(env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REF === 'refs/heads/main' &&
    env.GITHUB_REPOSITORY === repository && shaPattern.test(env.GITHUB_SHA ?? ''), 'Dispatch from the DALAYON main branch only.');
  const kind = env.REVIEW_KIND;
  requireCondition(kind === 'node' || kind === 'actions', 'Choose a supported platform review.');
  const actors = [...new Set([env.GITHUB_ACTOR, env.GITHUB_TRIGGERING_ACTOR])];
  const autoRun = env.AUTO_REVIEW_RUN || '';
  const autoAttempt = env.AUTO_REVIEW_ATTEMPT || '';
  const automatic = autoRun !== '' || autoAttempt !== '';
  requireCondition(automatic ? actors.length === 1 && actors[0] === 'github-actions[bot]' &&
    /^[1-9]\d*$/.test(autoRun) && Number.isSafeInteger(Number(autoRun)) &&
    /^[1-9]\d*$/.test(autoAttempt) && Number.isSafeInteger(Number(autoAttempt)) :
    actors.every(actor => typeof actor === 'string' && /^[\w.-]+$/.test(actor)),
    'The platform review must have an authenticated administrator or an exact trusted automatic review run.');
  const numberText = env.UPDATE_PR || '';
  const number = Number(numberText);
  const headSha = env.EXPECTED_HEAD_SHA || '';
  const hasCandidate = numberText !== '' || headSha !== '';
  requireCondition(!hasCandidate || /^[1-9]\d*$/.test(numberText) && Number.isSafeInteger(number) && shaPattern.test(headSha),
    'Enter both the exact pull request number and tested head SHA, or neither when testing only the current baseline.');
  const version = env.EXPECTED_NODE_VERSION;
  requireCondition(kind !== 'node' || stable.test(version ?? ''), 'Select an exact stable Node.js version (x.y.z).');
  return { kind, actors, mainSha: env.GITHUB_SHA, ...(automatic ? { automatic: { run: Number(autoRun), attempt: Number(autoAttempt) } } : {}),
    ...(hasCandidate ? { number, headSha } : {}), ...(kind === 'node' ? { version } : {}) };
}

function compareVersion(a, b) {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const result = (left[i] || 0) - (right[i] || 0);
    if (result) return result;
  }
  return 0;
}

export function verifyNodeRelease(version, releases, schedule, currentPin, now = new Date()) {
  requireCondition(stable.test(version) && /^\d+(?:\.\d+\.\d+)?$/.test(currentPin) && compareVersion(version, currentPin) >= 0,
    'Select a verified stable Node.js version at or above the current build runtime.');
  const release = Array.isArray(releases) && releases.find(item => item?.version === `v${version}`);
  const series = schedule?.[`v${version.split('.')[0]}`];
  const released = Date.parse(release?.date);
  const lts = Date.parse(series?.lts);
  const end = Date.parse(series?.end);
  requireCondition(typeof release?.lts === 'string' && release.lts.length > 0 && Array.isArray(release.files) && release.files.includes('linux-x64') &&
    Number.isFinite(released) && released <= now.getTime() && Number.isFinite(lts) && lts <= now.getTime() &&
    Number.isFinite(end) && end - now.getTime() > 60 * 24 * 60 * 60 * 1000,
    'The exact Node.js version must be an official released LTS with a supported Linux build and more than 60 days of support.');
  return release.version.slice(1);
}

export function readNetlifyNodePin(source) {
  const section = source.match(/^\[build\.environment\]\s*$\r?\n([\s\S]*?)(?=^\[|$(?![\s\S]))/m)?.[1];
  const matches = section?.match(/^\s*NODE_VERSION\s*=\s*"\d+(?:\.\d+\.\d+)?"\s*$/gm) || [];
  requireCondition(matches.length === 1 && [...source.matchAll(/^\s*NODE_VERSION\s*=/gm)].length === 1, 'Could not verify the single trusted Netlify Node pin.');
  return matches[0].match(/"(\d+(?:\.\d+\.\d+)?)"/)[1];
}

function textLines(value) {
  return value.split(/\r?\n/);
}

function linesChanged(before, after, verify) {
  const previous = textLines(before);
  const proposed = textLines(after);
  requireCondition(previous.length === proposed.length, 'A platform update may only change existing reviewed version lines.');
  let changed = 0;
  for (let i = 0; i < previous.length; i++) {
    if (previous[i] === proposed[i]) continue;
    requireCondition(verify(previous[i], proposed[i]), 'A platform update changes protected configuration or executable workflow logic.');
    changed++;
  }
  requireCondition(changed > 0, 'No recognized platform version change was found.');
}

function verifyNodeWorkflow(before, after, version) {
  linesChanged(before, after, (oldLine, newLine) => {
    const pin = oldLine.match(nodePin);
    return pin && newLine === `${pin[1]}${pin[2]}${version}${pin[4]}${pin[5]}`;
  });
}

/** The trusted review executes only code whose exact configuration delta was inspected. */
export function verifyNodeCandidate(files, version) {
  requireCondition(stable.test(version) && files.has('netlify.toml') && files.has('.github/workflows/system-updates.yml'),
    'A Node migration must set the exact tested Netlify build pin and System Updates QA runtime.');
  for (const [path, { before, after }] of files) {
    if (path === 'netlify.toml') {
      readNetlifyNodePin(before);
      requireCondition(readNetlifyNodePin(after) === version, 'The Netlify runtime pin must match the exact verified Node version.');
      linesChanged(before, after, (oldLine, newLine) => {
        const pin = oldLine.match(/^(\s*NODE_VERSION\s*=\s*")(\d+(?:\.\d+\.\d+)?)("\s*)$/);
        return pin && newLine === `${pin[1]}${version}${pin[3]}`;
      });
    } else if (workflowPath.test(path)) {
      verifyNodeWorkflow(before, after, version);
      requireCondition(textLines(after).filter(line => nodePin.test(line)).every(line => line.match(nodePin)[3] === version),
        'Every Node setup pin in a changed workflow must match the exact reviewed release.');
    } else if (path === 'infra/gmail-push/Dockerfile') {
      linesChanged(before, after, (oldLine, newLine) => /^FROM node:\d+(?:\.\d+\.\d+)?-slim$/.test(oldLine) && newLine === `FROM node:${version}-slim`);
    } else if (!['package.json', 'package-lock.json'].includes(path)) {
      throw new Error('The runtime candidate changes protected project files. Use a human-reviewed migration with separate code checks.');
    }
  }
  const manifest = files.get('package.json');
  const lockfile = files.get('package-lock.json');
  requireCondition(Boolean(manifest) === Boolean(lockfile), 'A Node engine range change must update the root lockfile metadata as well.');
  if (manifest) {
    const oldManifest = JSON.parse(manifest.before);
    const newManifest = JSON.parse(manifest.after);
    const oldLock = JSON.parse(lockfile.before);
    const newLock = JSON.parse(lockfile.after);
    requireCondition(typeof oldManifest.engines?.node === 'string' && oldLock.packages?.['']?.engines?.node === oldManifest.engines.node &&
      newManifest.engines?.node === `>=${version}` && newLock.packages?.['']?.engines?.node === newManifest.engines.node,
      'Use a consistent minimum Node engine range matching the exact candidate runtime.');
    oldManifest.engines.node = newManifest.engines.node;
    oldLock.packages[''].engines.node = newManifest.engines.node;
    requireCondition(isDeepStrictEqual(oldManifest, newManifest) && isDeepStrictEqual(oldLock, newLock),
      'Runtime review may change only the Node engine metadata, never package sources, scripts or dependencies.');
  }
  return { testDocker: files.has('infra/gmail-push/Dockerfile') };
}

// After a successful baseline test, mechanically prepare only recognized
// runtime selectors in the exact trusted revision. A new candidate must still
// pass its own QA and provider compatibility review before approval.
export function buildNodeRuntimeProposal(sources, version) {
  requireCondition(stable.test(version), 'A runtime proposal needs the exact tested stable Node release.');
  const files = new Map();
  for (const [path, before] of sources) {
    let after = before;
    if (path === 'netlify.toml') {
      const current = readNetlifyNodePin(before);
      requireCondition(compareVersion(version, current) >= 0, 'A runtime proposal cannot downgrade the Netlify runtime.');
      after = before.replace(/^(\s*NODE_VERSION\s*=\s*")\d+(?:\.\d+\.\d+)?("[^\r\n]*)$/m,
        (_, prefix, suffix) => `${prefix}${version}${suffix}`);
    } else if (workflowPath.test(path)) {
      after = before.split('\n').map(line => {
        const newline = line.endsWith('\r') ? '\r' : '';
        const raw = newline ? line.slice(0, -1) : line;
        const pin = raw.match(nodePin);
        if (!pin) {
          requireCondition(!/^\s*node-version\s*:/.test(raw) ||
            ['.github/workflows/review-node-runtime.yml', '.github/workflows/review-github-actions.yml'].includes(path) &&
            /^\s*node-version\s*:\s*\$\{\{ needs\.verify\.outputs\.node_version \}\}\s*$/.test(raw),
          'An unrecognized runtime selector requires individual review.');
          return line;
        }
        requireCondition(compareVersion(version, pin[3]) >= 0, 'A runtime proposal cannot downgrade a CI runtime.');
        return `${pin[1]}${pin[2]}${version}${pin[4]}${pin[5]}${newline}`;
      }).join('\n');
    } else if (path === 'infra/gmail-push/Dockerfile') {
      const match = before.match(/^FROM node:(\d+(?:\.\d+\.\d+)?)-slim$/m);
      requireCondition(match && compareVersion(version, match[1]) >= 0, 'The Gmail worker runtime requires separate review.');
      after = before.replace(match[0], `FROM node:${version}-slim`);
    } else {
      throw new Error('A runtime proposal may only inspect trusted configuration files.');
    }
    if (after !== before) files.set(path, { before, after });
  }
  if (files.size) verifyNodeCandidate(files, version);
  return files;
}

export function prepareNodeRuntimeProposal(env = process.env) {
  requireCondition(env.GITHUB_REPOSITORY === repository && env.GITHUB_REF === 'refs/heads/main' &&
    shaPattern.test(env.GITHUB_SHA) && env.GITHUB_SHA === execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() &&
    stable.test(env.EXPECTED_NODE_VERSION ?? '') && env.RUNNER_TEMP, 'Prepare a runtime proposal on the exact tested trusted main only.');
  requireCondition(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim() === '', 'The trusted review checkout must be clean.');
  const paths = ['netlify.toml', 'infra/gmail-push/Dockerfile', ...readdirSync('.github/workflows').filter(name => /^[\w.-]+\.ya?ml$/.test(name)).map(name => '.github/workflows/' + name)];
  const sources = new Map(paths.map(path => [path, readFileSync(path, 'utf8')]));
  const files = buildNodeRuntimeProposal(sources, env.EXPECTED_NODE_VERSION);
  const output = join(env.RUNNER_TEMP, 'dalayon-node-runtime-proposal');
  mkdirSync(output, { recursive: true });
  try {
    for (const [path, { after }] of files) writeFileSync(path, after);
    const patch = execFileSync('git', ['diff', '--no-ext-diff', '--', ...paths], { encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 });
    writeFileSync(join(output, 'runtime.patch'), patch);
    writeFileSync(join(output, 'review.json'), JSON.stringify({ mainSha: env.GITHUB_SHA, version: env.EXPECTED_NODE_VERSION,
      runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT, files: [...files.keys()],
      status: 'baseline-tested-proposal', furtherReview: 'Apply to an isolated runtime migration PR. Exact PR, provider and Docker QA are required before approval.' }, null, 2) + '\n');
  } finally {
    for (const [path, { before }] of files) writeFileSync(path, before);
  }
  return files.size;
}

function parseActionPins(workflows) {
  const pins = new Map();
  for (const [path, source] of workflows) {
    for (const line of textLines(source)) {
      if (!/^\s*(?:-\s*)?uses:\s*/.test(line)) continue;
      // The independently inspected official action sources are invoked as
      // local actions by the trusted test harness. They are not remote pins.
      if (path === '.github/workflows/review-github-actions.yml' &&
        /^\s*(?:-\s*)?uses:\s*\.\/\.technology-action-review\/(checkout|setup-node|upload-artifact|download-artifact)\s*$/.test(line)) continue;
      const match = line.match(actionPin);
      requireCondition(match, 'Unrecognized or unpinned CI action. Review expanded action support as a separate workflow change.');
      const [, , name, sha] = match;
      requireCondition(!pins.has(name) || pins.get(name) === sha, 'Inconsistent action pins. Coordinate all uses of the same action.');
      pins.set(name, sha);
    }
  }
  requireCondition(actionNames.every(name => pins.has(name)), 'The expected trusted CI action set could not be verified.');
  return pins;
}

export function verifyActionCandidate(baseline, files) {
  const proposed = new Map(baseline);
  const updated = new Map();
  for (const [path, { before, after }] of files) {
    requireCondition(workflowPath.test(path) && baseline.get(path) === before, 'Only existing exact workflow files may change in an Actions update.');
    linesChanged(before, after, (oldLine, newLine) => {
      const previous = oldLine.match(actionPin);
      const next = newLine.match(actionPin);
      if (!previous || !next || previous[1] !== next[1] || previous[3] === next[3]) return false;
      updated.set(next[2], next[3]);
      return true;
    });
    proposed.set(path, after);
  }
  const previous = parseActionPins(baseline);
  const candidate = parseActionPins(proposed);
  requireCondition(updated.size > 0 && [...updated].every(([name, sha]) => candidate.get(name) === sha && previous.get(name) !== sha),
    'The candidate must consistently update the pinned action references.');
  return { pins: Object.fromEntries(candidate), updated: Object.fromEntries(updated) };
}

export async function verifyOfficialAction(api, name, candidateSha) {
  requireCondition(actionNames.includes(name) && shaPattern.test(candidateSha), 'Unsupported action or commit reference.');
  const path = `/repos/actions/${name}`;
  const release = await api.request(`${path}/releases/latest`);
  requireCondition(release?.draft === false && release.prerelease === false && typeof release.tag_name === 'string' &&
    release.tag_name.startsWith('v') && stable.test(release.tag_name.slice(1)), 'The official latest action release could not be verified.');
  const reference = await api.request(`${path}/git/ref/tags/${release.tag_name}`);
  requireCondition(reference?.ref === `refs/tags/${release.tag_name}`, 'The official action release tag was not found.');
  let object = reference.object;
  for (let count = 0; object?.type === 'tag' && count < 3; count++) {
    requireCondition(shaPattern.test(object.sha), 'Invalid official action tag reference.');
    const tag = await api.request(`${path}/git/tags/${object.sha}`);
    requireCondition(tag?.sha === object.sha, 'The annotated action release tag could not be verified.');
    object = tag.object;
  }
  requireCondition(object?.type === 'commit' && object.sha === candidateSha, 'The proposed action pin does not match the exact official latest stable release.');
  return release.tag_name;
}

async function readMain(api, mainSha) {
  const result = await api.request(`/repos/${repository}/git/ref/heads/main`);
  requireCondition(result?.ref === 'refs/heads/main' && result.object?.type === 'commit' && result.object.sha === mainSha,
    'Main advanced after the review began. Run the exact review again from current main.');
}

async function readTree(api, sha) {
  const commit = await api.request(`/repos/${repository}/git/commits/${sha}`);
  requireCondition(commit?.sha === sha && shaPattern.test(commit.tree?.sha), 'Could not verify the exact commit tree.');
  const tree = await api.request(`/repos/${repository}/git/trees/${commit.tree.sha}?recursive=1`);
  requireCondition(tree?.sha === commit.tree.sha && tree.truncated === false && Array.isArray(tree.tree) && tree.tree.length <= 10000,
    'Could not verify the complete file tree.');
  return new Map(tree.tree.map(entry => [entry.path, entry]));
}

function plainFile(tree, path) {
  const entry = tree.get(path);
  return entry?.type === 'blob' && entry.mode === '100644' && shaPattern.test(entry.sha);
}

async function readFileAt(api, tree, path, sha) {
  requireCondition(plainFile(tree, path), 'Only existing regular files may be used in a platform candidate.');
  const raw = await api.request(`/repos/${repository}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${sha}`, { raw: true });
  const limit = path === 'package-lock.json' ? 16 * 1024 * 1024 : 1024 * 1024;
  requireCondition(typeof raw === 'string' && Buffer.byteLength(raw, 'utf8') <= limit, 'Could not verify the complete bounded configuration file.');
  return raw;
}

async function readCandidate(api, input, mainTree) {
  const pr = await api.request(`/repos/${repository}/pulls/${input.number}`);
  const ref = pr?.head?.ref;
  const safeHuman = pr?.user?.type === 'User' && typeof ref === 'string' &&
    (input.kind === 'node' ? /^cms-migration\/runtime-[\w.-]+$/ : /^cms-migration\/actions-[\w.-]+$/).test(ref);
  const safeBot = input.kind === 'actions' && pr?.user?.login === 'dependabot[bot]' && pr.user.type === 'Bot' &&
    typeof ref === 'string' && ref.startsWith('dependabot/github_actions/');
  requireCondition(pr?.number === input.number && pr.state === 'open' && pr.merged === false && pr.draft === false && (safeHuman || safeBot) &&
    pr.base?.repo?.full_name === repository && pr.head?.repo?.full_name === repository &&
    pr.base.ref === 'main' && pr.base.sha === input.mainSha && pr.head.sha === input.headSha &&
    Number.isInteger(pr.changed_files) && pr.changed_files > 0 && pr.changed_files <= maxFiles,
    'Use an exact current-main, same-repository, ready-for-review platform candidate pull request.');
  const comparison = await api.request(`/repos/${repository}/compare/${input.mainSha}...${input.headSha}?per_page=100`);
  requireCondition(comparison?.base_commit?.sha === input.mainSha && comparison.merge_base_commit?.sha === input.mainSha &&
    comparison.status === 'ahead' && comparison.behind_by === 0 && comparison.ahead_by > 0 && Array.isArray(comparison.files) &&
    comparison.files.length === pr.changed_files && new Set(comparison.files.map(file => file.filename)).size === pr.changed_files &&
    comparison.files.every(file => file.status === 'modified' && !file.previous_filename),
    'The platform review needs a complete current-main diff containing only existing modified files.');
  const headTree = await readTree(api, input.headSha);
  const files = new Map();
  for (const { filename } of comparison.files) {
    const allowed = workflowPath.test(filename) || input.kind === 'node' &&
      ['netlify.toml', 'package.json', 'package-lock.json', 'infra/gmail-push/Dockerfile'].includes(filename);
    requireCondition(allowed, 'The platform candidate changes protected files.');
    const [before, after] = await Promise.all([readFileAt(api, mainTree, filename, input.mainSha), readFileAt(api, headTree, filename, input.headSha)]);
    files.set(filename, { before, after });
  }
  return files;
}

export async function reviewPlatform(api, input, readNodeEvidence) {
  if (input.automatic) {
    await verifyAutomaticSource(api, input);
  } else {
    for (const actor of input.actors) {
      const permission = await api.request(`/repos/${repository}/collaborators/${encodeURIComponent(actor)}/permission`);
      requireCondition(permission?.permission === 'admin', 'Only DALAYON repository administrators may dispatch a platform review.');
    }
  }
  await readMain(api, input.mainSha);
  const mainTree = await readTree(api, input.mainSha);
  const files = input.headSha ? await readCandidate(api, input, mainTree) : new Map();
  let result;
  if (input.kind === 'node') {
    const config = await readFileAt(api, mainTree, 'netlify.toml', input.mainSha);
    requireCondition(!mainTree.has('.nvmrc') && !mainTree.has('.node-version'), 'A higher-precedence Node runtime override needs coordinated review.');
    const evidence = await readNodeEvidence();
    verifyNodeRelease(input.version, evidence.releases, evidence.schedule, readNetlifyNodePin(config), evidence.now);
    const candidate = input.headSha ? verifyNodeCandidate(files, input.version) : { testDocker: false };
    result = { candidateSha: input.headSha || input.mainSha, version: input.version, testDocker: candidate.testDocker, candidate: Boolean(input.headSha) };
  } else {
    const baseline = new Map();
    const workflows = [...mainTree.keys()].filter(path => workflowPath.test(path));
    requireCondition(workflows.length <= maxFiles, 'Too many trusted CI workflow files to verify.');
    for (const path of workflows) baseline.set(path, await readFileAt(api, mainTree, path, input.mainSha));
    const candidate = input.headSha ? verifyActionCandidate(baseline, files) : { pins: Object.fromEntries(parseActionPins(baseline)), updated: {} };
    const releases = {};
    for (const [name, sha] of Object.entries(candidate.updated)) releases[name] = await verifyOfficialAction(api, name, sha);
    for (const [name, sha] of Object.entries(candidate.pins)) {
      const commit = await api.request(`/repos/actions/${name}/git/commits/${sha}`);
      requireCondition(commit?.sha === sha, 'Could not verify the exact official action commit.');
    }
    const config = await readFileAt(api, mainTree, 'netlify.toml', input.mainSha);
    result = { candidateSha: input.headSha || input.mainSha, version: readNetlifyNodePin(config), pins: candidate.pins, releases, candidate: Boolean(input.headSha) };
  }
  await readMain(api, input.mainSha);
  if (input.headSha) {
    const pr = await api.request(`/repos/${repository}/pulls/${input.number}`);
    requireCondition(pr?.state === 'open' && pr.draft === false && pr.head?.sha === input.headSha && pr.base?.sha === input.mainSha,
      'The platform candidate changed during verification.');
  }
  return result;
}

export async function verifyAutomaticSource(api, input) {
  requireCondition(input.actors.length === 1 && input.actors[0] === 'github-actions[bot]' &&
    Number.isSafeInteger(input.automatic?.run) && input.automatic.run > 0 && Number.isSafeInteger(input.automatic.attempt) && input.automatic.attempt > 0,
    'Only the exact trusted automatic review may dispatch automated platform tests.');
  const path = '.github/workflows/auto-review-technology.yml';
  const workflow = await api.request(`/repos/${repository}/actions/workflows/auto-review-technology.yml`);
  const run = await api.request(`/repos/${repository}/actions/runs/${input.automatic.run}/attempts/${input.automatic.attempt}`);
  requireCondition(Number.isSafeInteger(workflow?.id) && workflow.name === 'Technology stack automatic review' && workflow.path === path &&
    run?.id === input.automatic.run && run.run_attempt === input.automatic.attempt && run.workflow_id === workflow.id &&
    run.head_sha === input.mainSha && run.head_branch === 'main' && run.head_repository?.full_name === repository &&
    ['schedule', 'workflow_dispatch', 'push', 'workflow_run'].includes(run.event) && (run.status === 'in_progress' || run.status === 'completed' && run.conclusion === 'success'),
    'The automatic platform review source is not the exact trusted current-main scheduler attempt.');
}

async function readBoundedText(response, limit) {
  const length = Number(response.headers.get('content-length'));
  requireCondition(!Number.isFinite(length) || length <= limit, 'Official platform evidence exceeds the supported size.');
  requireCondition(response.body, 'Official platform evidence is missing.');
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      requireCondition(size <= limit, 'Official platform evidence exceeds the supported size.');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return Buffer.concat(chunks, size).toString('utf8');
}

async function boundedJson(url, fetcher = fetch, token) {
  const response = await fetcher(url, { headers: {
    Accept: 'application/json', 'User-Agent': 'DALAYON-System-Updates', ...(token ? { Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' } : {}),
  }, redirect: 'error', signal: AbortSignal.timeout(30000) });
  requireCondition(response.ok, 'Official release evidence could not be retrieved.');
  const raw = await readBoundedText(response, 8 * 1024 * 1024);
  return JSON.parse(raw);
}

export async function readOfficialNodeEvidence(fetcher = fetch) {
  const [releases, schedule] = await Promise.all([
    boundedJson('https://nodejs.org/dist/index.json', fetcher),
    boundedJson('https://raw.githubusercontent.com/nodejs/Release/main/schedule.json', fetcher),
  ]);
  return { releases, schedule, now: new Date() };
}

export function repositoryApi(token, fetcher = fetch) {
  requireCondition(typeof token === 'string' && token.length > 0, 'The trusted review needs a read-only GitHub token.');
  return { async request(path, { raw = false } = {}) {
    requireCondition(path.startsWith(`/repos/${repository}/`) || actionNames.some(name => path.startsWith(`/repos/actions/${name}/`)),
      'Unexpected repository evidence request.');
    const publicAction = actionNames.some(name => path.startsWith(`/repos/actions/${name}/`));
    const request = authenticated => fetcher(`https://api.github.com${path}`, { headers: {
      ...(authenticated ? { Authorization: `Bearer ${token}` } : {}), Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'DALAYON-System-Updates',
    }, redirect: 'error', signal: AbortSignal.timeout(30000) });
    let response = await request(true);
    // A repository-scoped GitHub token may not have access to unrelated public
    // action repositories. Only allow anonymous fallback for their release and
    // commit evidence, never for the trusted DALAYON main or PR checks.
    if (publicAction && [401, 403, 404].includes(response.status)) {
      await response.body?.cancel().catch(() => undefined);
      response = await request(false);
    }
    requireCondition(response.ok, 'Unable to verify trusted platform evidence: HTTP ' + response.status + '.');
    const contents = await readBoundedText(response, 16 * 1024 * 1024);
    return raw ? contents : JSON.parse(contents);
  } };
}

export async function runPlatformReview(env = process.env) {
  const input = readReviewInputs(env);
  const result = await reviewPlatform(repositoryApi(env.GH_TOKEN), input, readOfficialNodeEvidence);
  requireCondition(shaPattern.test(result.candidateSha), 'Missing exact platform candidate revision.');
  const output = [`candidate_sha=${result.candidateSha}`, `candidate=${result.candidate}`, `node_version=${result.version}`];
  if (input.kind === 'node') output.push(`test_docker=${result.testDocker}`);
  else for (const [name, sha] of Object.entries(result.pins)) output.push(`${name.replace(/-/g, '_')}_sha=${sha}`);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, output.join('\n') + '\n');
  const summary = [
    '## Verified platform review inputs',
    '',
    `- Exact main: ${input.mainSha}`,
    `- Exact test revision: ${result.candidateSha}`,
    ...(input.automatic ? [`- Automatic review source: ${input.automatic.run}, attempt ${input.automatic.attempt}`] : []),
    ...(input.kind === 'node' ? [`- Official LTS Node.js version: ${result.version}`] : Object.entries(result.releases).map(([name, version]) => `- actions/${name}: ${version} at ${result.pins[name]}`)),
    '- This establishes the scope and release evidence. The isolated compatibility job must pass before owner review.',
    '- No source branch, deployment, provider account, or published website was modified.',
  ];
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary.join('\n') + '\n');
  console.log(summary.join('\n'));
  return result;
}
