import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { access, cp, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkEditorTypes } from './typescript-diagnostics.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const simulateFailure = process.argv.includes('--simulate-failure');
const editorOnly = process.argv.includes('--editor-only');
assert.ok(!(editorOnly && simulateFailure), 'Choose one focused QA mode.');
const temporaryRoot = await realpath(tmpdir());
const workspace = await mkdtemp(join(temporaryRoot, 'dalayon-qa-'));
const children = new Set();
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(?:PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|LANG|LC_ALL|CI|TZ|PLAYWRIGHT_BROWSERS_PATH)$/i.test(key)));
env.ASTRO_TELEMETRY_DISABLED = '1';

const node = process.execPath;
const tina = 'node_modules/@tinacms/cli/bin/tinacms';
const astro = 'node_modules/astro/bin/astro.mjs';

function run(label, entrypoint, args = [], extra = {}) {
  console.log(`\n[QA] ${label}`);
  const result = spawnSync(node, [entrypoint, ...args], {
    cwd: workspace, env: { ...env, ...extra }, stdio: 'inherit', timeout: 240_000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${label} failed with exit ${result.status ?? result.signal}`);
}

function start(label, entrypoint, args, extra = {}) {
  console.log(`\n[QA] Starting ${label}`);
  const child = spawn(node, [entrypoint, ...args], {
    cwd: workspace, env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32',
  });
  children.add(child);
  let log = '';
  const record = (data) => { log = (log + data.toString()).slice(-16000); };
  child.stdout.on('data', record);
  child.stderr.on('data', record);
  child.once('error', (error) => { log += String(error); });
  return { child, get log() { return log; }, label };
}

async function stop(child) {
  if (!children.delete(child) || !child.pid || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', timeout: 10_000 });
  } else {
    try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already exited */ }
  }
  await new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    const timer = setTimeout(() => {
      if (process.platform !== 'win32') { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already exited */ } }
      resolve();
    }, 5_000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
  });
}

async function availablePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function waitFor(service, url, match) {
  const end = Date.now() + 180_000;
  while (Date.now() < end) {
    if (service.child.exitCode !== null || service.child.signalCode !== null) break;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (response.ok && (!match || match.test(await response.text()))) return;
    } catch { /* service is still booting */ }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`${service.label} failed to start.\n${service.log}`);
}

async function waitForFile(service, file) {
  const end = Date.now() + 180_000;
  while (Date.now() < end) {
    if (service.child.exitCode !== null || service.child.signalCode !== null) break;
    try { await access(file); return; } catch { /* generation is still running */ }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`${service.label} did not generate the admin.\n${service.log}`);
}

async function waitForGraphql(service, url) {
  const end = Date.now() + 180_000;
  while (Date.now() < end) {
    if (service.child.exitCode !== null || service.child.signalCode !== null) break;
    try {
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: '{ __typename }' }), signal: AbortSignal.timeout(3000) });
      if (response.ok && (await response.json()).data?.__typename) return;
    } catch { /* Tina is still starting */ }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`${service.label} did not start the local GraphQL endpoint.\n${service.log}`);
}

try {
  // Include only project sources. No .env, repository credentials, existing builds or saved admin sessions.
  for (const name of ['src', 'public', 'tina', 'infra', 'netlify', 'scripts', '.github', 'package.json', 'package-lock.json',
    'tsconfig.json', 'astro.config.mjs', 'astro.editor.config.mjs', 'netlify.toml']) {
    const source = join(root, name);
    await cp(source, join(workspace, name), {
      recursive: true,
      filter: (file) => !relative(root, file).split(/[\\/]/).some((part) => part === '__generated__' || part === 'node_modules' || part.startsWith('.env')),
    });
  }
  await symlink(join(root, 'node_modules'), join(workspace, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  await writeFile(join(workspace, 'src/content/site-pages/qa-update-fixture.json'), JSON.stringify({
    title: 'QA update fixture', draft: true, showInNavigation: false,
    sections: [{ _template: 'hero', heading: 'Disposable QA preview',
      buttonLabel: 'QA service link', primaryHref: '/services/', buttonStyle: 'link',
      layout: { marginTop: 17, marginBottom: 80, mobileMarginBottom: 0 } }],
  }, null, 2) + '\n');
  console.log('[QA] Created isolated checkout with no production credentials.');
  if (!editorOnly && !simulateFailure) {
    run('System Updates release, staging and monitoring fixtures', '--test', ['scripts/system-updates.test.mjs', 'scripts/stage-system-update.test.mjs', 'scripts/prepare-tinacms-v4.test.mjs', 'scripts/prepare-typescript-7.test.mjs', 'scripts/auto-typescript-7-candidate.test.mjs', 'scripts/auto-typescript-7.test.mjs', 'scripts/typescript-diagnostics.test.mjs', 'scripts/update-all.test.mjs', 'scripts/system-release.test.mjs', 'scripts/system-update-actions.test.mjs', 'scripts/system-update-monitor.test.mjs', 'scripts/technology-stack.test.mjs', 'scripts/technology-platform-review.test.mjs', 'scripts/provider-compatibility.test.mjs', 'scripts/cloud-update-approvals.test.mjs', 'scripts/cloud-update-runner.test.mjs', 'scripts/cloud-update-deploy.test.mjs', 'scripts/cloud-update-notification.test.mjs']);
    run('Automation control, scheduling, provider evidence and telemetry fixtures', '--test', ['scripts/github-automation-control.test.mjs', 'scripts/automation-runtime.test.mjs', 'scripts/automation-settings.test.mjs']);
    run('Policy approval and validation fixtures', '--test', ['scripts/policies.test.mjs']);
    run('Privacy retention, notification and request workflow fixtures', '--test', ['scripts/privacy-retention.test.mjs', 'scripts/privacy-records.test.mjs', 'scripts/privacy-retention-reminders.test.mjs', 'scripts/privacy-retention-automation.test.mjs', 'scripts/privacy-retention-sample.test.mjs', 'scripts/privacy-review-attention.test.mjs']);
    run('Branded app notifications and threaded replies', '--test', ['scripts/branded-inquiry.test.mjs', 'scripts/branded-booking.test.mjs', 'scripts/branded-newsletter.test.mjs', 'scripts/contact-reply-email.test.mjs', 'scripts/app-notification-sample.test.mjs']);
    const lockfile = join(workspace, 'tina/tina-lock.json');
    const committedLock = JSON.parse(await readFile(lockfile, 'utf8'));
    const graphqlPort = await availablePort();
    const dataPort = await availablePort();
    run('Build TinaCMS admin and regenerate local schema', tina, ['build', '--local', '--noTelemetry', '--no-client-build-cache',
      '--skip-cloud-checks', '--skip-search-index', '--port', String(graphqlPort), '--datalayer-port', String(dataPort)]);
    assert.deepEqual(JSON.parse(await readFile(lockfile, 'utf8')), committedLock,
      'The generated TinaCMS schema lock changed. Review and commit the compatible lockfile alongside the update.');
    await access(join(workspace, '.tina-local/admin/index.html'));
    await checkEditorTypes({ workspace, env, run });
    run('Public build with provisional origin', astro, ['build'], { CONTEXT: 'branch-deploy' });
    assert.match(await readFile(join(workspace, 'dist/index.html'), 'utf8'), /<meta name="robots" content="noindex"/,
      'Provisional origin must remain noindex.');
  }
  if (!editorOnly) {
    run('Public build with synthetic production domain', astro, ['build'], { SITE_URL: 'https://qa.dalayon.invalid' });
    if (simulateFailure) {
      const home = join(workspace, 'dist/index.html');
      const markup = await readFile(home, 'utf8');
      await writeFile(home, markup.replace('</body>', '<a href="/__missing-qa-regression__/">Deliberately broken QA link</a></body>'));
      console.log('[QA] Inserted a deliberately invalid link in the disposable build.');
    }
    const previewPort = await availablePort();
    const previewOrigin = `http://127.0.0.1:${previewPort}`;
    const preview = start('public build preview', astro, ['preview', '--host', '127.0.0.1', '--port', String(previewPort)]);
    await waitFor(preview, previewOrigin, /DALAYON/i);
    run('Public website and responsive regression checks', 'scripts/qa-browser.mjs', ['public', previewOrigin]);
    if (process.env.QA_CROSS_BROWSER === '1' && !simulateFailure) {
      for (const engine of ['firefox', 'webkit']) {
        run('Public desktop/mobile ' + engine + ' smoke checks', 'scripts/qa-browser.mjs', ['public-smoke', previewOrigin],
          { QA_BROWSER: engine });
      }
    }
    await stop(preview.child);
    assert.ok(!simulateFailure, 'The deliberate bad-link regression escaped the browser gate.');

    // Exercise the legal publication path with disposable synthetic documents only.
    const legalFile = join(workspace, 'src/content/settings/site.json');
    const policyFiles = ['privacy-policy', 'terms'].map((id) => join(workspace, 'src/content/site-pages', id + '.json'));
    const originals = await Promise.all([legalFile, ...policyFiles].map((file) => readFile(file, 'utf8')));
    try {
      const settings = JSON.parse(originals[0]);
      settings.legal = { companyName: 'QA Company', registeredAddress: 'Synthetic QA address',
        privacyContact: 'privacy@example.invalid', legalContact: 'legal@example.invalid', jurisdiction: 'Synthetic QA jurisdiction' };
      await writeFile(legalFile, JSON.stringify(settings));
      for (const [index, file] of policyFiles.entries()) {
        const policy = JSON.parse(originals[index + 1]);
        policy.draft = false;
        policy.policy = { effectiveDate: '2026-12-25', lastReviewedDate: '2026-12-24' };
        policy.sections = [{ _template: 'hero', heading: policy.title }, { _template: 'text', blocks: [{ _template: 'text', text: 'Synthetic approved QA legal copy.' }] }];
        await writeFile(file, JSON.stringify(policy));
      }
      run('Public build with synthetic approved policies', astro, ['build'], { SITE_URL: 'https://qa.dalayon.invalid' });
      const approvedPort = await availablePort();
      const approvedOrigin = `http://127.0.0.1:${approvedPort}`;
      const approvedPreview = start('approved policy fixture', astro, ['preview', '--host', '127.0.0.1', '--port', String(approvedPort)]);
      await waitFor(approvedPreview, approvedOrigin, /DALAYON/i);
      run('Approved policy URLs, footer, notices and responsive regression checks', 'scripts/qa-browser.mjs', ['public', approvedOrigin], { QA_APPROVED_POLICY_FIXTURE: '1' });
      await stop(approvedPreview.child);
      const invalid = JSON.parse(await readFile(policyFiles[0], 'utf8'));
      invalid.policy.effectiveDate = null;
      await writeFile(policyFiles[0], JSON.stringify(invalid));
      const rejected = spawnSync(node, [astro, 'build'], {
        cwd: workspace, env: { ...env, SITE_URL: 'https://qa.dalayon.invalid' }, encoding: 'utf8', timeout: 240_000,
      });
      assert.equal(rejected.error, undefined, 'Incomplete policy QA build must run successfully enough to reach its validation gate.');
      assert.notEqual(rejected.status, 0, 'An incomplete policy marked ready must block the public build.');
      assert.match(rejected.stdout + rejected.stderr, /Privacy Policy is marked ready but requires review: Set a valid effective date/);
      console.log('[QA] An incomplete policy marked ready correctly blocks the public build.');
    } finally {
      await Promise.all([legalFile, ...policyFiles].map((file, index) => writeFile(file, originals[index])));
    }

    run('Hosted Astro editor staging build without credentials', astro, ['build', '--config', 'astro.editor.config.mjs'], {
      DALAYON_HOSTED_EDITOR: '1', PUBLIC_DALAYON_UPDATE_PREVIEW: '1', CONTEXT: 'branch-deploy',
    });
    await access(join(workspace, 'dist/admin/index.html'));
    const stagingHome = await readFile(join(workspace, 'dist/index.html'), 'utf8');
    const stagingContact = await readFile(join(workspace, 'dist/contact/index.html'), 'utf8');
    const stagingBooking = await readFile(join(workspace, 'dist/book/index.html'), 'utf8');
    assert.doesNotMatch(stagingHome + stagingContact, /data-netlify="true"|action="\/\.netlify\/functions/i,
      'Staging pages must not register or submit live Netlify forms.');
    assert.match(stagingHome, /data-form-preview/, 'Staging newsletter preview missing.');
    assert.match(stagingContact, /data-form-preview/, 'Staging inquiry preview missing.');
    assert.ok(!/<[a-z][^>]*\sdata-cal-booking\s*[=>]/i.test(stagingBooking) && !/<a\s[^>]*href="https:\/\/cal\.com\//i.test(stagingBooking),
      'Staging booking links or embeds are live.');
    assert.match(stagingBooking, /Booking requests are disabled in this update preview/, 'Staging booking fixture notice missing.');
    console.log('[QA] Hosted staging adapter output keeps form and calendar actions in safe preview mode.');
    run('Build Gmail synchronization worker', 'scripts/build-gmail-push.mjs');
    await access(join(workspace, '.netlify/gmail-push-worker/server.mjs'));
    run('Mocked provider regressions', 'scripts/qa-integrations.mjs');
  }

  // Editor policy tests use controlled drafts independently of future owner-approved content.
  for (const [id, title] of [['privacy-policy', 'Privacy Policy'], ['terms', 'Terms & Conditions']]) {
    await writeFile(join(workspace, 'src/content/site-pages', id + '.json'), JSON.stringify({
      title, draft: true, showInNavigation: false,
      policy: { effectiveDate: '', lastReviewedDate: '' },
      sections: [{ _template: 'hero', heading: title }, { _template: 'text', blocks: [{ _template: 'text', text: 'Synthetic draft policy for owner review testing.' }] }],
    }, null, 2) + '\n');
  }
  const editorSettingsFile = join(workspace, 'src/content/settings/site.json');
  const editorSettings = JSON.parse(await readFile(editorSettingsFile, 'utf8'));
  editorSettings.legal = { companyName: '', registeredAddress: '', privacyContact: '', legalContact: '', jurisdiction: '' };
  await writeFile(editorSettingsFile, JSON.stringify(editorSettings, null, 2) + '\n');

  const devGraphqlPort = await availablePort();
  const devDataPort = await availablePort();
  const devPort = await availablePort();
  const devOrigin = `http://127.0.0.1:${devPort}`;
  // Discard the generated client from the offline build so the dev test cannot use stale endpoints.
  await rm(join(workspace, 'tina/__generated__'), { recursive: true, force: true });
  await rm(join(workspace, '.tina-local'), { recursive: true, force: true });
  const tinaDev = start('isolated local TinaCMS', tina, ['dev', '--noTelemetry', '--port', String(devGraphqlPort),
    '--datalayer-port', String(devDataPort)]);
  await waitForFile(tinaDev, join(workspace, '.tina-local/admin/index.html'));
  // Use Tina's generated local endpoint before opening Astro's editor shell.
  const graphql = `http://localhost:${devGraphqlPort}/graphql`;
  await waitForGraphql(tinaDev, graphql);
  const editor = start('isolated Astro visual editor', astro, ['dev', '--config', 'astro.editor.config.mjs',
    '--host', '127.0.0.1', '--port', String(devPort)]);
  await waitFor(editor, `${devOrigin}/admin/index.html`);
  run('TinaCMS editor, draft preview, apps, System Updates and disposable save', 'scripts/qa-browser.mjs', ['editor', devOrigin, String(devGraphqlPort)]);
  await stop(editor.child);
  await stop(tinaDev.child);
  console.log('\n[QA] All compatibility checks complete. Actual DALAYON content, credentials and deployment remain outside this fixture.');
} catch (error) {
  for (const child of children) {
    // Detailed server output is useful only when a check fails. It contains no production values.
    if (child.exitCode !== null) console.error(`A QA service stopped with ${child.exitCode}.`);
  }
  throw error;
} finally {
  await Promise.all([...children].map(stop));
  const actual = await realpath(workspace);
  assert.equal(dirname(actual), temporaryRoot, 'Refusing to remove a workspace outside the temporary directory.');
  assert.ok(actual.startsWith(join(temporaryRoot, 'dalayon-qa-')), 'Refusing to remove an unexpected workspace.');
  await rm(actual, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 });
}
