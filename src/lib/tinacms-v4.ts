// TinaCMS v4 is expected to use the new scoped core package. Watch the current
// name as well in case the maintainers publish a stable v4 under either name.
export const tinaV4CorePackages = ['tinacms', '@tinacms/tinacms'] as const;
export type TinaV4CorePackage = typeof tinaV4CorePackages[number];

export type V4RegistryResult = { state: 'ok'; data: unknown } | { state: 'missing' | 'unavailable' };
export type V4Release = { name: TinaV4CorePackage; version: string; url: string };
export type V4PackageCheck = {
  name: TinaV4CorePackage;
  installed: string[];
  state: 'missing' | 'older' | 'prerelease' | 'available' | 'unknown';
  latest?: string;
  releaseUrl?: string;
};
export type V4ReleaseStatus = {
  state: 'not-released' | 'prerelease' | 'available' | 'installed' | 'unknown';
  releases: V4Release[];
  packages: V4PackageCheck[];
  checkedAt: string;
};

const stablePattern = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const v4PreviewPattern = /^4\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})-[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*$/;

export function isTinaV4Stable(value: unknown): value is `4.${number}.${number}` {
  return typeof value === 'string' && value.startsWith('4.') && stablePattern.test(value);
}

export function tinaV4RegistryUrl(name: TinaV4CorePackage) {
  return `https://registry.npmjs.org/${encodeURIComponent(name)}/latest`;
}

export function evaluateTinaV4ReleaseStatus(
  results: Record<TinaV4CorePackage, V4RegistryResult>,
  installed: Record<string, string[]> = {},
  checkedAt = new Date().toISOString(),
): V4ReleaseStatus {
  const releases: V4Release[] = [];
  const packages = tinaV4CorePackages.map((name): V4PackageCheck => {
    const locked = installed[name] ?? [];
    const result = results[name];
    if (result.state !== 'ok') {
      return { name, installed: locked, state: result.state === 'missing' ? 'missing' : 'unknown' };
    }
    const metadata = result.data as { name?: unknown; version?: unknown } | null;
    const latest = metadata?.name === name && typeof metadata.version === 'string' && metadata.version.length <= 80
      ? metadata.version : undefined;
    if (isTinaV4Stable(latest)) {
      const releaseUrl = `https://www.npmjs.com/package/${name}/v/${latest}`;
      releases.push({ name, version: latest, url: releaseUrl });
      return { name, installed: locked, latest, state: 'available', releaseUrl };
    }
    if (latest && v4PreviewPattern.test(latest)) return { name, installed: locked, latest, state: 'prerelease' };
    if (latest && stablePattern.test(latest) && Number(latest.split('.')[0]) < 4) {
      return { name, installed: locked, latest, state: 'older' };
    }
    // Malformed metadata, a mismatched name or a different major is not evidence
    // that a supported v4 has been released.
    return { name, installed: locked, state: 'unknown' };
  });
  const installedV4 = releases.some(({ name, version }) => (installed[name] ?? []).some(candidate => {
    if (!isTinaV4Stable(candidate)) return false;
    const [, installedMinor, installedPatch] = candidate.split('.').map(Number);
    const [, releaseMinor, releasePatch] = version.split('.').map(Number);
    return installedMinor > releaseMinor || installedMinor === releaseMinor && installedPatch >= releasePatch;
  }));
  const state = releases.length ? installedV4 ? 'installed' : 'available'
    : packages.some(pkg => pkg.state === 'unknown') ? 'unknown'
    : packages.some(pkg => pkg.state === 'prerelease') ? 'prerelease'
    : 'not-released';
  return { state, releases, packages, checkedAt };
}

const npmRegistry = 'https://registry.npmjs.org/';
const packumentReads = new Set<Promise<V4RegistryResult>>();

function npmPackumentName(url: string): string | undefined {
  if (!url.startsWith(npmRegistry)) return undefined;
  try {
    const name = decodeURIComponent(url.slice(npmRegistry.length));
    if (name.length <= 214 && /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name) &&
        url === npmRegistry + encodeURIComponent(name)) return name;
  } catch { /* Malformed encodings do not qualify for the larger bound. */ }
  return undefined;
}

async function readBoundedJson(url: string, fetcher: typeof fetch, maximumBytes: number, signal: AbortSignal): Promise<V4RegistryResult> {
  try {
    const response = await fetcher(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'DALAYON-System-Updates' },
      redirect: 'error', signal,
    });
    if (response.status === 404) return { state: 'missing' };
    if (!response.ok || !response.body) return { state: 'unavailable' };
    if (Number(response.headers.get('Content-Length')) > maximumBytes) {
      await response.body.cancel();
      return { state: 'unavailable' };
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let body = '';
    let bytes = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > maximumBytes) {
          await reader.cancel();
          return { state: 'unavailable' };
        }
        body += decoder.decode(value, { stream: true });
      }
      return { state: 'ok', data: JSON.parse(body + decoder.decode()) };
    } finally {
      reader.releaseLock();
    }
  } catch {
    return { state: 'unavailable' };
  }
}

// Official package metadata can exceed the ordinary JSON bound. Give only
// canonical npm packuments a larger streaming limit, constrain concurrent
// reads and retain just the identity, release tags and publication times.
export async function readSystemUpdateJson(url: string, fetcher: typeof fetch = fetch): Promise<V4RegistryResult> {
  const name = npmPackumentName(url);
  if (!name) return readBoundedJson(url, fetcher, 2_000_000, AbortSignal.timeout(5_000));

  const signal = AbortSignal.timeout(12_000);
  while (packumentReads.size >= 4 && !signal.aborted) await Promise.race(packumentReads);
  if (signal.aborted) return { state: 'unavailable' };

  const pending = readBoundedJson(url, fetcher, 32 * 1024 * 1024, signal).then((result): V4RegistryResult => {
    if (result.state !== 'ok') return result;
    const metadata = result.data as Record<string, unknown> | null;
    const tags = metadata?.['dist-tags'] as Record<string, unknown> | null | undefined;
    if (metadata?.name !== name || !metadata.time || typeof metadata.time !== 'object' || Array.isArray(metadata.time) ||
        typeof tags?.latest !== 'string') {
      return { state: 'unavailable' };
    }
    const publication = (metadata.time as Record<string, unknown>)[tags.latest];
    if (typeof publication !== 'string' || publication.length > 80 || !Number.isFinite(Date.parse(publication))) return { state: 'unavailable' };
    return { state: 'ok', data: { name, time: { [tags.latest]: publication }, 'dist-tags': { latest: tags.latest } } };
  });
  packumentReads.add(pending);
  try { return await pending; }
  finally { packumentReads.delete(pending); }
}

export async function checkTinaV4Release(installed: Record<string, string[]> = {}, fetcher: typeof fetch = fetch) {
  const [current, scoped] = await Promise.all(tinaV4CorePackages.map(name => readSystemUpdateJson(tinaV4RegistryUrl(name), fetcher)));
  return evaluateTinaV4ReleaseStatus({ tinacms: current, '@tinacms/tinacms': scoped }, installed);
}
