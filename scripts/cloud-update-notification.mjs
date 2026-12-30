import { createHash } from 'node:crypto';
import { renderDalayonEmail } from '../src/lib/dalayon-email.mjs';
import { dalayonEmailRaw } from '../src/lib/dalayon-email-mime.mjs';

const mailbox = 'dalayonwebsite@gmail.com';
const sendScope = 'https://www.googleapis.com/auth/gmail.send';
const runRoot = 'https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/';
const repository = 'dalayonwebsite-continuum/company-portfolio';
const owner = 'dalayonwebsite-continuum';
const tokenEndpoint = 'https://oauth2.googleapis.com/token';
const sendEndpoint = 'https://gmail.googleapis.com/gmail/v1/users/' + encodeURIComponent(mailbox) + '/messages/send';
const packageName = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const stableVersion = /^(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/;
const validId = value => Number.isSafeInteger(value) && value > 0;
const compare = (left, right) => left.split('.').map(Number).reduce((order, part, index) => order || part - Number(right.split('.')[index]), 0);
const phases = {
  started: {
    subject: '[DALAYON System Updates] Approved updates started', title: 'Approved updates have started',
    intro: 'The cloud workflow has started preparing and testing your exact approved updates. It can continue while your computer is off.',
    note: 'The workflow checks compatibility, security and private staging before applying eligible changes.',
  },
  applying: {
    subject: '[DALAYON System Updates] Approved updates entering application', title: 'Approved updates are ready to apply',
    intro: 'The required compatibility, security and private staging checks passed. The cloud workflow is entering the final protected application step for your exact approved versions.',
    note: 'The workflow will recheck owner permission and current release evidence before applying the updates. Final private build verification follows.',
  },
  applied: {
    subject: '[DALAYON System Updates] Updates applied and verified', title: 'Approved updates were verified',
    intro: 'The approved package versions were applied and the final compatibility checks and private deployment verification passed.',
    note: 'Open the exact workflow results to review the new build. Website publication remains a separate owner decision.',
  },
  blocked: {
    subject: '[DALAYON System Updates] Update needs review', title: 'An approved update needs attention',
    intro: 'The cloud workflow paused because a required verification could not be completed.',
    note: 'Open the exact workflow results to review the current state and any remaining checks before continuing.',
  },
  sample: {
    subject: '[TEST] DALAYON System Updates notification sample', title: 'Test notification',
    intro: '[TEST] This is a fictional example of an owner-approved update notification. No real update was started or applied.',
    note: 'Use the review button to test the workflow link. Publication and the real update queue are unaffected.',
  },
};

function eventScope(event) {
  const grant = typeof event?.grantId === 'string' && /^([1-9]\d*)-([1-9]\d*)$/.exec(event.grantId);
  if (!grant || !validId(Number(grant[1])) || !validId(Number(grant[2])) || !Object.hasOwn(phases, event.kind) ||
      !Array.isArray(event.targets) || !event.targets.length || event.targets.length > 12 || !event.targets.every(target =>
        target && typeof target.name === 'string' && target.name.length <= 214 && packageName.test(target.name) &&
        typeof target.from === 'string' && typeof target.to === 'string' && stableVersion.test(target.from) && stableVersion.test(target.to) &&
        target.from.split('.')[0] === target.to.split('.')[0] && compare(target.to, target.from) > 0) ||
      new Set(event.targets.map(target => target.name)).size !== event.targets.length) throw new Error('Invalid cloud update notification scope.');
  return { grantId: event.grantId, kind: event.kind, targets: event.targets.map(({ name, from, to }) => ({ name, from, to }))
    .sort((left, right) => left.name.localeCompare(right.name)) };
}

/** Deduplicate the exact approved scope and lifecycle phase across workflow attempts. */
export function cloudNotificationKey(event) {
  return createHash('sha256').update(JSON.stringify(eventScope(event))).digest('hex');
}

export function renderCloudUpdateNotification(event) {
  const scope = eventScope(event);
  const at = typeof event.at === 'string' ? Date.parse(event.at) : NaN;
  if (!validId(event.runId) || !Number.isFinite(at)) throw new Error('Invalid cloud update notification evidence.');
  const phase = phases[scope.kind];
  const sample = scope.kind === 'sample';
  const time = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', day: 'numeric', month: 'long', year: 'numeric',
    hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(at)) + ' PHT';
  return { subject: phase.subject, body: renderDalayonEmail({
    eyebrow: 'SYSTEM UPDATES', title: phase.title, intro: phase.intro,
    sections: [{ heading: sample ? 'Fictional example version' : 'Owner-approved versions', rows: scope.targets.map(({ name, from, to }) => ({ label: name, value: from + ' → ' + to })) },
      { heading: 'Update status', text: phase.note, rows: [{ label: 'Recorded at', value: time }] }],
    // The immutable workflow run is the reliable owner destination while private
    // preview authorization changes. Never accept a URL or diagnosis from a marker.
    actions: [{ label: 'Review update results', url: runRoot + event.runId }],
    footer: sample ? 'Sample only. No product, website, customer or update state was changed. Website publication remains on hold.' :
      'Automatic notification for your approved system update. Website publication requires your separate approval.',
  }) };
}

function validCredential(value) {
  return typeof value === 'string' && value.length >= 1 && value.length <= 4096 && !/\s/.test(value);
}

function senderSettings(environment) {
  if (environment.DALAYON_CLOUD_EMAIL_ENABLED !== '1') return undefined;
  const credential = value => typeof value === 'string' ? value.trim() : undefined;
  const clientId = credential(environment.DALAYON_CLOUD_EMAIL_CLIENT_ID);
  const clientSecret = credential(environment.DALAYON_CLOUD_EMAIL_CLIENT_SECRET);
  const refreshToken = credential(environment.DALAYON_CLOUD_EMAIL_REFRESH_TOKEN);
  return validCredential(clientId) && clientId.endsWith('.apps.googleusercontent.com') && validCredential(clientSecret) && validCredential(refreshToken)
    ? { clientId, clientSecret, refreshToken } : undefined;
}

async function boundedJson(response) {
  const maximum = 64 * 1024;
  if (!response.body || Number(response.headers.get('content-length')) > maximum) throw new Error('Notification response is unavailable.');
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maximum) throw new Error('Notification response is unavailable.');
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => undefined); }
  return JSON.parse(Buffer.concat(chunks, length).toString('utf8'));
}

async function accessToken(settings, fetcher) {
  const response = await fetcher(tokenEndpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8_000),
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: settings.clientId, client_secret: settings.clientSecret, refresh_token: settings.refreshToken }) });
  if (!response.ok) { await response.body?.cancel().catch(() => undefined); return undefined; }
  const result = await boundedJson(response);
  // An OAuth credential with any broader scopes is not accepted by this sender.
  return result.scope === sendScope && validCredential(result.access_token) &&
    (result.token_type === undefined || String(result.token_type).toLowerCase() === 'bearer') ? result.access_token : undefined;
}

/** Scope preflight only. This never sends a message or returns the credential. */
export async function verifyCloudUpdateNotificationConfiguration(environment = process.env, fetcher = fetch) {
  const settings = senderSettings(environment);
  if (!settings) return 'unconfigured';
  try { return await accessToken(settings, fetcher) ? 'ready' : 'rejected'; }
  catch { return 'rejected'; }
}

/** A sample is available only in a separately requested, owner-dispatched trusted-main workflow. */
export function sampleCloudNotificationEvent(environment = process.env, now = Date.now()) {
  const runId = Number(environment.GITHUB_RUN_ID), attempt = Number(environment.GITHUB_RUN_ATTEMPT);
  if (environment.SEND_NOTIFICATION_SAMPLE !== 'true' || environment.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
      environment.GITHUB_REF !== 'refs/heads/main' || environment.GITHUB_REPOSITORY !== repository ||
      environment.GITHUB_ACTOR !== owner || environment.GITHUB_TRIGGERING_ACTOR !== owner ||
      !/^[a-f\d]{40}$/.test(environment.GITHUB_SHA ?? '') || !validId(runId) || !validId(attempt) || !Number.isFinite(now)) return undefined;
  // Rerunning the same explicit sample workflow must preserve its outbox key.
  return { grantId: `${runId}-1`, kind: 'sample', runId, at: new Date(now).toISOString(),
    targets: [{ name: '@dalayon/example-package', from: '1.0.0', to: '1.0.1' }] };
}

/** The caller must durably claim the event key before sending and must never retry an unknown delivery. */
export function createCloudUpdateNotificationSender(environment = process.env, fetcher = fetch) {
  const settings = senderSettings(environment);
  if (!settings) return undefined;
  return async event => {
    let raw, token;
    try {
      const key = cloudNotificationKey(event);
      if (event.kind === 'sample') {
        const sample = sampleCloudNotificationEvent(environment, Date.parse(event.at));
        if (!sample || event.runId !== sample.runId || key !== cloudNotificationKey(sample)) return 'rejected';
      }
      const { subject, body } = renderCloudUpdateNotification(event);
      raw = dalayonEmailRaw({ from: `DALAYON <${mailbox}>`, to: mailbox, subject, date: new Date(event.at), body,
        messageId: `<dalayon-cloud-update-${key}@dalayon-website-continuum.netlify.app>` });
      token = await accessToken(settings, fetcher);
      if (!token) return 'rejected';
    } catch { return 'rejected'; }

    try {
      // No retry after invoking the Gmail send endpoint, since an interrupted
      // response can still mean that Gmail accepted the message.
      const response = await fetcher(sendEndpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8_000),
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ raw }) });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return [400, 401, 403, 404, 422, 429].includes(response.status) ? 'rejected' : 'unknown';
      }
      const receipt = await boundedJson(response);
      return typeof receipt?.id === 'string' && receipt.id.length > 0 && receipt.id.length <= 256 ? 'sent' : 'unknown';
    } catch { return 'unknown'; }
  };
}
