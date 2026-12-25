import { isDeepStrictEqual } from 'node:util';
import { appendFileSync } from 'node:fs';

const repositoryName = 'dalayonwebsite-continuum/company-portfolio';
const mainBranch = 'main';
const stagingBranch = 'cms-updates';
const qaWorkflow = 'system-updates.yml';
const allowedPaths = new Set(['package.json', 'package-lock.json', 'tina/tina-lock.json']);
const dependencyFields = new Set(['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'overrides']);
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

export function readStageInputs(env) {
  const number = Number(env.UPDATE_PR);
  requireCondition(/^[1-9]\d*$/.test(env.UPDATE_PR ?? '') && Number.isSafeInteger(number),
    'Enter a valid positive Dependabot pull request number.');
  requireCondition(isSha(env.EXPECTED_HEAD_SHA), 'Enter the full, lowercase 40-character tested PR head SHA.');
  requireCondition(env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REF === 'refs/heads/main' &&
    env.GITHUB_REPOSITORY === repositoryName && isSha(env.GITHUB_SHA), 'Dispatch the workflow from DALAYON main only.');
  const actors = [...new Set([env.GITHUB_ACTOR, env.GITHUB_TRIGGERING_ACTOR])];
  requireCondition(actors.every(actor => typeof actor === 'string' && /^[\w.-]+$/.test(actor)),
    'An authenticated repository administrator must dispatch this workflow.');
  return {
    number,
    headSha: env.EXPECTED_HEAD_SHA,
    workflowSha: env.GITHUB_SHA,
    reviewedTinaLock: env.REVIEWED_TINA_LOCK === 'true',
    actors,
  };
}

export function verifyPullRequest(pr, inputs, mainSha) {
  requireCondition(pr?.number === inputs.number && pr.state === 'open' && !pr.merged && pr.draft === false,
    'The candidate PR must be open and ready for review.');
  requireCondition(pr.user?.login === 'dependabot[bot]' && pr.user?.type === 'Bot' &&
    pr.head?.ref?.startsWith('dependabot/') &&
    pr.head.repo?.full_name === repositoryName && pr.base?.repo?.full_name === repositoryName,
    'Only same-repository Dependabot update PRs can use this staging workflow.');
  requireCondition(pr.base.ref === mainBranch && pr.base.sha === mainSha,
    'The candidate must target the current main commit.');
  requireCondition(pr.head.sha === inputs.headSha, 'The PR head changed after review. Verify the new SHA and run QA again.');
  requireCondition(Number.isInteger(pr.changed_files) && pr.changed_files >= 1 && pr.changed_files <= allowedPaths.size,
    'The update must contain dependency manifest or lockfile changes only.');
}

export function verifyComparison(compare, pr, mainSha, reviewedTinaLock) {
  requireCondition(compare?.status === 'ahead' && compare.behind_by === 0 && compare.ahead_by > 0 &&
    compare.base_commit?.sha === mainSha && compare.merge_base_commit?.sha === mainSha,
    'Main must be an ancestor of the tested candidate. Update the PR from main and rerun QA.');
  const files = compare.files;
  requireCondition(Array.isArray(files) && files.length === pr.changed_files,
    'Could not confirm the complete candidate file change list.');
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
  return typeof previous === 'string' && typeof proposed === 'string' &&
    /^(?=[0-9~^*<>=xX|\s.]*\d)[0-9~^*<>=xX|\s.]+$/.test(proposed);
}

export function verifyManifest(previous, proposed) {
  requireCondition(isObject(previous) && isObject(proposed), 'Invalid dependency manifest.');
  for (const key of new Set([...Object.keys(previous), ...Object.keys(proposed)])) {
    if (isDeepStrictEqual(previous[key], proposed[key])) continue;
    requireCondition(dependencyFields.has(key) && safeVersionChanges(previous[key], proposed[key]),
      'The manifest contains changes beyond existing registry dependency versions. Use normal developer review.');
  }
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
  return latest;
}

export function verifyQaJobs(jobs) {
  const job = Array.isArray(jobs) && jobs.find(item => item.name === 'Compatibility and security');
  requireCondition(job && job.conclusion === 'success' && Array.isArray(job.steps) &&
    requiredQaSteps.every(name => job.steps.some(step => step.name === name && step.conclusion === 'success')),
    'The latest candidate QA did not pass every required compatibility and security check.');
}

function createRepositoryApi(token) {
  requireCondition(typeof token === 'string' && token.length > 0, 'The staging workflow is missing its GitHub token.');
  const baseUrl = 'https://api.github.com/repos/' + repositoryName;
  async function request(path, options = {}) {
    const { method = 'GET', body, raw = false, allowMissing = false } = options;
    const response = await fetch(baseUrl + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
    });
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

async function readManifest(api, sha) {
  const text = await api.request('/contents/package.json?ref=' + sha, { raw: true });
  requireCondition(typeof text === 'string' && text.length <= 1024 * 1024, 'Could not read the dependency manifest.');
  return JSON.parse(text);
}

async function readLatestQa(api, pr, mainSha) {
  const workflow = await api.request('/actions/workflows/' + qaWorkflow);
  requireCondition(workflow?.name === 'System Updates QA' && workflow.path === '.github/workflows/' + qaWorkflow &&
    Number.isSafeInteger(workflow.id), 'The expected System Updates QA workflow is missing.');
  const results = await api.request('/actions/workflows/' + qaWorkflow + '/runs?event=pull_request&head_sha=' + pr.head.sha + '&per_page=100');
  requireCondition(results?.total_count <= 100, 'Too many candidate QA runs to verify safely.');
  const latest = selectLatestQaRun(results?.workflow_runs, pr, workflow.id, mainSha);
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

async function verifyCurrentCandidate(api, inputs, mainSha, originalQa) {
  requireCondition(await readRef(api, mainBranch) === mainSha, 'Main advanced during staging. Update the PR and rerun QA.');
  const pr = await api.request('/pulls/' + inputs.number);
  verifyPullRequest(pr, inputs, mainSha);
  const latest = await readLatestQa(api, pr, mainSha);
  requireCondition(latest.id === originalQa.id && latest.run_attempt === originalQa.run_attempt,
    'A newer candidate QA run appeared during staging. Review it before trying again.');
}

export async function stageUpdate(api, inputs) {
  await verifyAdministrators(api, inputs.actors);
  const mainSha = await readRef(api, mainBranch);
  requireCondition(mainSha === inputs.workflowSha, 'Main advanced after dispatch. Run staging from the latest main branch.');
  const pr = await api.request('/pulls/' + inputs.number);
  verifyPullRequest(pr, inputs, mainSha);
  const comparison = await api.request('/compare/' + mainSha + '...' + inputs.headSha + '?per_page=100');
  const files = verifyComparison(comparison, pr, mainSha, inputs.reviewedTinaLock);
  const candidateCommit = await readCommit(api, inputs.headSha);
  await verifyManifestFiles(api, candidateCommit, files);
  verifyManifest(await readManifest(api, mainSha), await readManifest(api, inputs.headSha));
  const qa = await readLatestQa(api, pr, mainSha);

  const previousStaging = await readRef(api, stagingBranch, true);
  let stagedSha = inputs.headSha;
  let alreadyStaged = previousStaging === inputs.headSha;
  if (previousStaging && !alreadyStaged) {
    const previousCommit = await readCommit(api, previousStaging);
    if (previousCommit.tree.sha === candidateCommit.tree.sha &&
      previousCommit.parents?.some(parent => parent.sha === inputs.headSha)) {
      // An earlier staging run may have written the branch successfully even
      // if dispatching QA failed. Reuse that exact commit on retry.
      stagedSha = previousStaging;
      alreadyStaged = true;
    }
  }
  if (previousStaging && !alreadyStaged) {
    // Preserve the staging history while building the exact tested candidate
    // tree. A force update, reset or main merge is never required.
    const commit = await api.request('/git/commits', {
      method: 'POST',
      body: {
        message: 'Stage System Update PR #' + inputs.number + '\n\nCandidate: ' + inputs.headSha +
          '\nVerified QA run: ' + qa.id + ' (attempt ' + qa.run_attempt + ')',
        tree: candidateCommit.tree.sha,
        parents: [previousStaging, inputs.headSha],
      },
    });
    requireCondition(isSha(commit?.sha) && commit.tree?.sha === candidateCommit.tree.sha &&
      isDeepStrictEqual(commit.parents?.map(parent => parent.sha), [previousStaging, inputs.headSha]),
      'The staging commit does not match the tested candidate tree and expected history.');
    stagedSha = commit.sha;
  }

  // Recheck mutable state immediately before the only branch write. A
  // non-forced ref update also rejects a concurrent non-ancestor change.
  await verifyCurrentCandidate(api, inputs, mainSha, qa);
  requireCondition(await readRef(api, stagingBranch, true) === previousStaging,
    'Another staging update advanced the branch. Review the current stage and try again.');

  if (!previousStaging) {
    await api.request('/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + stagingBranch, sha: stagedSha } });
  } else if (stagedSha !== previousStaging) {
    await api.request('/git/refs/heads/' + stagingBranch, { method: 'PATCH', body: { sha: stagedSha, force: false } });
  }
  requireCondition(await readRef(api, stagingBranch) === stagedSha,
    'The staging branch changed during the ref update. Verify its current state before retrying.');
  console.log('Staged candidate PR #' + inputs.number + ' at ' + stagedSha + '.');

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
  const result = await stageUpdate(createRepositoryApi(env.GH_TOKEN), inputs);
  const summary = [
    '## System update staged',
    '',
    '- Dependabot PR: #' + inputs.number,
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
