// The API contracts used by the DALAYON integrations. Keep these explicit and
// change them only through the same compatibility review as the calling code.
export const providerApiVersions = Object.freeze({
  klaviyo: '2026-10-15',
  calBookings: '2026-05-01',
  calBookingDetails: '2026-02-25',
  calSlots: '2024-09-04',
  calInvite: '2024-08-13',
  calEventMetadata: '2026-06-12',
  gmail: 'v1',
  netlify: 'v1',
});

const statusPages = {
  Netlify: 'https://www.netlifystatus.com/api/v2/status.json',
  Klaviyo: 'https://status.klaviyo.com/api/v2/status.json',
  GitHub: 'https://www.githubstatus.com/api/v2/status.json',
};

/** @typedef {'operational'|'disrupted'|'unknown'|'manual'} ServiceState */
/** @typedef {'verified'|'unavailable'|'unconfigured'|'manual'|'isolated'} ConnectionState */
/** @typedef {{state:'supported'|'review'|'deprecated'|'retired'|'unknown', reviewOn?:string, retireOn?:string}} Lifecycle */
/** @typedef {{name:string, apiVersion:string, serviceState:ServiceState, connectionState:ConnectionState, detail:string, url:string, lifecycle?:Lifecycle}} ProviderStatus */

const day = 24 * 60 * 60 * 1000;

/** Klaviyo describes one year of stable support and another year before retirement. */
export function klaviyoRevisionLifecycle(revision, now = new Date()) {
  if (typeof revision !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(revision)) return { state: 'unknown' };
  const released = new Date(revision + 'T00:00:00Z');
  if (!Number.isFinite(released.valueOf()) || released.toISOString().slice(0, 10) !== revision || !Number.isFinite(now.valueOf()) || now < released) {
    return { state: 'unknown' };
  }
  const deprecated = new Date(released);
  deprecated.setUTCFullYear(deprecated.getUTCFullYear() + 1);
  const retire = new Date(released);
  retire.setUTCFullYear(retire.getUTCFullYear() + 2);
  const review = new Date(deprecated.valueOf() - 90 * day);
  const state = now >= retire ? 'retired' : now >= deprecated ? 'deprecated' : now >= review ? 'review' : 'supported';
  return { state, reviewOn: review.toISOString().slice(0, 10), retireOn: retire.toISOString().slice(0, 10) };
}

async function readJson(url, fetcher, headers = {}) {
  const response = await fetcher(url, {
    method: 'GET', headers: { Accept: 'application/json', ...headers }, cache: 'no-store',
    redirect: 'error', signal: AbortSignal.timeout(6_000),
  });
  if (!response.ok) throw new Error('Provider response unavailable.');
  const declared = Number(response.headers.get('Content-Length'));
  if (declared > 3_000_000) throw new Error('Provider response exceeds limit.');
  const raw = await response.text();
  if (raw.length > 3_000_000) throw new Error('Provider response exceeds limit.');
  return { data: JSON.parse(raw), deprecation: Boolean(response.headers.get('Deprecation') || response.headers.get('Sunset')) };
}

async function statusPage(url, fetcher) {
  try {
    const { data } = await readJson(url, fetcher);
    const indicator = data?.status?.indicator;
    if (indicator === 'none') return 'operational';
    if (['minor', 'major', 'critical', 'maintenance'].includes(indicator)) return 'disrupted';
    return 'unknown';
  } catch { return 'unknown'; }
}

// Google incident feeds are official, bounded, and contain public incident
// descriptions only. Use product identifiers and never copy incident text.
async function googleHealth(url, products, fetcher, now) {
  try {
    const { data } = await readJson(url, fetcher);
    if (!Array.isArray(data) || data.length > 2_000) return 'unknown';
    for (const incident of data) {
      if (!incident || !Array.isArray(incident.affected_products)) return 'unknown';
      const affected = [incident.service_name, ...incident.affected_products.map(product => product?.title || product?.name)];
      if (!affected.some(name => products.includes(name))) continue;
      const started = Date.parse(incident.begin);
      const ended = incident.end ? Date.parse(incident.end) : undefined;
      if (!Number.isFinite(started) || (incident.end && !Number.isFinite(ended))) return 'unknown';
      if (started <= now.valueOf() && (ended === undefined || ended > now.valueOf())) return 'disrupted';
    }
    return 'operational';
  } catch { return 'unknown'; }
}

/** Credential-free monitoring of official public status feeds and API lifecycle. */
export async function readPublicProviderCompatibility({ fetcher = fetch, now = new Date() } = {}) {
  const [netlify, klaviyo, github, gmail, cloud] = await Promise.all([
    statusPage(statusPages.Netlify, fetcher), statusPage(statusPages.Klaviyo, fetcher), statusPage(statusPages.GitHub, fetcher),
    googleHealth('https://www.google.com/appsstatus/dashboard/incidents.json', ['Gmail'], fetcher, now),
    googleHealth('https://status.cloud.google.com/incidents.json', ['Cloud Run', 'Google Cloud Pub/Sub'], fetcher, now),
  ]);
  /** @type {ProviderStatus[]} */
  const providers = [
    { name: 'TinaCloud', apiVersion: 'GraphQL and authenticated editor', serviceState: 'manual', connectionState: 'manual',
      detail: 'Verify the signed-in editor and indexed branch. No public machine-readable service feed is configured.', url: 'https://app.tina.io/' },
    { name: 'Netlify', apiVersion: providerApiVersions.netlify, serviceState: netlify, connectionState: 'manual',
      detail: 'Official hosting and API service status. Verify the exact private deploy and configured Forms connection.', url: 'https://www.netlifystatus.com/' },
    { name: 'Klaviyo', apiVersion: providerApiVersions.klaviyo, serviceState: klaviyo, connectionState: 'manual',
      detail: 'Official service status and published API lifecycle. Verify account list access and sandbox behavior before upgrades.', url: 'https://status.klaviyo.com/',
      lifecycle: /** @type {Lifecycle} */ (klaviyoRevisionLifecycle(providerApiVersions.klaviyo, now)) },
    { name: 'Cal.com', apiVersion: `v2 (${providerApiVersions.calBookings}, ${providerApiVersions.calBookingDetails}, ${providerApiVersions.calSlots}, ${providerApiVersions.calInvite})`,
      serviceState: 'manual', connectionState: 'manual', detail: 'Review endpoint-specific version requirements; a future version change requires booking contract tests.', url: 'https://status.cal.com/' },
    { name: 'Gmail', apiVersion: providerApiVersions.gmail, serviceState: gmail, connectionState: 'manual',
      detail: 'Official Gmail incident feed. Mailbox authorization can be checked without reading messages.', url: 'https://www.google.com/appsstatus/dashboard/' },
    { name: 'Google Cloud', apiVersion: 'Cloud Run / Pub/Sub', serviceState: cloud, connectionState: 'manual',
      detail: 'Official Cloud Run and Pub/Sub incident feed. Worker deployment and subscription delivery require separate verification.', url: 'https://status.cloud.google.com/' },
    { name: 'GitHub', apiVersion: 'REST / Actions', serviceState: github, connectionState: 'manual',
      detail: 'Official GitHub service status. Repository checks and approvals have their own exact evidence.', url: 'https://www.githubstatus.com/' },
  ];
  return { checkedAt: now.toISOString(), providers };
}

const present = value => typeof value === 'string' && value.trim() && value !== 'disabled';

/** Only allow fixed metadata endpoints. No message, booking, profile or submission bodies are read. */
export async function checkProviderAccount(name, settings, fetcher = fetch) {
  let url, headers, validate;
  if (name === 'Netlify') {
    if (!present(settings.token) || !/^[a-z\d][a-z\d.-]{0,127}$/i.test(settings.siteId ?? '')) return { state: 'unconfigured' };
    url = `https://api.netlify.com/api/v1/sites/${settings.siteId}/forms`;
    headers = { Authorization: `Bearer ${settings.token}` };
    validate = data => Array.isArray(data) && data.every(form => typeof form?.id === 'string');
  } else if (name === 'Klaviyo') {
    if (!present(settings.apiKey) || !/^[a-z\d_-]{1,64}$/i.test(settings.listId ?? '')) return { state: 'unconfigured' };
    url = `https://a.klaviyo.com/api/lists/${settings.listId}`;
    headers = { Authorization: `Klaviyo-API-Key ${settings.apiKey}`, Accept: 'application/vnd.api+json', revision: providerApiVersions.klaviyo };
    validate = data => data?.data?.id === settings.listId && data.data.type === 'list';
  } else if (name === 'Cal.com') {
    if (!present(settings.apiKey) || !/^[1-9]\d{0,15}$/.test(settings.eventTypeId ?? '')) return { state: 'unconfigured' };
    url = `https://api.cal.com/v2/event-types/${settings.eventTypeId}`;
    headers = { Authorization: `Bearer ${settings.apiKey}`, 'cal-api-version': providerApiVersions.calEventMetadata };
    validate = data => data?.status === 'success' && String(data.data?.id) === settings.eventTypeId;
  } else if (name === 'Gmail') {
    if (!present(settings.token) || !present(settings.mailbox)) return { state: 'unconfigured' };
    url = 'https://gmail.googleapis.com/gmail/v1/users/me/profile';
    headers = { Authorization: `Bearer ${settings.token}` };
    validate = data => typeof data?.emailAddress === 'string' && data.emailAddress.toLowerCase() === settings.mailbox.toLowerCase();
  } else return { state: 'manual' };
  try {
    const { data, deprecation } = await readJson(url, fetcher, headers);
    return { state: validate(data) ? 'verified' : 'unavailable', deprecation };
  } catch { return { state: 'unavailable' }; }
}

/** Stable, non-sensitive attention signals for the scheduled owner reminder.
 * @returns {{key:string,label:string,href:string,state:'warning'}[]}
 */
export function providerReviewSignals(report) {
  const items = [];
  for (const provider of report?.providers ?? []) {
    if (provider.serviceState === 'disrupted') items.push({ key: `provider:${provider.name}:disrupted`, label: `${provider.name} reports a service interruption`, href: '#provider-health', state: 'warning' });
    if (provider.serviceState === 'unknown') items.push({ key: `provider:${provider.name}:unknown`, label: `${provider.name} status could not be verified`, href: '#provider-health', state: 'warning' });
    if (provider.connectionState === 'unavailable') items.push({ key: `provider:${provider.name}:connection`, label: `${provider.name} account connectivity requires review`, href: '#provider-health', state: 'warning' });
    if (['review', 'deprecated', 'retired'].includes(provider.lifecycle?.state)) items.push({ key: `provider:${provider.name}:lifecycle:${provider.apiVersion}:${provider.lifecycle.state}`, label: `${provider.name} API revision ${provider.apiVersion} requires lifecycle review`, href: '#provider-health', state: 'warning' });
  }
  return items;
}
