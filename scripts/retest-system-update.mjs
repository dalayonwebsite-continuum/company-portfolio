import { appendFileSync } from 'node:fs';
import { createRepositoryApi, verifyQaJobs } from './stage-system-update.mjs';
import { readBatchReport } from './update-all.mjs';

const repository = 'dalayonwebsite-continuum/company-portfolio';
const qaWorkflow = 'system-updates.yml';
const qaPath = '.github/workflows/' + qaWorkflow;
const branches = { main: 'main', stage: 'cms-updates', batch: 'cms-update-all' };
const isSha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const isId = value => Number.isSafeInteger(value) && value > 0;

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

export function readRetestInputs(env) {
  const target = env.RETEST_TARGET;
  const number = Number(env.RETEST_PR);
  requireCondition(Object.hasOwn(branches, target) || target === 'request', 'Choose an approved retest target.');
  requireCondition(env.GITHUB_REPOSITORY === repository && env.GITHUB_REF === 'refs/heads/main' && env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
    isSha(env.GITHUB_SHA) && env.EXPECTED_MAIN_SHA === env.GITHUB_SHA && isSha(env.EXPECTED_HEAD_SHA), 'Run retest from the exact current DALAYON main commit.');
  requireCondition(target === 'request' ? /^[1-9]\d*$/.test(env.RETEST_PR ?? '') && isId(number) : !env.RETEST_PR, 'Invalid pull request selection.');
  const actors = [...new Set([env.GITHUB_ACTOR, env.GITHUB_TRIGGERING_ACTOR])];
  requireCondition(actors.every(actor => typeof actor === 'string' && /^[\w.-]{1,100}$/.test(actor)), 'Only a repository administrator may request a retest.');
  return { target, headSha: env.EXPECTED_HEAD_SHA, mainSha: env.GITHUB_SHA, actors, ...(target === 'request' ? { number } : {}) };
}

async function exactRef(api, branch) {
  const result = await api.request('/git/ref/heads/' + branch);
  requireCondition(result?.ref === 'refs/heads/' + branch && result.object?.type === 'commit' && isSha(result.object.sha), 'The exact branch head could not be verified.');
  return result.object.sha;
}

async function currentMain(api, inputs) {
  requireCondition(await exactRef(api, 'main') === inputs.mainSha, 'Main changed after the retest was requested. Refresh the dashboard.');
}

async function trustedQaFile(api, candidate, mainSha) {
  const [main, proposed] = await Promise.all([mainSha, candidate].map(sha => api.request('/contents/' + qaPath + '?ref=' + sha)));
  requireCondition(main?.type === 'file' && proposed?.type === 'file' && main.path === qaPath && proposed.path === qaPath && isSha(main.sha) && main.sha === proposed.sha,
    'The candidate changes the QA workflow. Use the separately trusted infrastructure review.');
}

async function currentCandidate(api, inputs) {
  await currentMain(api, inputs);
  let branch = branches[inputs.target];
  let pull;
  if (inputs.target === 'request') {
    pull = await api.request('/pulls/' + inputs.number);
    branch = pull?.head?.ref;
    const dependabot = pull?.user?.login === 'dependabot[bot]' && pull.user.type === 'Bot' && /^dependabot\/npm_and_yarn\//.test(branch ?? '');
    const reviewed = pull?.user?.type === 'User' && /^(?:cms-migration\/(?:technology-|typescript-7-|v4[-/])|cms-release\/|cms-recovery\/)/.test(branch ?? '');
    requireCondition(pull?.number === inputs.number && pull.state === 'open' && !pull.merged && pull.draft === false && (dependabot || reviewed) &&
      typeof branch === 'string' && /^[\w./-]{1,150}$/.test(branch) && pull.head.sha === inputs.headSha && pull.head.repo?.full_name === repository &&
      pull.base?.repo?.full_name === repository && pull.base.ref === 'main' && pull.base.sha === inputs.mainSha,
      'Retest requires a recognized, current-base, exact same-repository update request.');
  }
  requireCondition(await exactRef(api, branch) === inputs.headSha, 'The exact retest target changed.');
  if (inputs.headSha !== inputs.mainSha) {
    const compare = await api.request('/compare/' + inputs.mainSha + '...' + inputs.headSha);
    requireCondition(compare?.status === 'ahead' && compare.behind_by === 0 && compare.base_commit?.sha === inputs.mainSha && compare.merge_base_commit?.sha === inputs.mainSha,
      'The retest target must include current main. Refresh or rebase the candidate first.');
  }
  await trustedQaFile(api, inputs.headSha, inputs.mainSha);
  if (inputs.target === 'batch') {
    const commit = await api.request('/git/commits/' + inputs.headSha);
    requireCondition(commit?.sha === inputs.headSha, 'Could not verify the combined dependency candidate.');
    const report = readBatchReport(commit);
    requireCondition(report.mainSha === inputs.mainSha && (report.included.length || report.prepared?.length) && !report.blocked.length,
      'Reprepare the combined candidate from current main before retesting.');
    const workflow = await api.request('/actions/workflows/update-all.yml');
    const run = await api.request('/actions/runs/' + report.runId + '/attempts/' + report.runAttempt);
    requireCondition(isId(workflow?.id) && run?.workflow_id === workflow.id && run.id === report.runId && run.run_attempt === report.runAttempt &&
      run.head_sha === inputs.mainSha && run.head_branch === 'main' && run.head_repository?.full_name === repository && run.event === 'workflow_dispatch' &&
      run.status === 'completed' && run.conclusion === 'success', 'The combined preparation run could not be verified.');
  }
  return { branch, pull };
}

function exactRun(run, inputs, target, workflowId, allowExistingBranchEvents = false) {
  return isId(run?.id) && run.workflow_id === workflowId && run.name === 'System Updates QA' &&
    run.head_sha === inputs.headSha && run.head_branch === target.branch && run.head_repository?.full_name === repository &&
    (target.pull ? run.event === 'pull_request' && run.pull_requests?.some(pr => pr.number === inputs.number && pr.head?.sha === inputs.headSha && pr.base?.ref === 'main' && pr.base.sha === inputs.mainSha) :
      allowExistingBranchEvents ? ['workflow_dispatch', 'push', 'schedule'].includes(run.event) : run.event === 'workflow_dispatch');
}

async function exactRuns(api, inputs, target, workflowId, allowExistingBranchEvents = false) {
  const result = await api.request('/actions/workflows/' + qaWorkflow + '/runs?head_sha=' + inputs.headSha + '&per_page=100');
  requireCondition(Array.isArray(result?.workflow_runs) && Number.isSafeInteger(result.total_count) && result.total_count <= 100,
    'Could not verify the complete exact QA history.');
  return result.workflow_runs.filter(run => exactRun(run, inputs, target, workflowId, allowExistingBranchEvents)).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id);
}

export async function retestSystemUpdate(api, inputs, wait = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  for (const actor of inputs.actors) {
    const access = await api.request('/collaborators/' + encodeURIComponent(actor) + '/permission');
    requireCondition(access?.permission === 'admin', 'Only a repository administrator may request a retest.');
  }
  const target = await currentCandidate(api, inputs);
  const workflow = await api.request('/actions/workflows/' + qaWorkflow);
  requireCondition(isId(workflow?.id) && workflow.path === qaPath && workflow.state === 'active', 'The trusted compatibility workflow is unavailable.');
  const runs = await exactRuns(api, inputs, target, workflow.id, true);
  requireCondition(runs.every(run => run.status === 'completed'), 'An exact compatibility check is already running.');
  await currentMain(api, inputs);
  requireCondition(await exactRef(api, target.branch) === inputs.headSha, 'The retest target changed before dispatch.');
  let runId;
  let attempt = 1;
  if (target.pull) {
    const latest = runs[0];
    requireCondition(latest && isId(latest.run_attempt), 'No exact current-base pull request QA run is available to retest.');
    runId = latest.id;
    attempt = latest.run_attempt + 1;
    await api.request('/actions/runs/' + runId + '/rerun', { method: 'POST' });
  } else {
    const dispatched = await api.request('/actions/workflows/' + qaWorkflow + '/dispatches', { method: 'POST', body: {
      ref: target.branch, return_run_details: true, inputs: { expected_head_sha: inputs.headSha },
    } });
    runId = dispatched?.workflow_run_id;
    // Some GitHub API versions return 204 after accepting the dispatch. Only
    // a uniquely new exact run can supply its missing tracking identity.
    if (!isId(runId)) {
      const preceding = new Set(runs.map(run => run.id));
      for (let check = 0; check < 6 && !isId(runId); check++) {
        await wait(10_000);
        const fresh = (await exactRuns(api, inputs, target, workflow.id)).filter(run => !preceding.has(run.id));
        requireCondition(fresh.length < 2, 'More than one new exact QA run appeared. Inspect the workflow history.');
        runId = fresh[0]?.id;
      }
    }
  }
  requireCondition(isId(runId) && isId(attempt), 'QA was requested, but its exact new run could not be identified. Inspect the compatibility workflow before retrying.');
  console.log(`Retesting ${inputs.headSha}: https://github.com/${repository}/actions/runs/${runId}/attempts/${attempt}`);
  for (let check = 0; check < 150; check++) {
    const run = await api.request('/actions/runs/' + runId + '/attempts/' + attempt, { allowMissing: true });
    if (run) {
      requireCondition(run.id === runId && run.run_attempt === attempt && exactRun(run, inputs, target, workflow.id), 'The new QA run no longer matches the requested target.');
      if (run.status === 'completed') {
        requireCondition(run.conclusion === 'success', 'The new exact compatibility test failed or was cancelled. Review its result.');
        const result = await api.request('/actions/runs/' + runId + '/attempts/' + attempt + '/jobs?per_page=100');
        requireCondition(Number.isSafeInteger(result?.total_count) && result.total_count <= 100, 'The exact QA jobs could not be verified.');
        verifyQaJobs(result.jobs);
        await currentCandidate(api, inputs);
        return { runId, attempt };
      }
    }
    await wait(20_000);
  }
  throw new Error('The exact compatibility run did not complete within the retest window. Review its current status.');
}

export async function runRetest(env = process.env) {
  const inputs = readRetestInputs(env);
  const result = await retestSystemUpdate(createRepositoryApi(env.GH_TOKEN), inputs);
  const summary = `## Exact system update retest passed\n\n- Main: ${inputs.mainSha}\n- Target: ${inputs.headSha}\n- Verified compatibility run: https://github.com/${repository}/actions/runs/${result.runId}/attempts/${result.attempt}\n\nApproval and release remain separate.\n`;
  console.log(summary);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
  return result;
}
