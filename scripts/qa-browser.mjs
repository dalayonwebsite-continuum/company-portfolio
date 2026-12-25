import assert from 'node:assert/strict';
import { access, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { chromium } from 'playwright';

const [, , mode, baseUrl, graphqlPort] = process.argv;
assert.ok(['public', 'editor'].includes(mode) && baseUrl?.startsWith('http://127.0.0.1:'), 'Use an isolated QA server.');
const origin = new URL(baseUrl).origin;
const allowedOrigins = new Set([origin, `http://localhost:${new URL(origin).port}`]);
if (graphqlPort) {
  allowedOrigins.add(`http://localhost:${graphqlPort}`);
  allowedOrigins.add(`http://127.0.0.1:${graphqlPort}`);
}

// CI installs the pinned browser. A developer with existing Chrome may use a fresh
// browser instance without accessing the user's signed-in Chrome profile.
let browser;
try { browser = await chromium.launch(); }
catch (error) {
  if (process.platform !== 'win32' || process.env.CI) throw error;
  browser = await chromium.launch({ channel: 'chrome' });
}

async function isolatedContext(viewport) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  await context.route('**/*', (route) => {
    const request = route.request();
    const target = new URL(request.url());
    return allowedOrigins.has(target.origin) ? route.continue() : route.abort('blockedbyclient');
  });
  return context;
}

function pathKey(path) { return path === '/' ? path : path.replace(/\/$/, ''); }

async function outputRoutes(directory) {
  const routes = [];
  async function walk(folder) {
    for (const item of await readdir(folder, { withFileTypes: true })) {
      if (item.name.startsWith('_') || item.name.startsWith('.')) continue;
      const path = join(folder, item.name);
      if (item.isDirectory()) await walk(path);
      else if (item.name === 'index.html') {
        const page = relative(directory, folder).split(/[\\/]/).filter(Boolean).join('/');
        routes.push(page ? `/${page}/` : '/');
      }
    }
  }
  await walk(directory);
  return routes.sort();
}

async function visit(page, route, expected = 200) {
  const response = await page.goto(origin + route, { waitUntil: 'domcontentloaded', timeout: 25_000 });
  if (response) assert.equal(response.status(), expected, `${route} returned ${response.status()} rather than ${expected}`);
  else assert.equal(expected, 200, `Navigation did not provide an HTTP response for ${route}.`);
  await page.locator('body').waitFor({ state: 'attached' });
}

async function publicChecks() {
  const dist = resolve('dist');
  const routes = await outputRoutes(dist);
  assert.ok(routes.includes('/') && routes.includes('/contact/') && routes.includes('/services/') && routes.includes('/book/'),
    'Required public routes are missing from the build.');
  const routeKeys = new Set(routes.map(pathKey));
  assert.ok(!routeKeys.has('/qa-update-fixture'), 'Disposable draft leaked into the public build.');
  const draftFiles = await readdir('src/content/site-pages');
  let policyIsDraft = false;
  for (const file of draftFiles.filter((item) => item.endsWith('.json'))) {
    const content = JSON.parse(await readFile(join('src/content/site-pages', file), 'utf8'));
    if (file === 'privacy-policy.json') policyIsDraft = content.draft ?? true;
    if (content.draft ?? true) assert.ok(!routeKeys.has('/' + file.slice(0, -5)), 'A draft page was exported publicly.');
  }
  const sitemapFiles = (await readdir(dist)).filter((file) => /^sitemap-\d+\.xml$/.test(file));
  assert.ok(sitemapFiles.length && (await readFile(join(dist, 'robots.txt'), 'utf8')).includes('https://qa.dalayon.invalid/sitemap-index.xml'),
    'Production metadata must include the XML sitemap.');
  const sitemap = (await Promise.all(sitemapFiles.map((file) => readFile(join(dist, file), 'utf8')))).join('');
  assert.ok(!sitemap.includes('qa-update-fixture') && !sitemap.includes('/_cms/') && !sitemap.includes('/admin/'),
    'The sitemap includes a private URL.');

  const destinationIds = new Map();
  const checkedLinks = [];
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const context = await isolatedContext(viewport);
    const page = await context.newPage();
    for (const route of routes) {
      await visit(page, route);
      const info = await page.evaluate(() => ({
        title: document.title, width: document.documentElement.scrollWidth, viewport: innerWidth,
        main: Boolean(document.querySelector('main')), canonical: document.querySelector('link[rel=canonical]')?.href,
        description: document.querySelector('meta[name=description]')?.content,
        links: [...document.querySelectorAll('a[href]')].map((link) => link.getAttribute('href')),
        ids: [...document.querySelectorAll('[id], a[name]')].map((element) => element.id || element.getAttribute('name')),
        brokenImages: [...document.images].filter((image) => image.complete && !image.naturalWidth && image.currentSrc.startsWith(location.origin)).length,
      }));
      assert.ok(info.title.trim() && info.main, `${route} is missing a page title or main content.`);
      assert.ok(info.width <= info.viewport + 2, `${route} has horizontal overflow at ${viewport.width}px (${info.width}px).`);
      assert.equal(info.canonical, `https://qa.dalayon.invalid${route}`, `${route} has an incorrect canonical URL.`);
      assert.ok(info.description?.trim(), `${route} has no SEO description.`);
      assert.equal(info.brokenImages, 0, `${route} contains a broken local image.`);
      assert.ok(sitemap.includes(`https://qa.dalayon.invalid${route}`), `${route} is missing from the production sitemap.`);
      if (viewport.width === 1440) {
        destinationIds.set(pathKey(route), new Set(info.ids));
        for (const href of info.links) checkedLinks.push({ href, route });
      }
      if (policyIsDraft) assert.ok(!info.links.some((href) => href && new URL(href, origin + route).pathname === '/privacy-policy/'),
        `Draft Privacy Policy exposed on ${route}.`);
    }
    await context.close();
    console.log(`[QA] ${routes.length} public pages at ${viewport.width}px, layout, canonical, sitemap, metadata and local images verified.`);
  }

  for (const { href, route } of checkedLinks) {
    if (!href || href === '#') continue;
    let target;
    try { target = new URL(href, origin + route); } catch { continue; }
    if (target.origin !== origin) continue;
    const key = pathKey(target.pathname);
    if (routeKeys.has(key)) {
      if (target.hash) assert.ok(destinationIds.get(key)?.has(decodeURIComponent(target.hash.slice(1))), `${route} has a broken anchor ${href}`);
      continue;
    }
    const targetFile = resolve(dist, '.' + decodeURIComponent(target.pathname));
    assert.ok(targetFile.startsWith(dist + (process.platform === 'win32' ? '\\' : '/')), `Invalid built asset path ${href}`);
    try { await access(targetFile); }
    catch { throw new Error(`${route} links to missing local destination ${href}`); }
  }
  console.log(`[QA] ${checkedLinks.length} public link instances checked against generated destinations and anchors.`);

  const context = await isolatedContext({ width: 1440, height: 900 });
  const page = await context.newPage();
  await visit(page, '/');
  assert.equal(await page.locator('form[name="contact"][data-netlify="true"]').count(), 1, 'Netlify contact registration is missing.');
  const newsletter = page.locator('form[name^="newsletter"]').first();
  assert.ok(await newsletter.locator('input[type=email]').isVisible(), 'Newsletter email field is missing.');
  assert.equal(await newsletter.evaluate((form) => form.checkValidity()), false, 'An empty newsletter email is incorrectly valid.');
  if (!policyIsDraft) assert.ok(await newsletter.locator('a[href="/privacy-policy/"]').count(), 'Newsletter privacy notice missing.');
  await visit(page, '/contact/');
  const contact = page.locator('form.contact-form').first();
  assert.ok(await contact.isVisible(), 'Visible contact form is missing.');
  for (const name of ['name', 'email', 'shopify-store-url', 'phone', 'message']) {
    assert.ok(await contact.locator(`[name="${name}"]`).count(), `Contact field ${name} is missing.`);
  }
  assert.equal(await contact.evaluate((form) => form.checkValidity()), false, 'Empty contact form is incorrectly valid.');
  if (!policyIsDraft) assert.ok(await contact.locator('a[href="/privacy-policy/"]').count(), 'Contact privacy notice missing.');
  await visit(page, '/services/');
  const select = page.locator('dalayon-service-finder select');
  const options = await select.locator('option').evaluateAll((items) => items.map((item) => item.value).filter(Boolean));
  assert.ok(options.length >= 2, 'Services finder has insufficient service choices.');
  for (const option of options) {
    await select.selectOption(option);
    const href = await page.locator('dalayon-service-finder a').first().getAttribute('href');
    assert.equal(href, option, 'Services finder did not update the matching destination.');
  }
  await visit(page, '/book/');
  assert.ok(await page.locator('a[href^="https://cal.com/"]').count(), 'Calendar fallback link is missing.');
  assert.ok(await page.locator('a[href="/contact/#contact"]').count(), 'Booking contact fallback is missing.');
  await visit(page, '/qa-update-fixture/', 404);
  await context.close();
  console.log('[QA] Form registration, required fields, privacy rules, services selection, booking fallbacks and public draft denial passed.');
}

async function editorChecks() {
  const context = await isolatedContext({ width: 1440, height: 900 });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('requestfailed', (request) => {
    if (/^http:\/\/(?:127\.0\.0\.1|localhost):/.test(request.url())) errors.push(request.url() + ' ' + request.failure()?.errorText);
  });
  const fixtureFile = resolve('src/content/site-pages/qa-update-fixture.json');
  const original = await readFile(fixtureFile, 'utf8');
  const title = 'QA saved title ' + Date.now();
  try {
    await visit(page, '/_cms/pages/qa-update-fixture?standalone');
    assert.equal(await page.title(), 'QA update fixture | DALAYON');
    assert.ok(await page.locator('[data-standalone-preview]').count(), 'Saved draft preview is missing.');
    await visit(page, '/admin/index.html#/~/_cms/home');
    const enter = page.getByRole('button', { name: 'Enter Edit Mode', exact: true });
    await enter.waitFor({ state: 'visible' });
    await enter.click();
    await page.locator('#tina-iframe').waitFor();
    const frame = page.frameLocator('#tina-iframe');
    await frame.locator('main').first().waitFor();
    await page.locator('[data-dalayon-preview-modes]').waitFor();
    await page.locator('[data-dalayon-preview-modes]').getByRole('button', { name: 'Mobile', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[data-dalayon-preview-viewport]')?.getAttribute('data-dalayon-preview-viewport') === 'mobile');
    assert.ok((await page.locator('#tina-iframe').boundingBox()).width <= 430, 'Mobile TinaCMS preview did not resize.');
    await page.locator('[data-dalayon-preview-modes]').getByRole('button', { name: 'Desktop', exact: true }).click();

    // System Updates is a main menu utility with its own navigation, separate from the integration Apps.
    const apps = [['website-activity', 'Inquiries'], ['klaviyo', 'Klaviyo'], ['netlify-forms', 'Netlify Forms'], ['bookings', 'Bookings']];
    const systemHash = '#/~/_cms/system-updates';
    const initialLink = page.locator(`a[href="${systemHash}"]:visible`).first();
    if (!(await initialLink.isVisible())) await page.getByRole('button', { name: 'Open navigation menu' }).click();
    await initialLink.waitFor({ state: 'visible' });
    assert.equal(await initialLink.evaluate(link => link.closest('li')?.previousElementSibling?.getAttribute('data-dalayon-menu-group')), 'system',
      'System Updates must be a separate main menu section before Apps.');
    await initialLink.click();
    await page.waitForFunction((target) => location.hash.split('?')[0] === target, systemHash);
    const appNav = page.locator('nav[data-dalayon-app-navigation]:visible').first();
    const systemNav = page.locator('nav[data-dalayon-system-navigation]:visible').first();
    const systemLink = systemNav.locator(`a[href="${systemHash}"]`);
    const waitForSystem = async () => {
      await page.waitForFunction((target) => location.hash.split('?')[0] === target, systemHash);
      await page.frameLocator('#tina-iframe').getByRole('heading', { name: 'System Updates', exact: true }).first().waitFor({ state: 'visible' });
      await systemNav.waitFor({ state: 'visible' });
      await systemNav.locator(`[aria-current="page"][href="${systemHash}"]`).waitFor({ state: 'visible' });
    };
    await waitForSystem();
    await appNav.waitFor({ state: 'visible' });
    assert.deepEqual(await appNav.locator('a').evaluateAll(links => links.map(link => link.getAttribute('href'))), apps.map(([path]) => `#/~/_cms/apps/${path}`),
      'Only the four integration Apps should appear in Apps navigation.');
    assert.equal(await systemNav.locator('a').count(), 1, 'System navigation should contain its standalone System Updates entry.');

    // Tina's collection menu can remain mounted during transitions. Use the dedicated visible tool navigation.
    for (let cycle = 0; cycle < 2; cycle++) {
      for (const [path, heading] of apps) {
        await appNav.waitFor({ state: 'visible' });
        const hash = `#/~/_cms/apps/${path}`;
        await appNav.locator(`a[href="${hash}"]`).click();
        await page.waitForFunction((target) => location.hash.split('?')[0] === target, hash);
        await page.frameLocator('#tina-iframe').getByRole('heading', { name: heading, exact: true }).first().waitFor({ state: 'visible' });
        await appNav.locator(`[aria-current="page"][href="${hash}"]`).waitFor({ state: 'visible' });
        console.log(`[QA] TinaCMS Apps → ${heading} opened (cycle ${cycle + 1}).`);
      }
      await systemLink.click();
      await waitForSystem();
      console.log(`[QA] TinaCMS System → System Updates opened (cycle ${cycle + 1}).`);
    }

    await page.evaluate(() => { location.hash = '#/~/_cms/apps/system-updates'; });
    await page.waitForFunction(() => document.querySelector('#tina-iframe')?.contentDocument?.location.pathname === '/_cms/apps/system-updates');
    await page.frameLocator('#tina-iframe').getByRole('heading', { name: 'System Updates', exact: true }).first().waitFor({ state: 'visible' });
    await systemNav.locator(`[aria-current="page"][href="${systemHash}"]`).waitFor({ state: 'visible' });
    await systemLink.click();
    await waitForSystem();
    console.log('[QA] Previous System Updates link remains compatible and highlights the standalone navigation.');

    await visit(page, '/admin/index.html#/~/_cms/pages/qa-update-fixture');
    await page.frameLocator('#tina-iframe').locator('main').first().waitFor();
    const settings = page.getByRole('button', { name: 'Page settings', exact: true });
    await settings.waitFor({ state: 'visible' });
    if ((await settings.getAttribute('aria-expanded')) !== 'true') await settings.click();
    const field = page.getByRole('textbox', { name: 'Page title', exact: true });
    await field.waitFor({ state: 'visible' });
    await field.fill(title);
    await page.getByRole('button', { name: /^Save(?: page)?$/i }).first().click();
    const deadline = Date.now() + 30_000;
    let pendingRead;
    for (;;) {
      let data;
      try {
        data = JSON.parse(await readFile(fixtureFile, 'utf8'));
        pendingRead = undefined;
      } catch (error) {
        // Tina may write the local JSON file in place. Retry a partial read during the
        // same bounded save window, but surface persistent corruption or other I/O errors.
        if (!(error instanceof SyntaxError) && error?.code !== 'ENOENT') throw error;
        pendingRead = error;
      }
      if (data?.title === title) { assert.equal(data.draft, true, 'Editor save altered the fixture draft status.'); break; }
      if (Date.now() >= deadline) throw new Error('The TinaCMS editor did not save valid fixture content to its local file.', { cause: pendingRead });
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    const previewDeadline = Date.now() + 20_000;
    for (;;) {
      await visit(page, '/_cms/pages/qa-update-fixture?standalone');
      if (await page.title() === `${title} | DALAYON`) break;
      if (Date.now() >= previewDeadline) throw new Error('The saved fixture did not appear in the standalone preview after content indexing.');
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
    console.log('[QA] Mobile/desktop visual editor, all Apps, System Updates, standalone draft preview and persisted draft save verified.');
  } catch (error) {
    console.error('[QA] Editor diagnostic', { url: page.url(), errors: errors.slice(-15),
      visibleText: (await page.locator('body').innerText().catch(() => '')).slice(0, 1500),
      scripts: await page.locator('script[src]').evaluateAll((items) => items.map((item) => item.src)).catch(() => []) });
    throw error;
  } finally {
    await writeFile(fixtureFile, original);
    await context.close();
  }
}

try {
  if (mode === 'public') await publicChecks(); else await editorChecks();
} finally { await browser.close(); }
