import { createHash } from 'node:crypto';
import { crc32, inflateRawSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const ownerCloudRepository = 'dalayonwebsite-continuum/company-portfolio';
export const ownerCloudApprovalWorkflow = 'owner-cloud-update-approval.yml';
const workflowName = 'Owner Cloud Update Approval';
export const ownerCloudStatusBranch = 'cms-migration/cloud-owner-status';
export const ownerCloudStatusFilename = 'owner-cloud-update-status.json';
const artifactFilename = 'owner-cloud-approval-v1.json';
const artifactName = attempt => `dalayon-owner-cloud-approval-v1-${attempt}`;
const shaPattern = /^[a-f0-9]{40}$/;
const packagePattern = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const versionPattern = /^(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/;
const day = 24 * 60 * 60 * 1000;
const grantLifetime = 30 * day;
const cooldown = 3 * day;
const archiveMaximum = 128 * 1024;
const reportMaximum = 12 * 1024;
const monitored = new Set(['@tinacms/app', '@tinacms/graphql', '@tinacms/schema-tools', '@tinacms/search']);
const dependencyFields = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
const directDeclaration = /^[~^]?(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/;

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}
const validId = value => Number.isSafeInteger(value) && value > 0;
const isSha = value => typeof value === 'string' && shaPattern.test(value);
const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
const compare = (left, right) => left.split('.').map(Number).reduce((order, part, index) => order || part - Number(right.split('.')[index]), 0);
export const ownerCloudBlockedVersion = (name, to) => name === '@tinacms/graphql' && to === '4.2.0';

function exactTarget(target) {
  return isObject(target) && Object.keys(target).length === 3 && typeof target.name === 'string' &&
    target.name.length <= 214 && packagePattern.test(target.name) && typeof target.from === 'string' && versionPattern.test(target.from) &&
    typeof target.to === 'string' && versionPattern.test(target.to) && target.from.split('.')[0] === target.to.split('.')[0] && compare(target.to, target.from) > 0;
}
export function parseOwnerCloudTargets(text, approving = true) {
  let targets;
  try { if (typeof text === 'string' && text.length <= 5000) targets = JSON.parse(text); }
  catch { throw new Error('Enter a JSON array of exact package versions.'); }
  requireCondition(Array.isArray(targets) && targets.length >= 1 && targets.length <= 12 && targets.every(exactTarget) &&
    new Set(targets.map(target => target.name)).size === targets.length, 'Choose between one and twelve distinct exact compatible npm package versions.');
  if (approving) requireCondition(targets.every(target => !ownerCloudBlockedVersion(target.name, target.to)), 'The selected package version needs security review.');
  return targets.map(({ name, from, to }) => ({ name, from, to })).sort((a, b) => a.name.localeCompare(b.name));
}

async function readBounded(response, maximum) {
  requireCondition(response.ok && response.body && !(Number(response.headers.get('content-length')) > maximum), 'Required approval evidence is unavailable.');
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      requireCondition(length <= maximum, 'Approval evidence exceeds the supported size.');
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => undefined); }
  return Buffer.concat(chunks, length);
}

function signedStorageLocation(location) {
  try {
    const url = new URL(location);
    if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash) return undefined;
    const azure = /^productionresultssa\d{1,3}\.blob\.core\.windows\.net$/.test(url.hostname) &&
      url.pathname.startsWith('/actions-results/') && Boolean(url.searchParams.get('sig'));
    const github = ['pipelines.actions.githubusercontent.com', 'results-receiver.actions.githubusercontent.com'].includes(url.hostname) &&
      ['sig', 'signature', 'token', 'X-Amz-Signature'].some(parameter => Boolean(url.searchParams.get(parameter)));
    return azure || github ? url.href : undefined;
  } catch { return undefined; }
}

// One expected bounded JSON member, no filesystem extraction or candidate imports.
export function readOwnerCloudArtifactZip(data) {
  try {
    requireCondition(Buffer.isBuffer(data) && data.length >= 22 && data.length <= archiveMaximum, 'Invalid approval archive size.');
    const end = data.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    requireCondition(end >= 0 && end + 22 <= data.length && end + 22 + data.readUInt16LE(end + 20) === data.length &&
      data.readUInt16LE(end + 4) === 0 && data.readUInt16LE(end + 6) === 0 && data.readUInt16LE(end + 8) === 1 && data.readUInt16LE(end + 10) === 1, 'Invalid approval archive directory.');
    const central = data.readUInt32LE(end + 16);
    requireCondition(central >= 30 && central + 46 <= end && central + data.readUInt32LE(end + 12) === end && data.readUInt32LE(central) === 0x02014b50, 'Invalid approval archive member.');
    const flags = data.readUInt16LE(central + 8), method = data.readUInt16LE(central + 10), crc = data.readUInt32LE(central + 16);
    const compressed = data.readUInt32LE(central + 20), size = data.readUInt32LE(central + 24), nameLength = data.readUInt16LE(central + 28);
    const expectedName = Buffer.from(artifactFilename);
    requireCondition((flags & ~0x080e) === 0 && [0, 8].includes(method) && size >= 1 && size <= reportMaximum && compressed >= 1 &&
      data.readUInt16LE(central + 34) === 0 && data.readUInt32LE(central + 42) === 0 &&
      central + 46 + nameLength + data.readUInt16LE(central + 30) + data.readUInt16LE(central + 32) === end &&
      data.subarray(central + 46, central + 46 + nameLength).equals(expectedName), 'Unexpected approval archive contents.');
    requireCondition(data.readUInt32LE(0) === 0x04034b50 && data.readUInt16LE(6) === flags && data.readUInt16LE(8) === method, 'Inconsistent approval archive header.');
    const start = 30 + data.readUInt16LE(26) + data.readUInt16LE(28), finish = start + compressed;
    requireCondition(start <= central && finish <= central && data.subarray(30, 30 + data.readUInt16LE(26)).equals(expectedName), 'Invalid approval archive payload.');
    const localCrc = data.readUInt32LE(14), localCompressed = data.readUInt32LE(18), localSize = data.readUInt32LE(22);
    if (flags & 8) {
      requireCondition((!localCrc || localCrc === crc) && (!localCompressed || localCompressed === compressed) && (!localSize || localSize === size), 'Inconsistent approval archive descriptor.');
      const descriptor = central - finish;
      requireCondition(descriptor === 12 || descriptor === 16 && data.readUInt32LE(finish) === 0x08074b50, 'Invalid approval archive descriptor.');
      const fields = finish + (descriptor === 16 ? 4 : 0);
      requireCondition(data.readUInt32LE(fields) === crc && data.readUInt32LE(fields + 4) === compressed && data.readUInt32LE(fields + 8) === size, 'Inconsistent approval archive descriptor.');
    } else requireCondition(localCrc === crc && localCompressed === compressed && localSize === size && finish === central, 'Inconsistent approval archive member sizes.');
    const bytes = data.subarray(start, finish);
    const report = method === 8 ? inflateRawSync(bytes, { maxOutputLength: reportMaximum }) : bytes;
    requireCondition(report.length === size && crc32(report) === crc, 'Approval archive checksum failed.');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(report));
  } catch { throw new Error('The immutable approval archive is invalid.'); }
}

export function createOwnerCloudApprovalApi(token, fetcher = fetch) {
  const root = 'https://api.github.com/repos/' + ownerCloudRepository;
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'DALAYON-System-Updates',
    ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  const fetchGit = (path, redirect = 'error', fallback = false) => {
    requireCondition(typeof path === 'string' && (path === '' || path.startsWith('/')) && !path.includes('\\') && !path.includes('..'), 'Invalid approval repository path.');
    return fetcher(root + path, { headers: fallback ? Object.fromEntries(Object.entries(headers).filter(([key]) => key !== 'Authorization')) : headers,
      redirect, signal: AbortSignal.timeout(12_000) });
  };
  return {
    async request(path, { allowMissing = false } = {}) {
      let response = await fetchGit(path);
      if (token && [401, 403, 404].includes(response.status)) {
        await response.body?.cancel().catch(() => undefined);
        response = await fetchGit(path, 'error', true);
      }
      if (allowMissing && response.status === 404) return null;
      requireCondition(response.ok, 'Owner approval repository evidence unavailable (HTTP ' + response.status + ').');
      return JSON.parse((await readBounded(response, 4 * 1024 * 1024)).toString('utf8'));
    },
    async downloadArtifact(artifact) {
      requireCondition(validId(artifact?.id) && typeof artifact.digest === 'string' && /^sha256:[a-f\d]{64}$/i.test(artifact.digest) &&
        artifact.expired === false && validId(artifact.size_in_bytes) && artifact.size_in_bytes <= archiveMaximum, 'The immutable approval artifact is missing or invalid.');
      const path = '/actions/artifacts/' + artifact.id + '/zip';
      let response = await fetchGit(path, 'manual');
      if (token && [401, 403, 404].includes(response.status)) {
        await response.body?.cancel().catch(() => undefined);
        response = await fetchGit(path, 'manual', true);
      }
      const location = response.status === 302 && signedStorageLocation(response.headers.get('location'));
      await response.body?.cancel().catch(() => undefined);
      requireCondition(location, 'Unable to confirm the immutable approval archive location.');
      const archive = await readBounded(await fetcher(location, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(12_000) }), archiveMaximum);
      requireCondition(archive.length === artifact.size_in_bytes && createHash('sha256').update(archive).digest('hex') === artifact.digest.slice(7).toLowerCase(), 'The immutable approval archive hash does not match.');
      return readOwnerCloudArtifactZip(archive);
    },
  };
}

function verifyOwner(actors, repository) {
  const owner = repository?.owner;
  requireCondition(repository?.full_name === ownerCloudRepository && owner?.type === 'User' && validId(owner.id) && owner.login === ownerCloudRepository.split('/')[0] &&
    actors.every(actor => actor?.type === 'User' && actor.login === owner.login && actor.id === owner.id),
    'Only the verified DALAYON repository owner may authorize cloud updates.');
}

function verifyRun(run, workflowId) {
  requireCondition(run && validId(run.id) && validId(run.run_attempt) && run.workflow_id === workflowId && run.event === 'workflow_dispatch' &&
    run.head_branch === 'main' && isSha(run.head_sha) && run.head_repository?.full_name === ownerCloudRepository &&
    run.repository?.full_name === ownerCloudRepository && typeof run.path === 'string' &&
    /^\.github\/workflows\/owner-cloud-update-approval\.yml(?:@refs\/heads\/main)?$/.test(run.path), 'The owner approval workflow identity could not be verified.');
}

function timestamp(value) {
  const ms = Date.parse(value ?? '');
  requireCondition(Number.isFinite(ms), 'Approval workflow timing is unverified.');
  return ms;
}

function validateReceipt(record, run, now) {
  const created = timestamp(run.created_at);
  requireCondition(isObject(record) && Object.keys(record).sort().join(',') === 'actor,approvedAt,expiresAt,mainSha,operation,runAttempt,runId,targets,version' &&
    record.version === 1 && ['approve', 'cancel'].includes(record.operation) && record.mainSha === run.head_sha &&
    record.runId === run.id && record.runAttempt === run.run_attempt && record.actor === run.actor?.login &&
    record.approvedAt === created && record.expiresAt === created + grantLifetime && created <= now + 5 * 60_000 &&
    (run.display_title || run.name) === `Owner cloud update ${record.operation}`, 'The approval receipt does not match its exact administrator workflow run.');
  const targets = parseOwnerCloudTargets(JSON.stringify(record.targets?.map(({ name, from, to }) => ({ name, from, to }))), record.operation === 'approve');
  requireCondition(targets.length === record.targets.length && record.targets.every((target, index) => {
    const exact = targets[index];
    return target.name === exact.name && target.from === exact.from && target.to === exact.to &&
      (record.operation === 'cancel' ? Object.keys(target).length === 3 : Object.keys(target).length === 5 && ['direct', 'transitive'].includes(target.kind) &&
        Number.isSafeInteger(target.eligibleAt) && target.eligibleAt >= 0 && target.eligibleAt <= created + cooldown + 5 * 60_000 &&
        (target.kind === 'direct' || monitored.has(target.name)));
  }), 'The recorded owner-approved package scope is invalid.');
  return { ...record, id: `${record.runId}-${record.runAttempt}` };
}

async function completeRunList(api, now) {
  const cutoff = new Date(now - grantLifetime - day).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const query = '?event=workflow_dispatch&branch=main&created=' + encodeURIComponent('>=' + cutoff) + '&per_page=100';
  const endpoint = '/actions/workflows/' + ownerCloudApprovalWorkflow + '/runs' + query;
  const first = await api.request(endpoint + '&page=1');
  requireCondition(Number.isSafeInteger(first?.total_count) && first.total_count >= 0 && first.total_count <= 200 && Array.isArray(first.workflow_runs), 'Too many or incomplete owner approval records to verify safely.');
  const runs = first.workflow_runs;
  if (first.total_count > 100) {
    const second = await api.request(endpoint + '&page=2');
    requireCondition(second?.total_count === first.total_count && Array.isArray(second.workflow_runs), 'Owner approval history changed during verification.');
    runs.push(...second.workflow_runs);
  }
  requireCondition(runs.length === first.total_count && new Set(runs.map(run => run?.id)).size === runs.length, 'Incomplete owner approval run history.');
  return runs;
}

/** The runner must use only these independent, verified grants, never its status branch. */
export async function loadCloudApprovals(api, { now = Date.now() } = {}) {
  const [workflow, repository] = await Promise.all([api.request('/actions/workflows/' + ownerCloudApprovalWorkflow), api.request('')]);
  requireCondition(workflow?.name === workflowName && workflow.path === '.github/workflows/' + ownerCloudApprovalWorkflow && validId(workflow.id), 'The trusted owner approval workflow is unavailable.');
  verifyOwner([], repository);
  const runs = await completeRunList(api, now);
  const history = [];
  const cancellationBarriers = [];
  const before = (a, b) => a.approvedAt - b.approvedAt || a.runId - b.runId;
  for (const run of runs) {
    verifyRun(run, workflow.id);
    const created = timestamp(run.created_at);
    if (created + grantLifetime <= now) continue;
    if (run.actor?.login !== repository.owner.login || run.triggering_actor?.login !== repository.owner.login) continue;
    verifyOwner([run.actor, run.triggering_actor], repository);
    requireCondition(run.status === 'completed', 'An owner approval or cancellation is still being recorded.');
    if (run.conclusion !== 'success') {
      // A failed cancellation has no trusted target list. Hold existing grants
      // until a later explicit owner approval, rather than assuming consent.
      if ((run.display_title || run.name) !== 'Owner cloud update approve') cancellationBarriers.push({ approvedAt: created, runId: run.id });
      continue;
    }
    const attempt = await api.request('/actions/runs/' + run.id + '/attempts/' + run.run_attempt);
    verifyRun(attempt, workflow.id);
    requireCondition(attempt.id === run.id && attempt.run_attempt === run.run_attempt && attempt.head_sha === run.head_sha &&
      attempt.created_at === run.created_at && attempt.status === 'completed' && attempt.conclusion === 'success', 'The successful approval attempt changed.');
    verifyOwner([attempt.actor, attempt.triggering_actor], repository);
    const listing = await api.request('/actions/runs/' + run.id + '/artifacts?per_page=100');
    requireCondition(Array.isArray(listing?.artifacts) && listing.total_count === listing.artifacts.length && listing.total_count <= 100, 'Owner approval artifacts are incomplete.');
    const matches = listing.artifacts.filter(artifact => artifact.name === artifactName(run.run_attempt));
    requireCondition(matches.length === 1 && (!matches[0].workflow_run || matches[0].workflow_run.id === run.id && matches[0].workflow_run.head_sha === run.head_sha), 'The exact successful approval attempt has no immutable receipt.');
    history.push(validateReceipt(await api.downloadArtifact(matches[0]), attempt, now));
  }
  // Re-read before returning: newly queued revocations must block any write.
  const after = await completeRunList(api, now);
  const identity = list => list.map(({ id, run_attempt, status, conclusion }) => [id, run_attempt, status, conclusion]).sort((a, b) => a[0] - b[0]);
  requireCondition(JSON.stringify(identity(after)) === JSON.stringify(identity(runs)), 'Owner approval history changed during verification.');
  const entries = [];
  for (const event of history.sort(before)) {
    if (event.operation === 'cancel') {
      for (const previous of entries) if (previous.status === 'approved' && event.targets.some(target => previous.targets.some(item => target.name === item.name && target.from === item.from && target.to === item.to))) {
        previous.status = 'cancelled';
        previous.cancelRunId = event.runId;
      }
    } else {
      for (const previous of entries) if (previous.status === 'approved' && event.targets.some(target => previous.targets.some(item => target.name === item.name))) previous.status = 'superseded';
      entries.push({ ...event, status: 'approved' });
    }
  }
  for (const grant of entries) if (grant.status === 'approved' && cancellationBarriers.some(barrier => before(grant, barrier) < 0)) grant.status = 'blocked';
  return { active: entries.filter(entry => entry.status === 'approved'), history: entries };
}

async function readRegistry(name) {
  const response = await fetch('https://registry.npmjs.org/' + encodeURIComponent(name), {
    redirect: 'error', headers: { Accept: 'application/json', 'User-Agent': 'DALAYON-System-Updates' }, signal: AbortSignal.timeout(25_000),
  });
  return JSON.parse((await readBounded(response, 32 * 1024 * 1024)).toString('utf8'));
}

export async function verifyApprovalTargets(targets, manifest, lock, { now = Date.now(), registry = readRegistry } = {}) {
  requireCondition(lock?.lockfileVersion === 3 && isObject(lock.packages) && isObject(lock.packages['']), 'The exact current lockfile is unavailable.');
  return Promise.all(targets.map(async target => {
    const declarations = dependencyFields.flatMap(field => manifest[field]?.[target.name] === undefined ? [] : [manifest[field][target.name]]);
    const direct = declarations.length === 1 && typeof declarations[0] === 'string' && directDeclaration.test(declarations[0]);
    requireCondition((direct || declarations.length === 0 && monitored.has(target.name)) &&
      lock.packages['node_modules/' + target.name]?.version === target.from && !ownerCloudBlockedVersion(target.name, target.to),
      'The exact installed package or routine update path changed: ' + target.name + '.');
    const copies = Object.entries(lock.packages).filter(([path]) => path === 'node_modules/' + target.name || path.endsWith('/node_modules/' + target.name));
    requireCondition(copies.length && copies.every(([, entry]) => entry.version === target.from), 'The installed package versions require individual review: ' + target.name + '.');
    const packument = await registry(target.name);
    const release = packument?.versions?.[target.to];
    const published = timestamp(packument?.time?.[target.to]);
    requireCondition(packument?.name === target.name && packument['dist-tags']?.latest === target.to && release?.name === target.name &&
      release.version === target.to && !release.deprecated && /^sha512-[A-Za-z0-9+/]{86}==$/.test(release.dist?.integrity ?? '') &&
      typeof release.dist?.tarball === 'string' && release.dist.tarball.startsWith('https://registry.npmjs.org/') && published <= now + 5 * 60_000,
      'The exact official stable release or publication timing is not verified: ' + target.name + '.');
    return { ...target, kind: direct ? 'direct' : 'transitive', eligibleAt: published + cooldown };
  }));
}

export async function registerOwnerCloudApproval(env = process.env, options = {}) {
  const api = options.api ?? createOwnerCloudApprovalApi(env.GH_TOKEN);
  const operation = env.OWNER_CLOUD_OPERATION;
  const now = options.now ?? Date.now();
  requireCondition(['approve', 'cancel'].includes(operation) && env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REF === 'refs/heads/main' &&
    env.GITHUB_REPOSITORY === ownerCloudRepository && isSha(env.GITHUB_SHA) && (operation === 'cancel' || env.EXPECTED_MAIN_SHA === env.GITHUB_SHA),
    'Dispatch the exact owner-approved target from current DALAYON main.');
  const runId = Number(env.GITHUB_RUN_ID), runAttempt = Number(env.GITHUB_RUN_ATTEMPT);
  requireCondition(validId(runId) && validId(runAttempt), 'Invalid owner approval workflow identity.');
  const targets = parseOwnerCloudTargets(env.OWNER_CLOUD_TARGETS, operation === 'approve');
  const [workflow, repository, run, main] = await Promise.all([api.request('/actions/workflows/' + ownerCloudApprovalWorkflow), api.request(''),
    api.request('/actions/runs/' + runId + '/attempts/' + runAttempt), api.request('/git/ref/heads/main')]);
  requireCondition(workflow?.name === workflowName && workflow.path === '.github/workflows/' + ownerCloudApprovalWorkflow && validId(workflow.id), 'The trusted owner approval workflow is unavailable.');
  verifyRun(run, workflow.id);
  requireCondition(run.id === runId && run.run_attempt === runAttempt && run.head_sha === env.GITHUB_SHA && run.actor?.login === env.GITHUB_ACTOR &&
    run.triggering_actor?.login === env.GITHUB_TRIGGERING_ACTOR && (run.display_title || run.name) === `Owner cloud update ${operation}` &&
    (operation === 'cancel' || main?.object?.sha === env.GITHUB_SHA), 'The current exact owner approval workflow changed.');
  verifyOwner([run.actor, run.triggering_actor], repository);
  const approvedAt = timestamp(run.created_at);
  requireCondition(approvedAt <= now + 5 * 60_000 && approvedAt + grantLifetime > now, 'The owner authorization workflow expired.');
  const verified = operation === 'cancel' ? targets : await verifyApprovalTargets(targets,
    options.manifest ?? JSON.parse(readFileSync('package.json', 'utf8')), options.lock ?? JSON.parse(readFileSync('package-lock.json', 'utf8')), { now: approvedAt, registry: options.registry });
  if (operation === 'approve') requireCondition((await api.request('/git/ref/heads/main'))?.object?.sha === env.GITHUB_SHA, 'Main changed before recording authorization.');
  return { version: 1, operation, actor: env.GITHUB_ACTOR, mainSha: env.GITHUB_SHA, runId, runAttempt, approvedAt,
    expiresAt: approvedAt + grantLifetime, targets: verified };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const record = await registerOwnerCloudApproval();
  requireCondition(process.argv.length === 3, 'Provide the immutable receipt output path.');
  writeFileSync(process.argv[2], JSON.stringify(record) + '\n');
  console.log(`Recorded exact owner ${record.operation} for ${record.targets.length} package(s). No dependency or publishing change was made.`);
}
