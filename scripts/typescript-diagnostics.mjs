import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const astro = 'node_modules/astro/bin/astro.mjs';
const checker = '@astrojs/check';
const mapper = '@astrojs/ts-content-mapper';

export function diagnosticPlan(manifest, lock, config) {
  const declared = manifest.devDependencies ?? {};
  const version = lock.packages?.['node_modules/typescript']?.version;
  assert.match(version ?? '', /^\d+\.\d+\.\d+$/, 'A stable locked TypeScript compiler is required.');
  const major = Number(version.split('.')[0]);
  const standard = { entry: astro, args: ['check', '--config', 'astro.editor.config.mjs'] };
  if (major < 7) return { mode: 'astro', ...standard };
  assert.equal(major, 7, 'Review the diagnostic strategy before adopting a newer TypeScript major.');
  if (Object.hasOwn(declared, checker)) {
    assert.ok(lock.packages[`node_modules/${checker}`], 'The selected Astro checker must be locked.');
    assert.ok(!Object.hasOwn(declared, mapper), 'Choose one reviewed diagnostic strategy.');
    return { mode: 'astro-7', ...standard };
  }
  assert.ok(Object.hasOwn(declared, mapper) && /^\d+\.\d+\.\d+$/.test(lock.packages[`node_modules/${mapper}`]?.version ?? ''),
    'TypeScript 7 requires a supported Astro checker or the official stable Astro content mapper.');
  assert.deepEqual(config.contentMappers, [{ package: mapper, extensions: ['.astro'] }],
    'The native diagnostic strategy must explicitly map Astro components.');
  assert.equal(config.extends, 'astro/tsconfigs/strict');
  assert.deepEqual(config.include, ['.astro/types.d.ts', '**/*']);
  assert.deepEqual(config.exclude, ['dist']);
  assert.ok(Object.keys(config).every(key => ['extends', 'include', 'exclude', 'contentMappers'].includes(key)),
    'Diagnostic coverage settings require a separate trusted QA review.');
  return { mode: 'native-7', entry: 'node_modules/typescript/bin/tsc', args: ['--noEmit', '--runExternalCode', '--pretty', 'false'] };
}

export async function checkEditorTypes({ workspace, env, run, execute = spawnSync }) {
  const [manifest, lock, config] = await Promise.all(['package.json', 'package-lock.json', 'tsconfig.json'].map(async file =>
    JSON.parse(await readFile(join(workspace, file), 'utf8'))));
  const plan = diagnosticPlan(manifest, lock, config);
  if (plan.mode === 'native-7') run('Generate Astro editor types', astro, ['sync', '--config', 'astro.editor.config.mjs']);
  run('Astro editor diagnostics', plan.entry, plan.args);
  if (plan.mode === 'astro') return;

  // Check that the chosen TS7 tool actually diagnoses Astro frontmatter. A
  // standalone TypeScript-only pass is insufficient for a website migration.
  const name = 'qa-typescript-coverage.astro';
  const path = join(workspace, 'src', name);
  await writeFile(path, '---\nconst value: string = 123;\n---\n<p>{value}</p>\n', { flag: 'wx' });
  try {
    const result = execute(process.execPath, [plan.entry, ...plan.args], {
      cwd: workspace, env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 240_000,
    });
    if (result.error) throw result.error;
    const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
    assert.ok(Number.isInteger(result.status) && result.status !== 0 && output.includes(name) &&
      /(?:TS2322|\b2322\b|Type ['"]?number['"]? is not assignable to type ['"]?string['"]?)/i.test(output),
    'TypeScript 7 diagnostics did not detect the disposable Astro type error.');
    console.log('[QA] TypeScript 7 detected the deliberate Astro frontmatter type error.');
  } finally {
    await unlink(path);
  }
}
