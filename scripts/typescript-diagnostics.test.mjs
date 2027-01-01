import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkEditorTypes, diagnosticPlan } from './typescript-diagnostics.mjs';

const strictConfig = { extends: 'astro/tsconfigs/strict', include: ['.astro/types.d.ts', '**/*'], exclude: ['dist'] };
const nativeConfig = { ...strictConfig, contentMappers: [{ package: '@astrojs/ts-content-mapper', extensions: ['.astro'] }] };
const standard = { devDependencies: { typescript: '^6.0.3', '@astrojs/check': '^0.9.12' } };
const native = { devDependencies: { typescript: '7.1.2', '@astrojs/ts-content-mapper': '0.2.1' } };
const checkerLock = version => ({ packages: { 'node_modules/typescript': { version }, 'node_modules/@astrojs/check': { version: '0.9.12' } } });
const nativeLock = { packages: { 'node_modules/typescript': { version: '7.1.2' }, 'node_modules/@astrojs/ts-content-mapper': { version: '0.2.1' } } };

test('keeps Astro diagnostics for current TypeScript and a future supported Astro checker', () => {
  assert.equal(diagnosticPlan(standard, checkerLock('6.0.3'), strictConfig).mode, 'astro');
  assert.equal(diagnosticPlan(standard, checkerLock('7.1.2'), strictConfig).mode, 'astro-7');
  assert.equal(diagnosticPlan(native, nativeLock, nativeConfig).mode, 'native-7');
  assert.throws(() => diagnosticPlan(native, nativeLock, strictConfig), /explicitly map/);
  assert.throws(() => diagnosticPlan(native, nativeLock, { ...nativeConfig, compilerOptions: { noCheck: true } }), /coverage settings/);
  assert.throws(() => diagnosticPlan(native, nativeLock, { ...nativeConfig, include: ['src/**/*.ts'] }));
  assert.throws(() => diagnosticPlan(standard, checkerLock('8.0.0'), strictConfig), /newer TypeScript major/);
});

test('native TypeScript 7 must catch a deliberate Astro error and removes the fixture', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'dalayon-ts7-diagnostics-'));
  try {
    await mkdir(join(workspace, 'src'));
    await Promise.all(Object.entries({ 'package.json': native, 'package-lock.json': nativeLock, 'tsconfig.json': nativeConfig })
      .map(([file, value]) => writeFile(join(workspace, file), JSON.stringify(value))));
    const fixture = join(workspace, 'src/qa-typescript-coverage.astro');
    const commands = [];
    const run = (label, entry, args) => commands.push({ label, entry, args });
    await checkEditorTypes({ workspace, env: {}, run, execute: () => ({ status: 2, stdout: 'src/qa-typescript-coverage.astro(2,7): error TS2322' }) });
    assert.deepEqual(commands.map(command => command.label), ['Generate Astro editor types', 'Astro editor diagnostics']);
    await assert.rejects(access(fixture));
    await assert.rejects(checkEditorTypes({ workspace, env: {}, run, execute: () => ({ status: 0, stdout: '' }) }), /did not detect/);
    await assert.rejects(access(fixture));
    await assert.rejects(checkEditorTypes({ workspace, env: {}, run, execute: () => ({ status: 2, stdout: 'Other error TS2322' }) }), /did not detect/);
    await assert.rejects(access(fixture));
  } finally { await rm(workspace, { recursive: true, force: true }); }
});
