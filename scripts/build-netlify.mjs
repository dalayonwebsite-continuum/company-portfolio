import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

if ([process.env.BRANCH, process.env.HEAD].some(branch => branch?.startsWith('cms-migration/'))) {
  console.error('Major migration candidates run GitHub QA before deployment. Stage a reviewed candidate through cms-updates.');
  process.exit(1);
}

if ([process.env.BRANCH, process.env.HEAD].some(branch => branch === 'cms-update-all' || branch?.startsWith('cms-update-all/'))) {
  console.error('Combined update candidates run GitHub QA before deployment. Approve a verified candidate through cms-updates.');
  process.exit(1);
}

if ([process.env.BRANCH, process.env.HEAD].some(branch => branch?.startsWith('cms-release/') || branch?.startsWith('cms-recovery/'))) {
  console.error('Release and recovery candidates run GitHub QA before owner-reviewed main integration.');
  process.exit(1);
}

const updatePreview = process.env.CONTEXT === 'branch-deploy' &&
  (process.env.BRANCH === 'cms-updates' || process.env.HEAD === 'cms-updates');
const clientId = process.env.NEXT_PUBLIC_TINA_CLIENT_ID?.trim();
const token = (updatePreview ? process.env.CMS_UPDATES_TINA_TOKEN : process.env.TINA_TOKEN)?.trim();

if (updatePreview && (!clientId || !token || token === 'disabled')) {
  console.error('Set the branch-specific CMS_UPDATES_TINA_TOKEN and client ID before building the update preview.');
  process.exit(1);
}

if (Boolean(clientId) !== Boolean(token)) {
  console.error('Set both NEXT_PUBLIC_TINA_CLIENT_ID and TINA_TOKEN to build the hosted editor.');
  process.exit(1);
}

console.log('[DALAYON build evidence] Node.js ' + process.version +
  ', npm ' + (process.env.npm_config_user_agent?.match(/^npm\/(\d+\.\d+\.\d+)/)?.[1] ?? 'version unavailable'));
for (const file of ['package.json', 'package-lock.json', 'netlify.toml', 'infra/gmail-push/Dockerfile']) {
  console.log('[DALAYON build evidence] ' + file + ' SHA-256 ' +
    createHash('sha256').update(readFileSync(file)).digest('hex'));
}

function run(entry, args, env = process.env) {
  const result = spawnSync(process.execPath, [entry, ...args], { env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const buildEnvironment = { ...process.env };
if (updatePreview) {
  // Never index or use production integration credentials in staging builds.
  buildEnvironment.NEXT_PUBLIC_TINA_BRANCH = 'cms-updates';
  buildEnvironment.TINA_TOKEN = '';
  buildEnvironment.TINA_SEARCH_TOKEN = '';
  buildEnvironment.PUBLIC_DALAYON_UPDATE_PREVIEW = '1';
}

if (clientId && token) {
  // TinaCloud validates the search settings as part of the shared schema.
  const searchToken = buildEnvironment.TINA_SEARCH_TOKEN?.trim();
  const tinaArgs = ['build', '--noTelemetry', '--no-client-build-cache'];
  if (!searchToken) tinaArgs.push('--skip-search-index');
  run('node_modules/@tinacms/cli/bin/tinacms', tinaArgs, {
    ...buildEnvironment,
    NEXT_PUBLIC_TINA_CLIENT_ID: clientId,
    TINA_TOKEN: token,
    TINA_SEARCH_TOKEN: searchToken,
  });

  // The CLI embeds the build token in the generated SDK. Use the function's environment at runtime.
  const clientPath = 'tina/__generated__/client.ts';
  const client = readFileSync(clientPath, 'utf8');
  const tokenLiteral = `token: ${JSON.stringify(token)}, queries`;
  const runtimeToken = updatePreview ? 'process.env.CMS_UPDATES_TINA_TOKEN' : 'process.env.TINA_TOKEN';
  const runtimeClient = client.replace(tokenLiteral, `token: ${runtimeToken}, queries`);
  if (client === runtimeClient || runtimeClient.includes(JSON.stringify(token))) {
    throw new Error('Could not replace the generated Tina SDK token with a runtime environment reference.');
  }
  writeFileSync(clientPath, runtimeClient);

  run('node_modules/astro/bin/astro.mjs', ['build', '--config', 'astro.editor.config.mjs'], {
    ...buildEnvironment,
    DALAYON_HOSTED_EDITOR: '1',
  });
} else {
  run('node_modules/astro/bin/astro.mjs', ['build'], buildEnvironment);
}
