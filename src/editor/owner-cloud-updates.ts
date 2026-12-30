import { Buffer } from 'node:buffer';
import { createOwnerCloudApprovalApi, loadCloudApprovals, ownerCloudRepository, ownerCloudStatusBranch, ownerCloudStatusFilename } from '../../scripts/cloud-update-approvals.mjs';
import { systemUpdateActionsToken } from './system-update-actions';

export type OwnerCloudUpdateStatus = 'approved' | 'waiting' | 'testing' | 'staging' | 'ready' | 'applied' | 'blocked' | 'cancelled';
export const ownerCloudPhases = ['queued', 'cooldown', 'preparing', 'candidate-tests', 'staging', 'release-checks', 'applying', 'post-release', 'applied', 'already-installed', 'blocked', 'cancelled'] as const;
export type OwnerCloudPhase = typeof ownerCloudPhases[number];
export type OwnerCloudUpdate = {
  grantId: string; name: string; from: string; to: string; status: OwnerCloudUpdateStatus; phase: OwnerCloudPhase;
  message?: string; runUrl?: string; eligibleAt?: string; updatedAt?: string; lastPhase?: OwnerCloudPhase; cancellable?: false;
};
export type OwnerCloudEvent = {
  id: string; grantId: string; phase: OwnerCloudPhase; updatedAt?: string; runUrl?: string; message?: string; lastPhase?: OwnerCloudPhase;
};
export type OwnerCloudEmail = {
  id: string; grantId: string; kind: 'started' | 'applying' | 'applied' | 'blocked'; phase: OwnerCloudPhase; updatedAt: string;
  status: 'not-configured' | 'pending' | 'processing' | 'sent' | 'rejected' | 'unknown'; message?: string;
};
export type OwnerCloudUpdates = { state: 'available' | 'unavailable'; approvals: OwnerCloudUpdate[]; events: OwnerCloudEvent[]; notifications: OwnerCloudEmail[] };

type Target = { name: string; from: string; to: string; eligibleAt: number };
type Grant = { id: string; runId: number; runAttempt: number; approvedAt: number; status: string; targets: Target[]; cancelRunId?: number };
type Marker = Record<string, unknown>;
const root = `https://github.com/${ownerCloudRepository}/actions/runs/`;
const runnerStatuses = new Set<OwnerCloudUpdateStatus>(['approved', 'waiting', 'testing', 'staging', 'ready', 'applied', 'blocked']);

function object(value: unknown): Marker {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Marker : {};
}

function markerRunUrl(value: unknown) {
  return typeof value === 'string' && value.startsWith(root) && /^[1-9]\d*$/.test(value.slice(root.length)) ? value : undefined;
}

function phase(value: unknown): OwnerCloudPhase | undefined {
  return typeof value === 'string' && (ownerCloudPhases as readonly string[]).includes(value) ? value as OwnerCloudPhase : undefined;
}

function statusPhase(status: OwnerCloudUpdateStatus, marker: Marker): OwnerCloudPhase {
  const compatible: Record<OwnerCloudUpdateStatus, OwnerCloudPhase[]> = {
    approved: ['queued'], waiting: ['cooldown'], testing: ['preparing', 'candidate-tests', 'post-release'], staging: ['staging'],
    ready: ['release-checks', 'applying'], applied: ['applied', 'already-installed'], blocked: ['blocked'], cancelled: ['cancelled'],
  };
  const reported = phase(marker.phase);
  if (reported && compatible[status].includes(reported)) return reported;
  if (status === 'testing' && marker.cancellable === false) return 'post-release';
  if (status === 'ready' && marker.cancellable === false) return 'applying';
  if (status === 'applied' && marker.message === 'The owner-approved versions are already installed in current main. No duplicate release was created.') return 'already-installed';
  return compatible[status][0];
}

function markerMessage(value: unknown) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 280) : undefined;
}

function markerTime(value: unknown, grant: Grant, now: number) {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(time) && time >= grant.approvedAt - 5 * 60_000 && time <= now + 5 * 60_000 ? new Date(time).toISOString() : undefined;
}

function readStatusFile(value: unknown): { entries: Marker[]; events: Marker[]; notifications: Marker[] } {
  if (value === null) return { entries: [], events: [], notifications: [] };
  const file = object(value);
  if (file.type !== 'file' || file.encoding !== 'base64' || typeof file.size !== 'number' || file.size <= 0 || file.size > 375_000 ||
      typeof file.content !== 'string' || file.content.length > 500_000) throw new Error('Invalid cloud update status file.');
  const decoded = Buffer.from(file.content, 'base64');
  if (decoded.length !== file.size) throw new Error('Incomplete cloud update status file.');
  const status = object(JSON.parse(decoded.toString('utf8')));
  if (status.version !== 1 || !Array.isArray(status.entries) || status.entries.length > 250) throw new Error('Invalid cloud update status records.');
  const optionalList = (items: unknown) => {
    if (items === undefined) return [];
    if (!Array.isArray(items) || items.length > 250) throw new Error('Invalid cloud activity records.');
    return items.map(object);
  };
  return { entries: status.entries.map(object), events: optionalList(status.events), notifications: optionalList(status.notifications) };
}

function describe(grant: Grant, target: Target, markers: Marker[], now: number): OwnerCloudUpdate {
  const { name, from, to } = target;
  const grantId = grant.id;
  const eligibleAt = new Date(target.eligibleAt).toISOString();
  const runUrl = root + (grant.cancelRunId ?? grant.runId);
  if (grant.status === 'cancelled') return { grantId, name, from, to, eligibleAt, runUrl, status: 'cancelled', phase: 'cancelled', message: 'The owner cancelled the approval.' };
  if (grant.status === 'superseded') return { grantId, name, from, to, eligibleAt, runUrl, status: 'cancelled', phase: 'cancelled', message: 'A newer owner approval replaced this request.' };
  if (grant.status !== 'approved') return { grantId, name, from, to, eligibleAt, runUrl, status: 'blocked', phase: 'blocked', message: 'An owner approval or cancellation needs review.' };
  // The status branch is only for display. Its contents cannot create, extend,
  // replace or cancel an authorization, even if a branch writer changes them.
  const matches = markers.filter(entry => entry.grantId === grant.id && entry.runId === grant.runId && entry.runAttempt === grant.runAttempt &&
    entry.name === name && entry.from === from && entry.to === to);
  const marker = matches.length === 1 ? matches[0] : undefined;
  if (marker && runnerStatuses.has(marker.status as OwnerCloudUpdateStatus)) {
    const status = marker.status as OwnerCloudUpdateStatus;
    return { grantId, name, from, to, eligibleAt, runUrl: markerRunUrl(marker.runUrl) ?? runUrl, status, phase: statusPhase(status, marker), message: markerMessage(marker.message),
      updatedAt: markerTime(marker.updatedAt, grant, now), lastPhase: phase(marker.lastPhase),
      ...(marker.cancellable === false ? { cancellable: false as const } : {}) };
  }
  return { grantId, name, from, to, eligibleAt, runUrl, status: target.eligibleAt > now ? 'waiting' : 'approved', phase: target.eligibleAt > now ? 'cooldown' : 'queued',
    message: target.eligibleAt > now ? 'Approved. Cloud checks will start after the release waiting period.' : 'Approved and waiting for cloud checks.' };
}

function matchingGrant(marker: Marker, grants: Grant[]) {
  return grants.find(grant => grant.id === marker.grantId && grant.runId === marker.runId && grant.runAttempt === marker.runAttempt);
}

function markerId(value: unknown) {
  return typeof value === 'string' && /^[a-z0-9._:-]{1,200}$/i.test(value) ? value : undefined;
}

/** Status entries are display-only evidence matched to exact owner receipts. */
export function ownerCloudDisplay(grants: Grant[], report: { entries: Marker[]; events: Marker[]; notifications: Marker[] }, now: number): OwnerCloudUpdates {
  const approvals = grants.slice().reverse().flatMap(grant => grant.targets.map(target => describe(grant, target, report.entries, now)));
  const events = new Map<string, OwnerCloudEvent>();
  for (const marker of report.events) {
    const grant = matchingGrant(marker, grants);
    const id = markerId(marker.id);
    const reportedPhase = phase(marker.phase);
    const updatedAt = grant && markerTime(marker.updatedAt, grant, now);
    const runUrl = markerRunUrl(marker.runUrl);
    if (!grant || !id || !reportedPhase || !updatedAt || !runUrl || events.has(id)) continue;
    events.set(id, { id, grantId: grant.id, phase: reportedPhase, updatedAt, runUrl, message: markerMessage(marker.message), lastPhase: phase(marker.lastPhase) });
  }
  const notifications = new Map<string, OwnerCloudEmail>();
  const kinds = ['started', 'applying', 'applied', 'blocked'] as const;
  const deliveryStatuses = ['not-configured', 'pending', 'processing', 'sent', 'rejected', 'unknown'] as const;
  for (const marker of report.notifications) {
    const grant = matchingGrant(marker, grants);
    const id = markerId(marker.id);
    const reportedPhase = phase(marker.phase);
    const updatedAt = grant && markerTime(marker.updatedAt, grant, now);
    const kind = kinds.find(value => value === marker.kind);
    const status = deliveryStatuses.find(value => value === marker.status);
    if (!grant || !id || !reportedPhase || !updatedAt || !kind || !status || notifications.has(id)) continue;
    notifications.set(id, { id, grantId: grant.id, phase: reportedPhase, updatedAt, kind, status, message: markerMessage(marker.message) });
  }
  return { state: 'available', approvals, events: [...events.values()], notifications: [...notifications.values()] };
}

export async function loadOwnerCloudUpdates(fetcher: typeof fetch = fetch, environment = fetcher === fetch ? process.env : {}): Promise<OwnerCloudUpdates> {
  const unavailable: OwnerCloudUpdates = { state: 'unavailable', approvals: [], events: [], notifications: [] };
  const token = systemUpdateActionsToken(environment);
  if (!token) return unavailable;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    const api = createOwnerCloudApprovalApi(token, fetcher);
    const now = Date.now();
    const report = await Promise.race([
      Promise.all([loadCloudApprovals(api, { now }), api.request(`/contents/${ownerCloudStatusFilename}?ref=${encodeURIComponent(ownerCloudStatusBranch)}`, { allowMissing: true })]),
      new Promise<undefined>(resolve => { deadline = setTimeout(() => resolve(undefined), 14_000); }),
    ]);
    if (!report) return unavailable;
    const [receipt, file] = report;
    return ownerCloudDisplay(receipt.history as Grant[], readStatusFile(file), now);
  } catch { return unavailable; }
  finally { if (deadline) clearTimeout(deadline); }
}
