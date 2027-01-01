import { beginEditorAction, showEditorFeedback } from './action-feedback.client';
import { systemUpdateRepository } from '../lib/system-updates';
import type {
  AutomationFrequency as Frequency, AutomationSetting as Setting, AutomationStatus as FeatureStatus,
  AutomationOutcome as Outcome, AutomationFeature as Feature,
  AutomationDaily as DailyRollup, AutomationDashboard as DashboardData,
} from '../lib/automation-settings';
type Draft = {
  enabled: boolean;
  date: string;
  time: string;
  frequency: Frequency;
  interval: string;
  revision: string | null;
};
type PendingChange = { setting: Setting; until: number; message: string; requestId?: string; runId?: number };
type PendingRun = { since: number; until: number; message: string; requestId?: string; runId?: number };

const endpoint = '/_cms/system-updates/automations';
const timeZone = 'Asia/Manila';
const dayMs = 24 * 60 * 60 * 1000;
const phOffset = 8 * 60 * 60 * 1000;
const frequencyLabels: Record<Frequency, string> = {
  once: 'Once', hourly: 'Hourly', daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', custom: 'Custom interval',
};
const outcomes: Outcome[] = ['success', 'failed', 'blocked', 'waiting', 'skipped', 'canceled', 'running', 'unknown'];
const outcomeLabels: Record<Outcome, string> = {
  success: 'Successful', failed: 'Failed', blocked: 'Blocked', waiting: 'Waiting', skipped: 'Skipped',
  canceled: 'Canceled', running: 'Running', unknown: 'Unknown',
};
const featureLabels: Record<FeatureStatus, string> = {
  enabled: 'Enabled', paused: 'Paused', waiting: 'Waiting', 'needs-review': 'Needs review', failed: 'Failed',
  unavailable: 'Unavailable', protected: 'Protected', unknown: 'Unverified',
};
const featureTone: Record<FeatureStatus, string> = {
  enabled: 'good', paused: 'neutral', waiting: 'attention', 'needs-review': 'attention', failed: 'bad',
  unavailable: 'neutral', protected: 'neutral', unknown: 'attention',
};
const runTone: Record<Outcome, string> = {
  success: 'good', failed: 'bad', blocked: 'bad', waiting: 'attention', skipped: 'neutral',
  canceled: 'neutral', running: 'attention', unknown: 'attention',
};

function el<K extends keyof HTMLElementTagNameMap>(name: K, className?: string, text?: string) {
  const element = document.createElement(name);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}
function button(text: string, primary = false) {
  const result = el('button', 'automation-button' + (primary ? ' primary' : ''), text);
  result.type = 'button';
  return result;
}
function externalLink(url: string | undefined, label: string) {
  if (!url) return;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return;
    const link = el('a', undefined, label);
    link.href = parsed.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  } catch { /* Only well-formed HTTPS provider links are displayed. */ }
}
function badge(text: string, tone: string) {
  return el('span', `automation-badge ${tone}`, text);
}
function formattedDate(value: string | undefined) {
  const date = new Date(value ?? '');
  return Number.isFinite(date.valueOf()) ? new Intl.DateTimeFormat('en-PH', {
    timeZone, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(date) : 'Not recorded';
}
function phDateKey(ms: number) {
  return new Date(ms + phOffset).toISOString().slice(0, 10);
}
function scheduleParts(value: string | null) {
  const ms = Date.parse(value ?? '');
  const iso = Number.isFinite(ms) ? new Date(ms + phOffset).toISOString() : '';
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}
function scheduleIso(date: string, time: string) {
  if (!date || !time) return null;
  const ms = Date.parse(`${date}T${time}:00+08:00`);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}
function formatDuration(ms: number) {
  if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
  if (ms < 3_600_000) return `${(ms / 60_000).toFixed(1)} min`;
  return `${(ms / 3_600_000).toFixed(1)} h`;
}
function metric(label: string, value: string, detail?: string) {
  const result = el('div', 'automation-metric');
  result.append(el('span', undefined, label), el('strong', undefined, value));
  if (detail) result.append(el('small', undefined, detail));
  return result;
}
function definition(label: string, value: string) {
  const result = el('div');
  result.append(el('dt', undefined, label), el('dd', undefined, value));
  return result;
}
function option(value: string, text: string) {
  const result = el('option', undefined, text);
  result.value = value;
  return result;
}
function inputLabel(label: string, control: HTMLElement) {
  const result = el('label', 'automation-config-label');
  control.setAttribute('aria-label', label);
  result.append(document.createTextNode(label), control);
  return result;
}
function emptyOutcomeCounts() {
  return Object.fromEntries(outcomes.map(outcome => [outcome, 0])) as Record<Outcome, number>;
}
function rollupOutcomes(records: DailyRollup[]) {
  const result = emptyOutcomeCounts();
  for (const record of records) for (const outcome of outcomes) result[outcome] += record[outcome] || 0;
  return result;
}
function totalOutcomes(counts: Record<Outcome, number>) {
  return outcomes.reduce((total, outcome) => total + counts[outcome], 0);
}
function summaries(counts: Record<Outcome, number>) {
  return outcomes.filter(outcome => counts[outcome]).map(outcome => `${counts[outcome]} ${outcomeLabels[outcome].toLowerCase()}`).join(', ');
}
function sameSetting(a: Setting | null, b: Setting) {
  return !!a && a.enabled === b.enabled && a.frequency === b.frequency &&
    (a.startAt === null && b.startAt === null || a.startAt !== null && b.startAt !== null && Date.parse(a.startAt) === Date.parse(b.startAt)) &&
    (b.frequency !== 'custom' || a.intervalMinutes === b.intervalMinutes);
}
function initialDraft(feature: Feature): Draft {
  const setting = feature.setting;
  return {
    enabled: setting?.enabled ?? feature.enabled ?? false,
    ...scheduleParts(setting?.startAt ?? null),
    frequency: setting?.frequency ?? (feature.control === 'toggle' ? 'once' : 'daily'),
    interval: setting?.intervalMinutes?.toString() ?? '60',
    revision: feature.revision ?? null,
  };
}
function dirtyDraft(a: Draft, b: Draft) {
  return a.enabled !== b.enabled || a.date !== b.date || a.time !== b.time || a.frequency !== b.frequency ||
    (a.frequency === 'custom' && a.interval !== b.interval);
}
function periodLabel(dateKey: string) {
  return new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(dateKey + 'T00:00:00Z'));
}
function observedRuns(data: DashboardData, selected: string) {
  const generated = Date.parse(data.generatedAt);
  const since = phDateKey((Number.isFinite(generated) ? generated : Date.now()) - (data.days - 1) * dayMs);
  const seen = new Set<string>();
  return data.runs.filter(run => {
    const ms = Date.parse(run.startedAt);
    const key = `${run.featureId}:${run.id}`;
    if (selected && selected !== run.featureId || !Number.isFinite(ms) || phDateKey(ms) < since || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
}
function observedDaily(data: DashboardData, selected: string) {
  const generated = Date.parse(data.generatedAt);
  const today = Number.isFinite(generated) ? generated : Date.now();
  const since = phDateKey(today - (data.days - 1) * dayMs);
  const through = phDateKey(today);
  return data.daily.filter(record => (!selected || record.featureId === selected) && record.day >= since && record.day <= through);
}

function activityChart(records: DailyRollup[], data: DashboardData) {
  const chart = el('div', 'automation-chart');
  chart.append(el('h4', undefined, 'Execution activity'));
  const allCounts = rollupOutcomes(records);
  if (!totalOutcomes(allCounts)) {
    chart.append(el('p', 'automation-note', 'No execution records are available in this period.'));
    return chart;
  }
  const generated = Date.parse(data.generatedAt);
  const today = Number.isFinite(generated) ? generated : Date.now();
  const days = Math.max(1, Math.min(90, data.days));
  const interval = days <= 7 ? 1 : days <= 30 ? 5 : 9;
  const start = today - (days - 1) * dayMs;
  const buckets = Array.from({ length: Math.ceil(days / interval) }, (_, index) => ({
    first: phDateKey(start + index * interval * dayMs),
    last: phDateKey(start + (Math.min((index + 1) * interval, days) - 1) * dayMs),
    counts: emptyOutcomeCounts(), total: 0,
  }));
  for (const record of records) {
    const bucket = buckets.find(item => item.first <= record.day && record.day <= item.last);
    if (bucket) {
      for (const outcome of outcomes) bucket.counts[outcome] += record[outcome] || 0;
      bucket.total += totalOutcomes(record);
    }
  }
  const legend = el('div', 'automation-legend');
  for (const outcome of outcomes.filter(outcome => allCounts[outcome])) {
    const item = el('span', 'automation-legend-item');
    item.append(el('span', `automation-swatch automation-outcome-${outcome}`), document.createTextNode(outcomeLabels[outcome]));
    legend.append(item);
  }
  const maximum = Math.max(...buckets.map(bucket => bucket.total), 1);
  const scale = Math.max(4, Math.ceil(maximum / 4) * 4);
  const grid = el('div', 'automation-chart-grid');
  grid.setAttribute('aria-hidden', 'true');
  const yAxis = el('div', 'automation-y-axis');
  for (const tick of [scale, scale * .75, scale * .5, scale * .25, 0]) yAxis.append(el('span', undefined, String(tick)));
  const bars = el('div', 'automation-chart-bars');
  const xAxis = el('div', 'automation-x-axis');
  const detail = el('details', 'automation-chart-data');
  detail.append(el('summary', undefined, 'View chart data'));
  const rows = el('ul', 'automation-note');
  for (const bucket of buckets) {
    const name = bucket.first === bucket.last ? periodLabel(bucket.first) : `${periodLabel(bucket.first)} – ${periodLabel(bucket.last)}`;
    const label = `${name}: ${bucket.total} observed executions${bucket.total ? ` (${summaries(bucket.counts)})` : ''}`;
    const bar = el('div', 'automation-chart-bar');
    bar.title = label;
    for (const outcome of outcomes) {
      if (bucket.counts[outcome]) {
        const segment = el('span', `automation-outcome-${outcome}`);
        segment.style.height = `${100 * bucket.counts[outcome] / scale}%`;
        bar.append(segment);
      }
    }
    xAxis.append(el('span', undefined, periodLabel(bucket.first)));
    bars.append(bar);
    rows.append(el('li', undefined, label));
  }
  grid.append(yAxis, bars, xAxis);
  detail.append(rows);
  chart.append(el('p', 'automation-note', interval === 1 ? 'Daily observed executions.' : `Observed executions grouped into periods of up to ${interval} days.`), legend, grid, detail);
  return chart;
}

function outcomeBreakdown(records: DailyRollup[], features: Feature[]) {
  const chart = el('div', 'automation-chart');
  chart.append(el('h4', undefined, 'Results by automation'));
  if (!totalOutcomes(rollupOutcomes(records))) {
    chart.append(el('p', 'automation-note', 'No observed results to compare.'));
    return chart;
  }
  const list = el('div', 'automation-summary-list');
  const byFeature = new Map<string, DailyRollup[]>();
  for (const record of records) {
    const featureRecords = byFeature.get(record.featureId) ?? [];
    featureRecords.push(record);
    byFeature.set(record.featureId, featureRecords);
  }
  for (const [featureId, featureRecords] of [...byFeature].sort((a, b) => totalOutcomes(rollupOutcomes(b[1])) - totalOutcomes(rollupOutcomes(a[1])))) {
    const name = features.find(feature => feature.id === featureId)?.name ?? featureId;
    const counts = rollupOutcomes(featureRecords);
    const total = totalOutcomes(counts);
    if (!total) continue;
    const summary = summaries(counts);
    const row = el('div', 'automation-summary-row');
    const distribution = el('div', 'automation-distribution');
    distribution.setAttribute('role', 'img');
    distribution.setAttribute('aria-label', `${name}: ${summary}`);
    distribution.title = summary;
    for (const outcome of outcomes) {
      if (counts[outcome]) {
        const segment = el('span', `automation-outcome-${outcome}`);
        segment.style.width = `${100 * counts[outcome] / total}%`;
        distribution.append(segment);
      }
    }
    row.append(el('span', undefined, name), distribution, el('span', undefined, `${total} run${total === 1 ? '' : 's'}`));
    list.append(row);
  }
  chart.append(list, el('p', 'automation-note', 'Colors use the execution activity legend. Each bar shows the distribution of observed outcomes.'));
  return chart;
}

export function mountAutomationSettings(root: HTMLElement) {
  const content = root.querySelector<HTMLElement>('[data-automation-content]')!;
  const loading = root.querySelector<HTMLElement>('[data-automation-loading]')!;
  const refreshButton = root.querySelector<HTMLButtonElement>('[data-automation-refresh]')!;
  const overview = root.querySelector<HTMLElement>('[data-automation-overview]')!;
  const freshness = root.querySelector<HTMLElement>('[data-automation-freshness]')!;
  const warnings = root.querySelector<HTMLElement>('[data-automation-warnings]')!;
  const category = root.querySelector<HTMLSelectElement>('[data-automation-category]')!;
  const featureList = root.querySelector<HTMLElement>('[data-automation-features]')!;
  const days = root.querySelector<HTMLSelectElement>('[data-automation-days]')!;
  const historyFilter = root.querySelector<HTMLSelectElement>('[data-automation-history-category]')!;
  const analyticsMetrics = root.querySelector<HTMLElement>('[data-automation-analytics-metrics]')!;
  const coverage = root.querySelector<HTMLElement>('[data-automation-coverage]')!;
  const activity = root.querySelector<HTMLElement>('[data-automation-activity-chart]')!;
  const breakdown = root.querySelector<HTMLElement>('[data-automation-breakdown]')!;
  const history = root.querySelector<HTMLElement>('[data-automation-history]')!;
  const drafts = new Map<string, Draft>();
  const pendingChanges = new Map<string, PendingChange>();
  const pendingRuns = new Map<string, PendingRun>();
  const submitting = new Set<string>();
  let data: DashboardData | undefined;
  let request = 0;
  let loadingData = false;
  let historyLimit = 30;

  function renderOverview(snapshot: DashboardData) {
    const enabled = snapshot.features.filter(feature => feature.enabled === true).length;
    const needsReview = snapshot.features.filter(feature => ['needs-review', 'failed', 'unavailable', 'unknown'].includes(feature.status)).length;
    overview.replaceChildren(
      metric('Automations', String(snapshot.features.length), 'Known inventory'),
      metric('Configured On', String(enabled), 'See effective status'),
      metric('Needs attention', String(needsReview), 'Review, failures or unavailable'),
    );
    freshness.textContent = `Checked ${formattedDate(snapshot.generatedAt)} PH. Configuration and execution status are reported separately.`;
    warnings.replaceChildren(...snapshot.warnings.map(warning => el('li', undefined, warning)));
    warnings.hidden = !snapshot.warnings.length;
  }

  function renderAnalytics(snapshot: DashboardData) {
    const runs = observedRuns(snapshot, historyFilter.value);
    const records = observedDaily(snapshot, historyFilter.value);
    const counts = rollupOutcomes(records);
    const completed = counts.success + counts.failed + counts.blocked;
    const durationCount = records.reduce((total, record) => total + record.durationCount, 0);
    const mean = durationCount ? formatDuration(records.reduce((total, record) => total + record.durationMs, 0) / durationCount) : '—';
    const selected = snapshot.features.find(feature => feature.id === historyFilter.value);
    const measured = records.filter(record => Number.isFinite(record.workCount) && (record.workCountRuns ?? 0) > 0);
    const workCount = measured.reduce((total, record) => total + (record.workCount ?? 0), 0);
    const measuredRuns = measured.reduce((total, record) => total + (record.workCountRuns ?? 0), 0);
    const metrics = [
      metric('Observed runs', String(totalOutcomes(counts)), `Past ${snapshot.days} days`),
      metric('Success rate', completed ? `${(100 * counts.success / completed).toFixed(1)}%` : '—', `${completed} completed outcomes`),
      metric('Mean duration', mean, `${durationCount} timed executions`),
    ];
    if (selected?.workLabel) metrics.push(metric(selected.workLabel, measured.length ? String(workCount) : '—',
      measuredRuns ? `Across ${measuredRuns} measured executions` : 'No verified item count'));
    analyticsMetrics.toggleAttribute('data-extra-metric', metrics.length > 3);
    analyticsMetrics.replaceChildren(...metrics);
    coverage.textContent = [snapshot.coverage, 'Success rate includes successful, failed and blocked results. Skipped, waiting, canceled and unknown outcomes are tracked separately.'].filter(Boolean).join(' ');
    activity.replaceChildren(activityChart(records, snapshot));
    breakdown.replaceChildren(outcomeBreakdown(records, snapshot.features));
    history.replaceChildren();
    if (!runs.length) {
      history.append(el('p', 'automation-note', 'No verified execution records in this period.'));
      return;
    }
    const list = el('ul', 'automation-history');
    for (const run of runs.slice(0, historyLimit)) {
      const item = el('li');
      const feature = snapshot.features.find(feature => feature.id === run.featureId);
      const name = feature?.name ?? run.featureId;
      const title = el('div');
      title.append(el('strong', undefined, name), el('small', undefined, formattedDate(run.startedAt) + ' PH'));
      const details = el('div');
      if (run.reason) details.append(el('span', undefined, run.reason));
      const metrics = [
        Number.isFinite(run.durationMs) && run.durationMs! >= 0 ? formatDuration(run.durationMs!) : '',
        Number.isFinite(run.count) && run.count! >= 0 ? `${run.count} ${feature?.workLabel?.toLowerCase() ?? 'reported items'}` : '',
      ].filter(Boolean);
      if (metrics.length) details.append(el('small', undefined, metrics.join(' · ')));
      const link = externalLink(run.url, 'View source result');
      if (link) details.append(link);
      item.append(title, details, badge(outcomeLabels[run.outcome] ?? 'Unknown', runTone[run.outcome] ?? 'attention'));
      list.append(item);
    }
    history.append(list);
    if (runs.length > historyLimit) {
      const more = button(`Show more (${runs.length - historyLimit} remaining)`);
      more.addEventListener('click', () => {
        historyLimit += 30;
        renderAnalytics(snapshot);
      });
      history.append(more);
    }
  }

  function renderFilters(snapshot: DashboardData) {
    const oldCategory = category.value;
    const oldHistory = historyFilter.value;
    const categories = [...new Set(snapshot.features.map(feature => feature.category))];
    category.replaceChildren(option('', 'All automations'), ...categories.map(name => option(name, name)));
    category.value = categories.includes(oldCategory) ? oldCategory : '';
    historyFilter.replaceChildren(option('', 'All automations'), ...snapshot.features.map(feature => option(feature.id, feature.name)));
    historyFilter.value = snapshot.features.some(feature => feature.id === oldHistory) ? oldHistory : '';
  }

  function resolvePending(snapshot: DashboardData) {
    for (const [id, pending] of pendingChanges) {
      const current = snapshot.features.find(feature => feature.id === id);
      if (current && sameSetting(current.setting, pending.setting) && (!pending.requestId || current.revision === pending.requestId)) {
        pendingChanges.delete(id);
        showEditorFeedback('success', `${current.name} settings confirmed.`);
      } else if (Date.now() >= pending.until) {
        pendingChanges.delete(id);
        showEditorFeedback('warning', 'The requested settings are still unconfirmed. Review the current configuration before submitting again.');
      }
    }
    for (const [id, pending] of pendingRuns) {
      const run = snapshot.runs.find(item => item.featureId === id && (pending.requestId ?
        item.requestId === pending.requestId : Date.parse(item.startedAt) >= pending.since));
      if (run) {
        pendingRuns.delete(id);
        showEditorFeedback('info', pending.requestId ? 'The requested automation execution is visible in Activity.' :
          'New automation activity is available. Open the provider result to check your request.');
      } else if (Date.now() >= pending.until) {
        pendingRuns.delete(id);
        showEditorFeedback('warning', 'The requested execution is still unconfirmed. Check the provider results before submitting again.');
      }
    }
  }

  async function refresh(renderInventory = true) {
    const currentRequest = ++request;
    loadingData = true;
    refreshButton.disabled = true;
    loading.hidden = false;
    loading.textContent = data ? 'Checking the latest automation information…' : 'Loading automation settings…';
    try {
      const response = await fetch(`${endpoint}?days=${days.value}`, { credentials: 'same-origin', cache: 'no-store' });
      const result = await response.json().catch(() => null);
      if (currentRequest !== request) return;
      if (!response.ok || !result || !Array.isArray(result.features) || !Array.isArray(result.runs) || !Array.isArray(result.daily) || !Array.isArray(result.warnings)) {
        throw new Error(typeof result?.message === 'string' ? result.message : 'Automation information is unavailable. Refresh to try again.');
      }
      data = result as DashboardData;
      resolvePending(data);
      renderOverview(data);
      if (renderInventory || !content.hidden && !featureList.childElementCount) {
        renderFilters(data);
        renderFeatures(data);
      }
      renderAnalytics(data);
      content.hidden = false;
      loading.hidden = true;
    } catch (error) {
      if (currentRequest !== request) return;
      loading.textContent = (error instanceof Error ? error.message : 'Automation information could not be checked.') +
        (data ? ' The previous snapshot remains visible.' : '');
    } finally {
      if (currentRequest === request) {
        loadingData = false;
        refreshButton.disabled = false;
      }
    }
  }

  async function submit(feature: Feature, control: HTMLButtonElement, action: { action: 'save'; setting: Setting; revision: string | null } | { action: 'run'; revision: string | null }) {
    if (submitting.has(feature.id) || pendingRuns.has(feature.id) || pendingChanges.has(feature.id)) return;
    submitting.add(feature.id);
    control.disabled = true;
    const progress = beginEditorAction(control, action.action === 'save' ? 'Saving automation settings…' : 'Requesting automation execution…');
    try {
      const since = Date.now();
      const response = await fetch(endpoint, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ featureId: feature.id, ...action }),
      });
      const result = await response.json().catch(() => null);
      const message = typeof result?.message === 'string' ? result.message : 'The request could not be verified. Refresh before trying again.';
      if (!response.ok || result?.accepted !== true) {
        progress.finish(response.status === 409 || response.status === 503 ? 'warning' : 'failed', message);
        return;
      }
      // A provider may accept a request before it records the setting or runs
      // the workflow. Re-read authoritative status before showing confirmation.
      const until = since + 120_000;
      const receipt = {
        ...(typeof result.requestId === 'string' ? { requestId: result.requestId } : {}),
        ...(Number.isSafeInteger(result.runId) && result.runId > 0 ? { runId: result.runId } : {}),
      };
      if (action.action === 'save') {
        pendingChanges.set(feature.id, { setting: action.setting, until, message, ...receipt });
        drafts.delete(feature.id);
      } else {
        pendingRuns.set(feature.id, { since, until, message, ...receipt });
      }
      progress.finish('info', message);
      if (data) renderFeatures(data);
      await refresh();
    } catch {
      progress.finish('warning', 'Connection interrupted. Refresh the automation status to verify whether the request was received.');
    } finally {
      submitting.delete(feature.id);
      control.disabled = false;
      if (data) renderFeatures(data);
    }
  }

  function settingsForm(feature: Feature) {
    const config = el('form', 'automation-config');
    const baseline = initialDraft(feature);
    const draft = drafts.get(feature.id) ?? { ...baseline };
    const toggle = el('input');
    toggle.type = 'checkbox';
    toggle.checked = draft.enabled;
    toggle.setAttribute('role', 'switch');
    toggle.setAttribute('aria-label', `Turn ${feature.name} on or off`);
    const switchText = el('span', undefined, toggle.checked ? 'On' : 'Off');
    const switchControl = el('label', 'automation-switch');
    const track = el('span', 'automation-switch-track');
    track.setAttribute('aria-hidden', 'true');
    switchText.setAttribute('aria-hidden', 'true');
    switchControl.append(toggle, track, switchText);
    const switchRow = el('div', 'automation-switch-row');
    const label = el('div');
    label.append(el('strong', undefined, 'Automation status'), el('p', 'automation-note', 'Save to apply changes.'));
    switchRow.append(label, switchControl);
    config.append(switchRow);
    const dateInput = el('input');
    dateInput.type = 'date';
    dateInput.value = draft.date;
    const timeInput = el('input');
    timeInput.type = 'time';
    timeInput.value = draft.time;
    const frequency = el('select');
    for (const [value, label] of Object.entries(frequencyLabels)) frequency.append(option(value, label));
    frequency.value = draft.frequency;
    const minutes = el('input');
    minutes.type = 'number';
    const githubManaged = feature.provider.toLowerCase().includes('github');
    minutes.min = githubManaged ? '5' : '1';
    minutes.step = '1';
    minutes.value = draft.interval;
    const minutesLabel = inputLabel('Every (minutes)', minutes);
    minutesLabel.hidden = draft.frequency !== 'custom';
    if (feature.control === 'schedule') {
      const fields = el('div', 'automation-schedule-fields');
      fields.append(inputLabel('Start date', dateInput), inputLabel('Run time (PH)', timeInput), inputLabel('Frequency', frequency), minutesLabel);
      const inherited = githubManaged ? 'Keep the date and time blank to retain an inherited provider schedule. Set both for a new schedule.' :
        'Select a date and time to set the first scheduled occurrence.';
      if (feature.revision === null || feature.revision === 'default') config.append(el('p', 'automation-note', 'Using the default configuration.'));
      config.append(fields, el('p', 'automation-note', inherited));
    }
    const actions = el('div', 'automation-actions');
    const save = button('Save settings', true);
    save.type = 'submit';
    const reset = button('Discard changes');
    reset.hidden = true;
    actions.append(save, reset);
    config.append(actions);
    const pending = pendingChanges.get(feature.id) ?? pendingRuns.get(feature.id);
    const locked = !feature.canEdit || !!pending || submitting.has(feature.id);
    function update() {
      const values: Draft = {
        enabled: toggle.checked, date: dateInput.value, time: timeInput.value,
        frequency: frequency.value as Frequency, interval: minutes.value, revision: draft.revision,
      };
      switchText.textContent = values.enabled ? 'On' : 'Off';
      minutesLabel.hidden = values.frequency !== 'custom';
      const changed = dirtyDraft(values, baseline) || values.revision !== baseline.revision && drafts.has(feature.id);
      if (changed) drafts.set(feature.id, values);
      else drafts.delete(feature.id);
      save.disabled = !changed || locked;
      reset.hidden = !changed;
      return values;
    }
    for (const control of [toggle, dateInput, timeInput, frequency, minutes]) {
      control.disabled = locked;
      control.addEventListener('input', update);
    }
    reset.addEventListener('click', () => {
      drafts.delete(feature.id);
      if (data) renderFeatures(data);
    });
    config.addEventListener('submit', event => {
      event.preventDefault();
      if (locked || save.disabled) return;
      const edited = update();
      const scheduled = feature.control === 'schedule';
      const startAt = scheduled ? scheduleIso(edited.date, edited.time) : null;
      const changedFrequency = edited.frequency !== baseline.frequency || (edited.frequency === 'custom' && edited.interval !== baseline.interval);
      if (scheduled && (Boolean(edited.date) !== Boolean(edited.time) || (edited.date && !startAt) ||
        (!startAt && (!githubManaged || changedFrequency)))) {
        showEditorFeedback('warning', 'Select a valid start date and time for the new schedule.');
        return;
      }
      if (scheduled && startAt && edited.frequency === 'once' && edited.enabled && Date.parse(startAt) < Math.floor(Date.now() / 60_000) * 60_000) {
        showEditorFeedback('warning', 'Select a future date and time for a one-time execution.');
        return;
      }
      const interval = Number(edited.interval);
      if (scheduled && edited.frequency === 'custom' && (!Number.isSafeInteger(interval) || interval < Number(minutes.min))) {
        showEditorFeedback('warning', `Enter a custom interval of at least ${minutes.min} minute(s).`);
        return;
      }
      const setting: Setting = {
        enabled: edited.enabled, startAt, frequency: scheduled ? edited.frequency : 'once',
        ...(scheduled && edited.frequency === 'custom' ? { intervalMinutes: interval } : {}),
      };
      void submit(feature, save, { action: 'save', setting, revision: edited.revision });
    });
    update();
    return config;
  }

  function featureRow(feature: Feature, expanded: boolean) {
    const row = el('details', 'automation-feature');
    row.dataset.automationFeature = feature.id;
    row.open = expanded;
    const summary = el('summary');
    const title = el('span', 'automation-feature-title');
    title.append(el('strong', undefined, feature.name), el('small', undefined, feature.purpose), el('small', undefined, feature.provider + ' · ' + feature.category));
    const meta = el('span', 'automation-feature-meta');
    meta.append(badge(featureLabels[feature.status] ?? 'Unverified', featureTone[feature.status] ?? 'attention'));
    const enabled = feature.enabled === true ? 'On' : feature.enabled === false ? 'Off' : 'Unconfirmed';
    meta.append(el('small', undefined, `Configuration: ${enabled}`));
    if (feature.nextRun) meta.append(el('small', undefined, `Next: ${formattedDate(feature.nextRun)} PH`));
    summary.append(title, meta);
    row.append(summary);
    const detail = el('div', 'automation-feature-detail');
    detail.append(el('p', undefined, feature.reason));
    const definitionList = el('dl', 'automation-detail-grid');
    definitionList.append(
      definition('Trigger / schedule', feature.trigger),
      definition('Last observed run (PH)', formattedDate(feature.lastRun)),
      definition('Next scheduled target (PH)', feature.nextRun ? formattedDate(feature.nextRun) : 'No verified target'),
      definition('Control', feature.control === 'schedule' ? 'Schedule and switch' : feature.control === 'toggle' ? 'On/Off switch' :
        feature.control === 'protected' ? 'Required or protected' : 'Provider managed'),
    );
    detail.append(definitionList);
    if (feature.changes?.length) {
      const changes = el('details', 'automation-chart-data');
      changes.append(el('summary', undefined, 'Settings history'));
      const list = el('ul', 'automation-note');
      for (const change of feature.changes) list.append(el('li', undefined, `${formattedDate(change.at)} PH · ${change.summary}`));
      changes.append(list);
      detail.append(changes);
    }
    const pending = pendingChanges.get(feature.id) ?? pendingRuns.get(feature.id);
    if (pending) {
      const pendingNotice = el('p', 'automation-pending', pending.message + ' Waiting for provider confirmation.');
      if (pending.runId) {
        const link = externalLink(`https://github.com/${systemUpdateRepository}/actions/runs/${pending.runId}`, 'View settings request');
        if (link) pendingNotice.append(' ', link);
      }
      detail.append(pendingNotice);
    }
    if (feature.setting && (feature.control === 'schedule' || feature.control === 'toggle')) {
      detail.append(settingsForm(feature));
    }
    if (!feature.canEdit) {
      const reason = feature.control === 'protected' ? 'Required checks or delivery safeguards are managed by the system.' :
        feature.control === 'provider' ? 'Manage this automation in its connected service.' :
        'Controls are unavailable for this account, connection or deployment.';
      detail.append(el('p', 'automation-note', reason));
    }
    const actions = el('div', 'automation-actions');
    if (feature.canRun) {
      const run = button('Run now');
      run.disabled = !!pending || submitting.has(feature.id);
      run.addEventListener('click', () => {
        if (window.confirm(`Start ${feature.name} now? Its existing safety and availability checks still apply.`)) {
          void submit(feature, run, { action: 'run', revision: feature.revision ?? null });
        }
      });
      actions.append(run);
    }
    const manage = externalLink(feature.managementUrl, 'Open provider');
    if (manage) {
      manage.className = 'automation-button';
      actions.append(manage);
    }
    if (actions.childElementCount) detail.append(actions);
    row.append(detail);
    return row;
  }

  function renderFeatures(snapshot: DashboardData) {
    const open = new Set([...featureList.querySelectorAll<HTMLDetailsElement>('details[open]')].map(row => row.dataset.automationFeature));
    const features = snapshot.features.filter(feature => !category.value || feature.category === category.value);
    featureList.replaceChildren(...features.map(feature => featureRow(feature, open.has(feature.id) || drafts.has(feature.id) || pendingChanges.has(feature.id) || pendingRuns.has(feature.id))));
    if (!features.length) featureList.append(el('p', 'automation-note', 'No automations recorded in this category.'));
  }

  category.addEventListener('change', () => { if (data) renderFeatures(data); });
  refreshButton.addEventListener('click', () => { void refresh(); });
  days.addEventListener('change', () => {
    historyLimit = 30;
    void refresh(false);
  });
  historyFilter.addEventListener('change', () => {
    historyLimit = 30;
    if (data) renderAnalytics(data);
  });
  const open = () => { if (!root.hidden && !data && !loadingData) void refresh(); };
  new MutationObserver(open).observe(root, { attributes: true, attributeFilter: ['hidden'] });
  open();
  const timer = window.setInterval(() => {
    if (root.hidden || document.hidden || loadingData || submitting.size || drafts.size ||
      !pendingChanges.size && !pendingRuns.size) return;
    void refresh();
  }, 12_000);
  window.addEventListener('pagehide', () => window.clearInterval(timer), { once: true });
}
