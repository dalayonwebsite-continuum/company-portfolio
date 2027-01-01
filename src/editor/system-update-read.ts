import { systemUpdateRepository } from '../lib/system-updates';
import { systemUpdateActionsToken } from './system-update-actions';
import { officialActionReleaseEndpoint } from '../lib/technology-stack';

const repositoryPrefix = `/repos/${systemUpdateRepository}/`;

function repositoryRead(input: RequestInfo | URL, init?: RequestInit) {
  const method = (init?.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return false;
  if (!(typeof input === 'string' || input instanceof URL)) return false;
  try {
    const url = new URL(input);
    // Only this repository and the fixed, official first-party Actions stable
    // release endpoints may receive credentials. All other reads stay public.
    return url.origin === 'https://api.github.com' && !url.username && !url.password && !url.hash &&
      (url.pathname.startsWith(repositoryPrefix) && !/%(?:2f|5c|2e)/i.test(url.pathname) || officialActionReleaseEndpoint(url));
  } catch { return false; }
}

/** Shared server-only GitHub reader. Injected fixture fetchers are credential-free unless explicitly configured. */
export function githubSystemUpdateReadFetcher(fetcher: typeof fetch = fetch,
  environment = fetcher === fetch ? process.env : {}): typeof fetch {
  const token = systemUpdateActionsToken(environment);
  return async (input, init) => {
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.delete('Authorization');
    const repository = repositoryRead(input, init);
    if (repository) {
      headers.set('Accept', 'application/vnd.github+json');
      headers.set('X-GitHub-Api-Version', '2022-11-28');
      if (token) {
        const authorizedHeaders = new Headers(headers);
        authorizedHeaders.set('Authorization', `Bearer ${token}`);
        const response = await fetcher(input, { ...init, headers: authorizedHeaders, redirect: 'error' });
        if (![401, 403, 404].includes(response.status)) return response;
        // An Actions token can be restricted from public checks or repository
        // metadata; retry the same read without the credential.
        await response.body?.cancel().catch(() => undefined);
      }
    }
    return fetcher(input, { ...init, headers, redirect: 'error' });
  };
}

/** The sole authenticated redirect read: a verified, numeric repository Actions artifact ID. */
export async function githubSystemUpdateArtifactLocation(id: number, fetcher: typeof fetch = fetch,
  environment = fetcher === fetch ? process.env : {}): Promise<string | undefined> {
  if (!Number.isSafeInteger(id) || id < 1) return undefined;
  const endpoint = `https://api.github.com${repositoryPrefix}actions/artifacts/${id}/zip`;
  const token = systemUpdateActionsToken(environment);
  const request = (authorization?: string) => fetcher(endpoint, {
    method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(5_000),
    headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'DALAYON-System-Updates', ...(authorization ? { Authorization: `Bearer ${authorization}` } : {}) },
  });
  try {
    let response = await request(token);
    if (token && [401, 403, 404].includes(response.status)) {
      await response.body?.cancel().catch(() => undefined);
      response = await request();
    }
    const location = response.status === 302 ? response.headers.get('Location') ?? undefined : undefined;
    await response.body?.cancel().catch(() => undefined);
    return location;
  } catch { return undefined; }
}
