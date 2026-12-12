import { copyFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url);
const output = new URL('.netlify/gmail-push-worker/', root);
await build({
  entryPoints: [fileURLToPath(new URL('infra/gmail-push/server.ts', root))],
  outfile: fileURLToPath(new URL('server.mjs', output)),
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
});
await Promise.all([
  copyFile(new URL('infra/gmail-push/Dockerfile', root), new URL('Dockerfile', output)),
  writeFile(new URL('.gcloudignore', output), '*\n!Dockerfile\n!server.mjs\n'),
]);
