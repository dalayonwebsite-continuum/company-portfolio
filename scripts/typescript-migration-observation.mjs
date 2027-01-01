// These commands run without deployment credentials and only consult the
// same official sources as the System Updates dashboard.
const publicIssues = new Set([
  'https://api.github.com/repos/netlify/cli/issues/13505',
  'https://api.github.com/repos/typescript-eslint/ts-api-utils/issues/1051',
  'https://api.github.com/repos/withastro/astro/issues/18219',
]);

export async function readTypeScriptMigrationObservation(lock, target, token = process.env.GH_TOKEN, fetcher = fetch) {
  const [{ systemUpdateBuildFromLock }, { loadTypeScriptMigrationStatus }, { readSystemUpdateJson }] = await Promise.all([
    import('../src/lib/system-updates.ts'), import('../src/lib/typescript-migration.ts'), import('../src/lib/tinacms-v4.ts'),
  ]);
  const read = async url => {
    if (publicIssues.has(url) && typeof token === 'string' && token.length > 0) {
      const authenticated = await readSystemUpdateJson(url, (input, options) => fetcher(input, {
        ...options, headers: { ...options?.headers, Authorization: 'Bearer ' + token },
      }));
      if (authenticated.state === 'ok') return authenticated;
    }
    return readSystemUpdateJson(url, fetcher);
  };
  return loadTypeScriptMigrationStatus(systemUpdateBuildFromLock(lock), read, target);
}
