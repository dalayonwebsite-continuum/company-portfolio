import { Buffer } from 'node:buffer';
import { createOwnerCloudApprovalApi, loadCloudApprovals, ownerCloudRepository, ownerCloudStatusBranch, ownerCloudStatusFilename } from '../../scripts/cloud-update-approvals.mjs';
import { systemUpdateActionsToken } from './system-update-actions';

export type OwnerCloudUpdateStatus = 'approved' | 'waiting' | 'testing' | 'staging' | 'ready' | 'applied' | 'blocked' | 'cancelled';
export type OwnerCloudUpdate = {
  name: string; from: string; to: string; status: OwnerCloudUpdateStatus;
  message?: string; runUrl?: string; eligibleAt?: string; cancellable?: false;
};
export type OwnerCloudUpdates = { state: 'available' | 'unavailable'; approvals: OwnerCloudUpdate[] };

type Target = { name: string; from: string; to: string; eligibleAt: number };
type Grant = { id: string; runId: number; runAttempt: number; status: string; targets: Target[]; cancelRunId?: number };
type Marker = Record<string, unknown>;
const root = `https://github.com/${ownerCloudRepository}/actions/runs/`;
const runnerStatuses = new Set<OwnerCloudUpdateStatus>(['approved', 'waiting', 'testing', 'staging', 'ready', 'applied', 'blocked']);

function object(value: unknown): Marker {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Marker : {};
}

function markerRunUrl(value: unknown) {
  return typeof value === 'string' && value.startsWith(root) && /^[1-9]\d*$/.test(value.slice(root.length)) ? value : undefined;
}

function readStatusFile(value: unknown): Marker[] {
  if (value === null) return [];
  const file = object(value);
  if (file.type !== 'file' || file.encoding !== 'base64' || typeof file.size !== 'number' || file.size <= 0 || file.size > 200_000 ||
      typeof file.content !== 'string' || file.content.length > 300_000) throw new Error('Invalid cloud update status file.');
  const decoded = Buffer.from(file.content, 'base64');
  if (decoded.length !== file.size) throw new Error('Incomplete cloud update status file.');
  const status = object(JSON.parse(decoded.toString('utf8')));
  if (status.version !== 1 || !Array.isArray(status.entries) || status.entries.length > 250) throw new Error('Invalid cloud update status records.');
  return status.entries.map(object);
}

function describe(grant: Grant, target: Target, markers: Marker[], now: number): OwnerCloudUpdate {
  const { name, from, to } = target;
  const eligibleAt = new Date(target.eligibleAt).toISOString();
  const runUrl = root + (grant.cancelRunId ?? grant.runId);
  if (grant.status === 'cancelled') return { name, from, to, eligibleAt, runUrl, status: 'cancelled', message: 'The owner cancelled the approval.' };
  if (grant.status === 'superseded') return { name, from, to, eligibleAt, runUrl, status: 'cancelled', message: 'A newer owner approval replaced this request.' };
  if (grant.status !== 'approved') return { name, from, to, eligibleAt, runUrl, status: 'blocked', message: 'An owner approval or cancellation needs review.' };
  // The status branch is only for display. Its contents cannot create, extend,
  // replace or cancel an authorization, even if a branch writer changes them.
  const matches = markers.filter(entry => entry.grantId === grant.id && entry.runId === grant.runId && entry.runAttempt === grant.runAttempt &&
    entry.name === name && entry.from === from && entry.to === to);
  const marker = matches.length === 1 ? matches[0] : undefined;
  if (marker && runnerStatuses.has(marker.status as OwnerCloudUpdateStatus)) {
    const message = typeof marker.message === 'string' ? marker.message.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 280) : undefined;
    return { name, from, to, eligibleAt, runUrl: markerRunUrl(marker.runUrl) ?? runUrl, status: marker.status as OwnerCloudUpdateStatus, message,
      ...(marker.cancellable === false ? { cancellable: false as const } : {}) };
  }
  return { name, from, to, eligibleAt, runUrl, status: target.eligibleAt > now ? 'waiting' : 'approved',
    message: target.eligibleAt > now ? 'Approved. Cloud checks will start after the release waiting period.' : 'Approved and waiting for cloud checks.' };
}

export async function loadOwnerCloudUpdates(fetcher: typeof fetch = fetch, environment = fetcher === fetch ? process.env : {}): Promise<OwnerCloudUpdates> {
  const unavailable: OwnerCloudUpdates = { state: 'unavailable', approvals: [] };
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
    const markers = readStatusFile(file);
    return { state: 'available', approvals: (receipt.history as Grant[]).slice().reverse().flatMap(grant => grant.targets.map(target => describe(grant, target, markers, now))) };
  } catch { return unavailable; }
  finally { if (deadline) clearTimeout(deadline); }
}
