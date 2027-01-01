import { appendFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { latestScheduledOccurrence, parseAutomationSchedule, sameSchedule } from './automation-schedule.mjs';

export const repository = 'dalayonwebsite-continuum/company-portfolio';
export const settingsBranch = 'cms-migration/automation-config';
export const settingsFile = 'automation-settings.json';
export const automationWorkflows = Object.freeze({
  'typescript-monitor': 'monitor-typescript-7.yml',
  'technology-review': 'auto-review-technology.yml',
  'tina-release-monitor': 'monitor-tinacms-v4.yml',
  'cloud-updates': 'owner-cloud-updates.yml',
});
const cloudCompletionEmail = 'cloud-completion-email';
const statuses = ['saved', 'dispatching', 'dispatched', 'rejected', 'unknown'];
const emptyState = () => ({ version: 1, settings: {}, requests: [] });
const validSha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const validId = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const validDate = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const scheduledAutomation = id => typeof id === 'string' && Object.hasOwn(automationWorkflows, id);
const validAutomation = id => scheduledAutomation(id) || id === cloudCompletionEmail;
const validToggle = setting => setting.startAt === null && setting.frequency === 'once' && setting.intervalMinutes === undefined;
const iso = now => new Date(now).toISOString();

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

export function managedAutomationRunTitle(run) {
  if (run?.event !== 'workflow_dispatch') return false;
  const title = run.display_title ?? run.name;
  return typeof title === 'string' && title.startsWith('Automation run ') && validId(title.slice('Automation run '.length)) && run.name === title;
}

export function parseStoredAutomationState(value) {
  if (value?.version !== 1 || !value.settings || typeof value.settings !== 'object' || Array.isArray(value.settings) ||
      !Array.isArray(value.requests) || value.requests.length > 100 || Object.keys(value.settings).length > Object.keys(automationWorkflows).length + 1) return null;
  for (const [id, record] of Object.entries(value.settings)) {
    if (!validAutomation(id) || !record || typeof record !== 'object' || !validDate(record.updatedAt) || !validId(record.revision)) return null;
    const { enabled, startAt, frequency, intervalMinutes, lastScheduledAt, lastDispatchId, lastDispatchStatus } = record;
    if (!parseAutomationSchedule({ enabled, startAt, frequency, ...(intervalMinutes !== undefined ? { intervalMinutes } : {}) }, 5)) return null;
    if (id === cloudCompletionEmail && (!validToggle(record) || lastScheduledAt !== undefined || lastDispatchId !== undefined || lastDispatchStatus !== undefined)) return null;
    if (lastScheduledAt !== undefined && (!validDate(lastScheduledAt) || !validId(lastDispatchId) || !statuses.includes(lastDispatchStatus))) return null;
    if (Object.keys(record).some(key => !['enabled', 'startAt', 'frequency', 'intervalMinutes', 'updatedAt', 'revision', 'lastScheduledAt', 'lastDispatchId', 'lastDispatchStatus'].includes(key))) return null;
  }
  if (!value.requests.every(request => request && validId(request.id) && validAutomation(request.automation) &&
      ['save', 'run-now'].includes(request.operation) && (request.operation !== 'run-now' || scheduledAutomation(request.automation)) &&
      validDate(request.at) && statuses.includes(request.status))) return null;
  return value;
}

export function repositoryApi(token, fetcher = fetch) {
  assert(typeof token === 'string' && token.length, 'Missing scoped automation workflow credential.');
  return { async request(path, { method = 'GET', body, allowMissing = false } = {}) {
    assert(typeof path === 'string' && path.startsWith('/') && !path.startsWith('//'), 'Invalid automation API path.');
    const response = await fetcher('https://api.github.com/repos/' + repository + path, {
      method, headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
      redirect: 'error', signal: AbortSignal.timeout(20_000),
    });
    if (allowMissing && response.status === 404) return null;
    if (!response.ok) {
      const error = new Error(`Automation repository request failed (HTTP ${response.status}).`);
      error.status = response.status;
      throw error;
    }
    return response.status === 204 ? null : response.json();
  } };
}

async function readHead(api, branch, allowMissing = false) {
  const result = await api.request('/git/ref/heads/' + branch, { allowMissing });
  if (!result && allowMissing) return null;
  assert(result?.ref === 'refs/heads/' + branch && result.object?.type === 'commit' && validSha(result.object.sha), 'Automation settings branch could not be verified.');
  return result.object.sha;
}

export async function loadAutomationState(api) {
  const head = await readHead(api, settingsBranch, true);
  if (!head) return { head: null, blob: null, data: emptyState() };
  const item = await api.request('/contents/' + settingsFile + '?ref=' + head);
  assert(item?.type === 'file' && validSha(item.sha) && item.encoding === 'base64' && typeof item.content === 'string' && item.content.length <= 120_000,
    'Automation settings record could not be read.');
  const data = parseStoredAutomationState(JSON.parse(Buffer.from(item.content, 'base64').toString('utf8')));
  assert(data, 'Automation settings record is invalid.');
  return { head, blob: item.sha, data };
}

async function persistState(api, state, mainSha) {
  assert(await readHead(api, settingsBranch, true) === state.head, 'Automation settings changed. Refresh and try again.');
  const serialized = JSON.stringify(state.data, null, 2) + '\n';
  assert(Buffer.byteLength(serialized) < 85_000, 'Automation settings record exceeded its size limit.');
  if (!state.head) {
    // Create the state file and commit before creating the branch, avoiding a
    // partially initialized branch if the first request is interrupted.
    const parent = await api.request('/git/commits/' + mainSha);
    assert(parent?.sha === mainSha && validSha(parent.tree?.sha), 'Trusted main tree could not be verified.');
    const tree = await api.request('/git/trees', { method: 'POST', body: { base_tree: parent.tree.sha,
      tree: [{ path: settingsFile, mode: '100644', type: 'blob', content: serialized }] } });
    assert(validSha(tree?.sha), 'Automation settings tree could not be created.');
    const commit = await api.request('/git/commits', { method: 'POST', body: {
      message: 'Record automation settings', tree: tree.sha, parents: [mainSha] } });
    assert(validSha(commit?.sha), 'Automation settings commit could not be created.');
    await api.request('/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + settingsBranch, sha: commit.sha } });
  } else {
    const result = await api.request('/contents/' + settingsFile, { method: 'PUT', body: {
      branch: settingsBranch, message: 'Record automation settings', content: Buffer.from(serialized).toString('base64'), sha: state.blob,
    } });
    assert(validSha(result?.commit?.sha) && validSha(result?.content?.sha), 'Automation settings write could not be confirmed.');
  }
  const latest = await loadAutomationState(api);
  assert(JSON.stringify(latest.data) === JSON.stringify(state.data), 'Automation settings write could not be verified.');
  state.head = latest.head;
  state.blob = latest.blob;
}

function requestReceipt(state, id, automation, operation, status, at) {
  const existing = state.data.requests.find(request => request.id === id);
  if (existing) existing.status = status;
  else {
    state.data.requests = [...state.data.requests, { id, automation, operation, at, status }].slice(-100);
  }
}

async function dispatch(api, automation, scheduledId) {
  assert(scheduledAutomation(automation), 'This automation has no independently executable workflow.');
  try {
    await api.request(`/actions/workflows/${automationWorkflows[automation]}/dispatches`, {
      method: 'POST', body: { ref: 'main', inputs: scheduledId ? { automation_run: scheduledId } : {} },
    });
    return 'dispatched';
  } catch (error) {
    // A known rejection is different from a request for which GitHub may have
    // accepted the work. Do not automatically retry uncertain dispatches.
    return [400, 401, 403, 404, 422].includes(error?.status) ? 'rejected' : 'unknown';
  }
}

export function automationGate(record, event, scheduledId, now = Date.now()) {
  if (event === 'workflow_dispatch' && !scheduledId) return true;
  if (scheduledId) return event === 'workflow_dispatch' && validId(scheduledId) && !!record?.enabled &&
    record.lastDispatchId === scheduledId && !!record.startAt && Date.parse(record.startAt) <= now &&
    ['dispatching', 'dispatched', 'unknown'].includes(record.lastDispatchStatus);
  if (!record) return true;
  if (!record.enabled || record.startAt && Date.parse(record.startAt) > now) return false;
  // A configured date transfers only timed executions to the custom scheduler.
  // The technology review's event-triggered checks continue when enabled.
  return event !== 'schedule' || !record.startAt;
}

export function authorizedManagedDispatch(state, automation, requestId, env, now = Date.now()) {
  if (!scheduledAutomation(automation) || !validId(requestId) || env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
      env.GITHUB_ACTOR !== 'github-actions[bot]' || env.GITHUB_TRIGGERING_ACTOR !== 'github-actions[bot]') return false;
  // An explicitly requested manual run remains possible when the owner pauses
  // the scheduler. The control workflow has already verified the administrator.
  if (state.requests.some(request => request.id === requestId && request.automation === automation && request.operation === 'run-now' &&
      ['dispatching', 'dispatched', 'unknown'].includes(request.status))) return true;
  return automationGate(state.settings[automation], env.GITHUB_EVENT_NAME, requestId, now);
}

function explicitCloudCheck(env) {
  return env.GITHUB_EVENT_NAME === 'workflow_dispatch' && !env.AUTOMATION_RUN &&
    (env.AUTOMATION_VERIFY_SETUP === 'true' || env.AUTOMATION_SEND_SAMPLE === 'true');
}

export function cloudCompletionEmailEnabled(state, env) {
  // Existing explicit setup and fictional sample requests continue to exercise
  // the independently configured sender. Normal completion mail follows the
  // saved optional setting, and unavailable configuration fails closed for mail.
  return explicitCloudCheck(env) || Boolean(state && state.settings[cloudCompletionEmail]?.enabled !== false);
}

export function pendingOccurrence(record, now) {
  const due = latestScheduledOccurrence(record, now);
  const configuredMinute = Math.floor(Date.parse(record.updatedAt) / 60_000) * 60_000;
  return due && Date.parse(due) >= configuredMinute && (!record.lastScheduledAt || Date.parse(due) > Date.parse(record.lastScheduledAt)) ? due : null;
}

export async function applyAutomationRequest(api, state, input, mainSha, now = Date.now(), persist = persistState) {
  const { operation, automation, expectedRevision, requestId } = input;
  assert(validAutomation(automation) && ['save', 'run-now'].includes(operation) && validId(requestId), 'Invalid automation request.');
  assert(operation !== 'run-now' || scheduledAutomation(automation), 'This event-driven automation can only be enabled or paused.');
  const previousRequest = state.data.requests.find(request => request.id === requestId);
  if (previousRequest) {
    assert(previousRequest.automation === automation && previousRequest.operation === operation, 'Conflicting automation request ID.');
    return previousRequest.status;
  }
  const previous = state.data.settings[automation];
  assert((previous?.revision ?? 'default') === expectedRevision, 'Automation settings changed. Refresh before continuing.');
  const at = iso(now);
  if (operation === 'save') {
    let settings = parseAutomationSchedule(input.settings, 5);
    assert(settings, 'Invalid automation schedule.');
    if (automation === cloudCompletionEmail) {
      assert(validToggle(settings), 'Completion mail is event-driven and accepts only an On/Off setting.');
    } else if (settings.startAt === null) {
      settings = automation === 'cloud-updates' ? { enabled: settings.enabled, startAt: null, frequency: 'custom', intervalMinutes: 30 } :
        { enabled: settings.enabled, startAt: null, frequency: 'daily' };
    }
    const retainOccurrence = sameSchedule(previous, settings) && previous.lastScheduledAt;
    assert(!settings.enabled || settings.frequency !== 'once' || !settings.startAt || Date.parse(settings.startAt) > now || retainOccurrence,
      'Choose a future date for a one-time automation.');
    state.data.settings[automation] = { ...settings, updatedAt: at, revision: requestId, ...(retainOccurrence ? {
      lastScheduledAt: previous.lastScheduledAt, lastDispatchId: previous.lastDispatchId, lastDispatchStatus: previous.lastDispatchStatus,
    } : {}) };
    requestReceipt(state, requestId, automation, operation, 'saved', at);
    await persist(api, state, mainSha);
    return 'saved';
  }
  requestReceipt(state, requestId, automation, operation, 'dispatching', at);
  await persist(api, state, mainSha);
  const status = await dispatch(api, automation, requestId);
  requestReceipt(state, requestId, automation, operation, status, at);
  await persist(api, state, mainSha);
  return status;
}

export async function runDueAutomations(api, state, mainSha, now = Date.now(), persist = persistState, id = randomUUID) {
  const results = [];
  for (const [automation, record] of Object.entries(state.data.settings)) {
    if (!scheduledAutomation(automation)) continue;
    const due = pendingOccurrence(record, now);
    if (!due) continue;
    const dispatchId = id();
    record.lastScheduledAt = due;
    record.lastDispatchId = dispatchId;
    record.lastDispatchStatus = 'dispatching';
    await persist(api, state, mainSha);
    record.lastDispatchStatus = await dispatch(api, automation, dispatchId);
    await persist(api, state, mainSha);
    results.push({ automation, due, status: record.lastDispatchStatus });
  }
  return results;
}

function trustedMain(env) {
  assert(env.GITHUB_REPOSITORY === repository && env.GITHUB_REF === 'refs/heads/main' && validSha(env.GITHUB_SHA), 'Only trusted DALAYON main can manage automation settings.');
}

async function verifyAdministrator(api, env) {
  for (const actor of new Set([env.GITHUB_ACTOR, env.GITHUB_TRIGGERING_ACTOR])) {
    assert(typeof actor === 'string' && /^[A-Za-z0-9_-]{1,39}$/.test(actor) &&
      (await api.request('/collaborators/' + actor + '/permission'))?.permission === 'admin', 'Automation settings require a repository administrator.');
  }
}

async function main(env) {
  trustedMain(env);
  const api = repositoryApi(env.GH_TOKEN);
  if (env.AUTOMATION_MODE === 'gate') {
    assert(scheduledAutomation(env.AUTOMATION_ID), 'Invalid automation gate.');
    let run = true;
    let data;
    // Existing explicit workflow dispatches (including read-only verification
    // and owner notification samples) are independent of optional schedules.
    if (env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || env.AUTOMATION_RUN) {
      ({ data } = await loadAutomationState(api));
      run = env.AUTOMATION_RUN ? authorizedManagedDispatch(data, env.AUTOMATION_ID, env.AUTOMATION_RUN, env) :
        automationGate(data.settings[env.AUTOMATION_ID], env.GITHUB_EVENT_NAME, null);
    }
    if (env.AUTOMATION_ID === 'cloud-updates') {
      if (!data && !explicitCloudCheck(env)) {
        // An explicit real manual cloud reconciliation remains permitted. Only
        // its optional mail is suppressed if the toggle cannot be verified.
        try { ({ data } = await loadAutomationState(api)); }
        catch { console.warn('Completion email suppressed because automation settings could not be verified.'); }
      }
      appendFileSync(env.GITHUB_OUTPUT, 'completion_email=' + cloudCompletionEmailEnabled(data, env) + '\n');
    }
    // The TypeScript candidate workflow's event must represent a monitor
    // execution, not a successful scheduler wake-up whose monitor was skipped.
    if (run && env.AUTOMATION_SOURCE_RUN) {
      assert(/^\d+$/.test(env.AUTOMATION_SOURCE_RUN) && /^\d+$/.test(env.AUTOMATION_SOURCE_ATTEMPT), 'Invalid source monitor attempt.');
      const jobs = await api.request(`/actions/runs/${env.AUTOMATION_SOURCE_RUN}/attempts/${env.AUTOMATION_SOURCE_ATTEMPT}/jobs?per_page=100`);
      run = !!jobs?.jobs?.some(job => job.steps?.some(step => step.name === 'Inspect official toolchain releases and tracked issues' && step.conclusion === 'success'));
    }
    appendFileSync(env.GITHUB_OUTPUT, 'run=' + run + '\n');
    if (!run) {
      console.log('Automation skipped by its saved schedule or completed source check.');
      appendFileSync(env.GITHUB_STEP_SUMMARY, '### Automation intentionally skipped\nThe saved schedule or completed source check did not request work.\n');
    }
    return;
  }
  const state = await loadAutomationState(api);
  assert(await readHead(api, 'main') === env.GITHUB_SHA, 'Main changed. Wait for trusted current-main automation processing.');
  if (env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
    await verifyAdministrator(api, env);
    assert(typeof env.AUTOMATION_SETTINGS === 'string' && env.AUTOMATION_SETTINGS.length <= 512, 'Invalid automation settings input.');
    const status = await applyAutomationRequest(api, state, {
      operation: env.AUTOMATION_OPERATION, automation: env.AUTOMATION_ID, expectedRevision: env.AUTOMATION_EXPECTED_REVISION,
      requestId: env.AUTOMATION_REQUEST_ID, settings: env.AUTOMATION_OPERATION === 'save' ? JSON.parse(env.AUTOMATION_SETTINGS) : null,
    }, env.GITHUB_SHA);
    console.log('Automation request: ' + status);
    assert(['saved', 'dispatched'].includes(status), 'Automation request could not be confirmed; review its receipt before trying again.');
  } else {
    assert(env.GITHUB_EVENT_NAME === 'schedule', 'Unexpected automation control trigger.');
    const results = await runDueAutomations(api, state, env.GITHUB_SHA);
    console.log(results.length ? JSON.stringify(results) : 'No configured automation is due.');
    assert(results.every(result => result.status === 'dispatched'), 'A scheduled dispatch could not be confirmed; review its receipt.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.env).catch(error => { console.error(error.message); process.exitCode = 1; });
}
