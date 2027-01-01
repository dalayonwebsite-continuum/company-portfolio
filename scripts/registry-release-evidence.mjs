const stableOrPrerelease = /^\d{1,9}\.\d{1,9}\.\d{1,9}(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const packageName = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const integrity = /^sha512-[A-Za-z0-9+/]{86}==$/;

// Only idempotent official evidence reads are retryable. A rejected package,
// failed compatibility job, or uncertain mutation must never be retried here.
export async function retryEvidenceRead(fetcher, url, options = {}, wait = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  const { timeoutMs, ...request } = options;
  const fetchOnce = () => fetcher(url, { ...request, ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}) });
  if (options.method && options.method !== 'GET') return fetchOnce();
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetchOnce();
      if (attempt >= 2 || ![429, 502, 503, 504].includes(response.status)) return response;
      const header = response.headers?.get('retry-after');
      const retryAfter = header && !/^\d+$/.test(header) ? Math.max(0, (Date.parse(header) - Date.now()) / 1000) : Number(header);
      if (Number.isFinite(retryAfter) && retryAfter > 30) return response;
      await response.body?.cancel().catch(() => undefined);
      await wait(Math.max(1000 * (attempt + 1), Number.isFinite(retryAfter) ? retryAfter * 1000 : 0));
    } catch (error) {
      if (attempt >= 2 || !['TypeError', 'TimeoutError'].includes(error?.name)) throw error;
      await wait(1000 * (attempt + 1));
    }
  }
}

export async function readOfficialRegistryRelease(name, version, fetcher = fetch) {
  if (!packageName.test(name) || !stableOrPrerelease.test(version)) throw new Error('Invalid official registry package or version.');
  const response = await retryEvidenceRead(fetcher, `https://registry.npmjs.org/${encodeURIComponent(name)}/${encodeURIComponent(version)}`, {
    redirect: 'error', headers: { Accept: 'application/json', 'User-Agent': 'DALAYON-System-Updates' }, timeoutMs: 15000,
  });
  if (!response.ok) throw new Error(`Could not verify official registry release ${name}@${version} (HTTP ${response.status}).`);
  const maximum = 2 * 1024 * 1024;
  const reader = response.body?.getReader();
  if (!reader || Number(response.headers.get('content-length')) > maximum) throw new Error('Official release evidence exceeds the supported size.');
  let length = 0;
  const chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maximum) throw new Error('Official release evidence exceeds the supported size.');
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => undefined); }
  return JSON.parse(Buffer.concat(chunks, length).toString('utf8'));
}

function lockIdentity(path, entry) {
  const name = entry.name ?? path.split('node_modules/').at(-1);
  if (!packageName.test(name) || !stableOrPrerelease.test(entry.version)) throw new Error(`Unsupported registry artifact identity: ${path}.`);
  return `${name}@${entry.version}`;
}

// Confirm the resolved package identity and immutability across all direct
// and transitive changes, including relocated copies and npm aliases.
export async function verifyRoutineRegistryArtifacts(baseLock, proposedLock, readRelease = readOfficialRegistryRelease) {
  const baseline = new Map();
  for (const [path, entry] of Object.entries(baseLock.packages)) {
    if (path) baseline.set(lockIdentity(path, entry), entry);
  }
  const changed = new Map();
  for (const [path, entry] of Object.entries(proposedLock.packages)) {
    if (!path) continue;
    const identity = lockIdentity(path, entry);
    const prior = baseline.get(identity) ?? changed.get(identity)?.entry;
    if (prior) {
      if (prior.resolved !== entry.resolved || prior.integrity !== entry.integrity) throw new Error(`Unchanged registry version has a different package artifact: ${identity}.`);
      continue;
    }
    changed.set(identity, { name: entry.name ?? path.split('node_modules/').at(-1), entry });
  }
  if (changed.size > 250) throw new Error('Too many changed registry artifacts for automatic verification. Review a smaller candidate.');
  const candidates = [...changed.values()];
  for (let start = 0; start < candidates.length; start += 5) {
    await Promise.all(candidates.slice(start, start + 5).map(async ({ name, entry }) => {
      const release = await readRelease(name, entry.version);
      if (release?.name !== name || release.version !== entry.version || release.dist?.tarball !== entry.resolved ||
          !integrity.test(release.dist?.integrity ?? '') || release.dist.integrity !== entry.integrity) {
        throw new Error(`Candidate package artifact differs from the official registry: ${name}@${entry.version}.`);
      }
    }));
  }
  return changed.size;
}
