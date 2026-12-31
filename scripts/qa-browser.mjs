import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { access, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';

const [, , mode, baseUrl, graphqlPort] = process.argv;
assert.ok(['public', 'public-smoke', 'fonts', 'editor', 'privacy'].includes(mode) && baseUrl?.startsWith('http://127.0.0.1:'), 'Use an isolated QA server.');
const origin = new URL(baseUrl).origin;
const engine = process.env.QA_BROWSER || 'chromium';
const browserType = { chromium, firefox, webkit }[engine];
assert.ok(browserType && (engine === 'chromium' || mode === 'public-smoke'), 'Non-Chromium QA must use the read-only public smoke checks.');
const allowedOrigins = new Set([origin, `http://localhost:${new URL(origin).port}`]);
if (graphqlPort) {
  allowedOrigins.add(`http://localhost:${graphqlPort}`);
  allowedOrigins.add(`http://127.0.0.1:${graphqlPort}`);
}

// CI installs the pinned browser. A developer with existing Chrome may use a fresh
// browser instance without accessing the user's signed-in Chrome profile.
let browser;
try { browser = await browserType.launch(); }
catch (error) {
  if (engine !== 'chromium' || process.platform !== 'win32' || process.env.CI) throw error;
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

// Use Chromium's rendered colors, including Tailwind colors and translucent layers.
async function assertControlContrast(control, label, { boundary = false, disabled = false, minimum = 4.5, placeholder = false, icon = false } = {}) {
  const measure = () => control.evaluate((element, options) => {
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const rgba = color => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data];
    };
    const composite = (foreground, background, opacity = 1) => {
      const alpha = foreground[3] / 255 * opacity;
      return background.map((channel, index) => index === 3 ? 255 : foreground[index] * alpha + channel * (1 - alpha));
    };
    const luminance = color => color.slice(0, 3).map(channel => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    }).reduce((total, channel, index) => total + channel * [0.2126, 0.7152, 0.0722][index], 0);
    const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
    const ancestors = [];
    for (let parent = element; parent; parent = parent.parentElement) ancestors.unshift(parent);
    let background = [255, 255, 255, 255];
    let opacity = 1;
    for (const ancestor of ancestors) {
      const style = getComputedStyle(ancestor);
      background = composite(rgba(style.backgroundColor), background);
      opacity *= Number(style.opacity);
    }
    const style = getComputedStyle(element);
    const graphic = options.icon ? element.querySelector('svg') : null;
    if (options.icon && !graphic) throw new Error('Expected a control icon.');
    const textStyle = options.placeholder ? getComputedStyle(element, '::placeholder') : graphic ? getComputedStyle(graphic) : style;
    const textOpacity = opacity * (options.placeholder || graphic ? Number(textStyle.opacity) : 1);
    return {
      text: contrast(composite(rgba(textStyle.color), background, textOpacity), background),
      border: contrast(composite(rgba(style.borderTopColor), background, opacity), background),
      opacity, disabled: element.matches(':disabled'),
    };
  }, { placeholder, icon });
  // Tina briefly fades controls during panel transitions. Wait for the final painted state.
  const deadline = Date.now() + 2000;
  let paint = await measure();
  while (Date.now() < deadline && (paint.text < minimum || (boundary && paint.border < 3) || (disabled && paint.opacity !== 1))) {
    await new Promise(resolve => setTimeout(resolve, 100));
    paint = await measure();
  }
  assert.ok(paint.text >= minimum, `${label} contrast ${paint.text.toFixed(2)}:1 is below ${minimum}:1.`);
  if (boundary) assert.ok(paint.border >= 3, `${label} boundary contrast ${paint.border.toFixed(2)}:1 is below 3:1 (opacity ${paint.opacity}).`);
  if (disabled) {
    assert.equal(paint.disabled, true, `${label} must remain disabled.`);
    assert.equal(paint.opacity, 1, `${label} must remain readable at full opacity.`);
  }
}

async function verifyScopedDisabledButtons(main, label, variants) {
  // Provider-specific buttons may only be rendered after receiving actual records.
  // Exercise their real scoped CSS in a disposable document without invoking those providers.
  await main.evaluate((root, classes) => {
    const sample = root.ownerDocument.createElement('div');
    sample.dataset.qaContrastControls = '';
    for (const className of classes) {
      const button = root.ownerDocument.createElement('button');
      button.type = 'button';
      button.className = className;
      button.disabled = true;
      button.textContent = 'QA disabled control';
      for (const attribute of root.attributes) {
        if (attribute.name.startsWith('data-astro-cid-')) button.setAttribute(attribute.name, attribute.value);
      }
      sample.append(button);
    }
    root.append(sample);
  }, variants);
  const sample = main.locator('[data-qa-contrast-controls]');
  try {
    for (const [index, className] of variants.entries()) {
      await assertControlContrast(sample.locator('button').nth(index), `${label} ${className}`, { boundary: true, disabled: true });
    }
  } finally {
    await sample.evaluate(element => element.remove());
  }
}

async function assertCompactMenuRow(row, { footerRelease = false } = {}) {
  await row.waitFor({ state: 'visible' });
  const data = await row.evaluate((element) => {
    const visible = (graphic) => {
      const rect = graphic.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && getComputedStyle(graphic).visibility === 'visible';
    };
    const icons = [...element.querySelectorAll('svg')].filter(visible);
    const icon = icons[0];
    return {
      label: element.innerText.trim(), decorated: element.hasAttribute('data-dalayon-menu-action'),
      height: element.getBoundingClientRect().height, iconCount: icons.length,
      icon: icon && {
        name: icon.getAttribute('data-dalayon-menu-icon'), width: icon.getBoundingClientRect().width,
        height: icon.getBoundingClientRect().height, hidden: icon.getAttribute('aria-hidden'),
        focusable: icon.getAttribute('focusable'),
      },
    };
  });
  const iconSize = footerRelease ? 15 : 18;
  const minimumHeight = footerRelease ? 28 : 34;
  assert.ok(data.decorated, `${data.label} is missing the shared menu treatment.`);
  assert.ok(data.height >= minimumHeight && data.height <= 38.5, `${data.label} menu row is ${data.height}px tall.`);
  assert.equal(data.iconCount, 1, `${data.label} must display exactly one icon.`);
  assert.ok(data.icon.name, `${data.label} is missing its menu icon.`);
  assert.equal(data.icon.width, iconSize, `${data.label} icon has the wrong width.`);
  assert.equal(data.icon.height, iconSize, `${data.label} icon has the wrong height.`);
  assert.equal(data.icon.hidden, 'true', `${data.label} icon must be decorative.`);
  assert.equal(data.icon.focusable, 'false', `${data.label} icon must stay out of keyboard navigation.`);
  return data.icon.name;
}

async function verifyMenuDrawer(page) {
  const drawer = page.locator('[data-dalayon-menu-drawer]:visible').first();
  await drawer.waitFor();
  // The native drawer slides in from the left. Measure its final position.
  await page.waitForFunction(() => Array.from(document.querySelectorAll('[data-dalayon-menu-drawer]')).some(element => {
    const bounds = element.getBoundingClientRect();
    return bounds.width > 0 && bounds.left >= -1 && bounds.right <= innerWidth + 1 && getComputedStyle(element).visibility === 'visible';
  }));
  const collectionList = drawer.locator('[data-dalayon-menu-list]:has(> [data-dalayon-menu-group="page"])');
  const expected = ['Homepage', 'Pages', 'Case studies', 'Blogs', 'Header', 'Footer', 'Global Settings', 'Policies',
    'Privacy & retention', 'System Updates', 'Inquiries', 'Klaviyo', 'Netlify Forms', 'Bookings'];
  const commonRows = collectionList.locator(':scope > li > a');
  assert.deepEqual(await commonRows.evaluateAll(links => links.map(link => {
    const label = link.cloneNode(true);
    label.querySelectorAll('[aria-hidden="true"]').forEach(decoration => decoration.remove());
    return label.textContent.trim();
  })), expected,
    'Main menu collection and utility labels or order changed.');
  const iconNames = [];
  for (const row of await commonRows.all()) iconNames.push(await assertCompactMenuRow(row));
  assert.equal(new Set(iconNames).size, expected.length, 'Main menu entries must have distinct icons.');

  const groups = drawer.locator('h4:visible');
  const headings = await groups.evaluateAll(items => items.map(item => ({
    label: item.innerText.trim(), fit: item.scrollWidth <= item.clientWidth + 1,
  })));
  assert.deepEqual(headings.slice(0, 5).map(({ label }) => label), ['MAIN PAGE', 'PAGES', 'GLOBAL', 'SYSTEM', 'APPS'],
    'Main menu headings are missing or in the wrong order.');
  assert.ok(headings.every(({ fit }) => fit), 'A menu heading overflows its row.');

  // Native Tina options may vary by account, environment and collection view.
  // Check every rendered list row and footer action without activating them.
  const nativeOptions = drawer.locator([
    '[data-dalayon-menu-scroll] ul:not(:has(> [data-dalayon-menu-group="page"])) > li > :is(a, button)',
    '[data-dalayon-menu-scroll] ul:not(:has(> [data-dalayon-menu-group="page"])) > li > span > a',
    '[data-dalayon-menu-scroll] > button',
    '[data-dalayon-menu-scroll] a[href="https://tina.io/whats-new/tinacms/"]',
  ].join(','));
  for (const option of await nativeOptions.filter({ visible: true }).all()) {
    const footerRelease = await option.evaluate(element => Boolean(element.closest('[data-dalayon-menu-version]')));
    await assertCompactMenuRow(option, { footerRelease });
  }
  assert.ok(await drawer.getByRole('button', { name: 'Log Out', exact: true }).isVisible(), 'The native Log Out option is missing.');
  assert.ok(await drawer.getByRole('button', { name: 'Media Manager', exact: true }).isVisible(), 'The native Media Manager option is missing.');
  assert.ok(await drawer.getByRole('button', { name: 'Media Usage', exact: true }).isVisible(), 'The native Media Usage option is missing.');
  const fit = await drawer.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const scroll = element.querySelector('[data-dalayon-menu-scroll]');
    return { width: rect.width, left: rect.left, right: rect.right, viewportWidth: innerWidth,
      noOverflow: document.documentElement.scrollWidth <= innerWidth + 2 && scroll.scrollWidth <= scroll.clientWidth + 1 };
  });
  assert.ok(fit.width <= 288.5 && fit.left >= -1 && fit.right <= fit.viewportWidth + 1 && fit.noOverflow,
    `The compact drawer does not fit the viewport (${JSON.stringify(fit)}).`);
  return drawer;
}

async function verifyToolMenuPanels(page) {
  const panels = [
    ['global-tool', ['Global Settings', 'Policies', 'Privacy & retention']],
    ['system', ['System Updates']],
    ['app', ['Inquiries', 'Klaviyo', 'Netlify Forms', 'Bookings']],
  ];
  for (const [type, labels] of panels) {
    const panel = page.locator(`nav[data-dalayon-${type}-navigation]:visible`).first();
    await panel.waitFor();
    const rows = panel.locator(':scope > a');
    assert.deepEqual(await rows.evaluateAll(links => links.map(link => {
      const label = link.cloneNode(true);
      label.querySelectorAll('[aria-hidden="true"]').forEach(decoration => decoration.remove());
      return label.textContent.trim();
    })), labels,
      'Dedicated tool menu structure changed.');
    for (const row of await rows.all()) await assertCompactMenuRow(row);
  }
}

async function followUpdateDashboardLink(root, link) {
  const href = await link.getAttribute('href');
  assert.ok(href?.startsWith('#'), 'The dashboard section link must stay within System Updates.');
  const target = root.locator(href);
  assert.equal(await target.count(), 1, `Dashboard navigation must resolve to a unique target: ${href}`);
  const isSectionLink = await link.evaluate(element => Boolean(element.closest('nav[aria-label="System Updates sections"]')));
  await link.press('Enter');
  await target.waitFor({ state: 'visible' });
  assert.equal(await target.evaluate(() => location.hash), href, `Dashboard navigation did not reach ${href}.`);
  if (isSectionLink) {
    const navigation = root.locator('nav[aria-label="System Updates sections"]');
    await navigation.locator(`a[href="${href}"][aria-current="location"]`).waitFor({ state: href === '#batch-title' ? 'attached' : 'visible' });
    assert.equal(await navigation.locator('[aria-current="location"]').count(), 1, 'System Updates must indicate one currently selected section.');
  }
  const ownerMenu = root.locator('nav[data-owner-update-navigation][aria-label="System Updates menu"]');
  const directMenuItem = ownerMenu.locator(`a[href="${href}"]`);
  const selectedMenuHref = await directMenuItem.count() ? href : '#advanced-update-controls';
  await ownerMenu.locator(`a[href="${selectedMenuHref}"][aria-current="location"]`).waitFor({ state: 'visible' });
  assert.equal(await ownerMenu.locator('[aria-current="location"]').count(), 1,
    'The owner menu must indicate one currently selected page.');
  assert.ok(await target.evaluate(element => new Promise(resolve => {
    const deadline = performance.now() + 2000;
    const check = () => {
      const target = element.getBoundingClientRect();
      if (target.bottom > 0 && target.top < innerHeight) resolve(true);
      else if (performance.now() >= deadline) resolve(false);
      else setTimeout(check, 25);
    };
    check();
  })), `Dashboard navigation did not scroll ${href} into view.`);
}

async function verifySystemUpdatesLayout(root) {
  const main = root.locator('main');
  const ownerMenu = root.locator('nav[data-owner-update-navigation][aria-label="System Updates menu"]');
  await ownerMenu.waitFor({ state: 'visible' });
  const ownerLinks = ownerMenu.getByRole('link');
  assert.deepEqual(await ownerLinks.evaluateAll(items => items.map(item => item.getAttribute('href'))), [
    '#owner-overview-title', '#owner-technologies-title', '#owner-cloud-activity-title',
    '#owner-review-title', '#batch-title', '#automation-settings-title', '#advanced-update-controls',
  ], 'The owner menu must provide overview, update management, status, review, batch, automation settings and advanced tools.');
  const initialHash = await main.evaluate(() => location.hash);
  const initialMenuHref = !initialHash ? '#owner-overview-title' :
    await ownerMenu.locator(`a[href="${initialHash}"]`).count() ? initialHash : '#advanced-update-controls';
  await ownerMenu.locator(`a[href="${initialMenuHref}"][aria-current="location"]`).waitFor({ state: 'visible' });
  assert.equal(await ownerMenu.locator('[aria-current="location"]').count(), 1);
  const goTo = async href => followUpdateDashboardLink(root, ownerMenu.locator(`a[href="${href}"]`));

  assert.ok(await ownerMenu.evaluate(element => {
    const menu = element.getBoundingClientRect();
    return [...element.querySelectorAll('a')].every(item => {
      const bounds = item.getBoundingClientRect();
      return bounds.width >= 24 && bounds.height >= 24 && bounds.left >= menu.left - 1 && bounds.right <= menu.right + 1 &&
        bounds.left >= -1 && bounds.right <= innerWidth + 1;
    });
  }), 'Owner menu actions must fit the dashboard viewport and remain usable.');
  for (const link of await ownerLinks.all()) {
    await assertControlContrast(link, 'System Updates owner menu');
    assert.equal(await link.locator('svg[aria-hidden="true"]').count(), 1, 'Each owner menu option must have a decorative icon.');
    await assertControlContrast(link, 'System Updates owner menu icon', { icon: true, minimum: 3 });
  }

  const overview = root.getByRole('region', { name: 'Update overview' });
  const cloudActivity = root.getByRole('region', { name: 'Update status' });
  const technologies = root.getByRole('region', { name: 'Your technologies' });
  const review = root.locator('section[aria-labelledby="owner-review-title"]');
  const automations = root.locator('[data-owner-panel="automations"]');
  const advanced = root.locator('details[data-advanced-updates]');
  const navigation = root.getByRole('navigation', { name: 'System Updates sections' });

  await goTo('#owner-overview-title');
  await overview.waitFor({ state: 'visible' });
  await cloudActivity.waitFor({ state: 'visible' });
  await technologies.waitFor({ state: 'hidden' });
  await review.waitFor({ state: 'hidden' });
  await automations.waitFor({ state: 'hidden' });
  await advanced.waitFor({ state: 'hidden' });
  assert.deepEqual(await overview.locator('.owner-overview > div > span').allTextContents(), [
    'Ready to approve', 'Already approved', 'Needs review',
  ], 'The overview must surface the three actionable owner counts first.');
  await overview.getByText('Last checked (PH)', { exact: false }).waitFor({ state: 'visible' });
  assert.ok(await overview.evaluate(element => {
    const panel = element.getBoundingClientRect();
    const content = [...element.querySelectorAll('.owner-overview > div')];
    return content.length === 3 && content.every(item => {
      const bounds = item.getBoundingClientRect();
      return bounds.width >= 24 && bounds.height >= 24 && bounds.left >= panel.left - 1 && bounds.right <= panel.right + 1 &&
        bounds.left >= -1 && bounds.right <= innerWidth + 1;
    });
  }), 'Owner overview counts must remain visible and contained at the current viewport.');
  await followUpdateDashboardLink(root, overview.getByRole('link', { name: 'Manage updates', exact: true }));
  await technologies.waitFor({ state: 'visible' });
  await goTo('#owner-overview-title');
  await followUpdateDashboardLink(root, overview.getByRole('link', { name: 'Review updates', exact: true }));
  await review.waitFor({ state: 'visible' });

  await goTo('#owner-cloud-activity-title');
  await overview.waitFor({ state: 'hidden' });
  await cloudActivity.waitFor({ state: 'visible' });
  await technologies.waitFor({ state: 'hidden' });
  await review.waitFor({ state: 'hidden' });
  await advanced.waitFor({ state: 'hidden' });
  assert.equal(await cloudActivity.getAttribute('data-owner-cloud-activity'), 'unavailable', 'Credential-free local QA must not expose owner update records.');
  assert.equal(await cloudActivity.getAttribute('data-cloud-progress-snapshot'), null);

  await goTo('#owner-technologies-title');
  await overview.waitFor({ state: 'hidden' });
  await cloudActivity.waitFor({ state: 'hidden' });
  await review.waitFor({ state: 'hidden' });
  await advanced.waitFor({ state: 'hidden' });
  await technologies.waitFor({ state: 'visible' });
  for (const name of ['TinaCMS', 'Astro', 'TypeScript', 'React', 'Fonts', 'Website and integrations', 'Platform and services']) {
    await technologies.locator(`[data-owner-technology-group="${name}"] > summary`).waitFor({ state: 'visible' });
  }
  const astroGroup = technologies.locator('[data-owner-technology-group="Astro"]');
  await astroGroup.locator(':scope > summary').getByText('Website pages and hosting').waitFor({ state: 'visible' });
  if (await astroGroup.getAttribute('open') === null) await astroGroup.locator(':scope > summary').press('Enter');
  const astro = technologies.locator('[data-owner-technology-row="astro"]');
  await astro.getByText('Installed', { exact: true }).waitFor({ state: 'visible' });
  await astro.getByText('Latest', { exact: true }).waitFor({ state: 'visible' });
  const integration = technologies.locator('[data-owner-technology-row="@astrojs/netlify"]');
  if (await integration.count()) {
    const details = integration.locator('.technology-name details');
    assert.equal(await details.getAttribute('open'), null, 'Package identifiers should be collapsed by default.');
    await details.locator('summary').press('Enter');
    await details.getByText('Package: @astrojs/netlify').waitFor({ state: 'visible' });
    await details.locator('summary').press('Enter');
  }
  assert.ok(await astro.evaluate(row => {
    const bounds = row.getBoundingClientRect();
    const columns = [...row.querySelectorAll(':scope > div, .technology-versions > .version')].map(item => item.getBoundingClientRect());
    const fits = columns.length === 6 && columns.every(rect => rect.width > 0 && rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1 &&
      rect.left >= -1 && rect.right <= innerWidth + 1);
    if (!fits || innerWidth < 360 || innerWidth > 600) return fits;
    const [current, available] = [...row.querySelectorAll('.technology-versions > .version')].map(item => item.getBoundingClientRect());
    return Math.abs(current.top - available.top) <= 1 && available.left >= current.right - 1;
  }), 'Version, update status and action columns must fit the actual technology row at the current viewport.');
  await goTo('#owner-review-title');
  await overview.waitFor({ state: 'hidden' });
  await cloudActivity.waitFor({ state: 'hidden' });
  await technologies.waitFor({ state: 'hidden' });
  await review.waitFor({ state: 'visible' });
  await advanced.waitFor({ state: 'hidden' });
  await followUpdateDashboardLink(root, review.getByRole('link', { name: 'Detailed checks', exact: true }));
  await root.getByRole('region', { name: 'Needs your attention' }).waitFor({ state: 'visible' });
  await goTo('#owner-review-title');
  await goTo('#batch-title');
  await review.waitFor({ state: 'hidden' });
  await root.locator('section[data-batch-update-state]').waitFor({ state: 'visible' });
  await navigation.waitFor({ state: 'hidden' });
  await root.getByRole('region', { name: 'Needs your attention' }).waitFor({ state: 'hidden' });
  await root.locator('section[data-technology-stack-state]').waitFor({ state: 'hidden' });
  await goTo('#automation-settings-title');
  await automations.waitFor({ state: 'visible' });
  await automations.locator('[data-automation-content]').waitFor({ state: 'visible' });
  await root.locator('section[data-batch-update-state]').waitFor({ state: 'hidden' });
  await automations.locator('[data-automation-feature] summary').first().waitFor({ state: 'visible' });
  await automations.getByText('No verified execution records in this period.', { exact: true }).waitFor({ state: 'visible' });
  const isolatedSchedule = automations.locator('[data-automation-feature="technology-review"]');
  await isolatedSchedule.locator('summary').click();
  assert.ok(await isolatedSchedule.getByRole('switch').isDisabled(), 'Isolated QA must not allow changes to real automation switches.');
  assert.ok(await isolatedSchedule.getByRole('button', { name: 'Save settings' }).isDisabled());
  assert.ok(await main.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2),
    'Automation Settings must fit the isolated dashboard viewport.');
  await goTo('#advanced-update-controls');
  await automations.waitFor({ state: 'hidden' });
  assert.ok(await advanced.evaluate(element => element.open), 'The advanced tools menu must reveal the technical panel.');
  const summary = advanced.locator(':scope > summary');
  await summary.press('Enter');
  assert.equal(await advanced.evaluate(element => element.open), false, 'The advanced controls must support keyboard collapse.');
  await navigation.waitFor({ state: 'hidden' });
  await summary.press('Enter');
  assert.ok(await advanced.evaluate(element => element.open), 'The advanced controls must support keyboard expansion.');

  assert.ok(await main.evaluate(element => {
    const order = ['owner-overview-title', 'owner-cloud-activity-title', 'owner-technologies-title', 'advanced-update-controls'];
    const sections = order.map(id => element.querySelector(`#${id}`));
    return sections.every(Boolean) && sections.slice(1).every((section, index) =>
      Boolean(sections[index].compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING));
  }), 'The owner overview and cloud activity must precede the technology list and advanced controls.');
  await navigation.waitFor({ state: 'visible' });
  const links = navigation.getByRole('link');
  assert.deepEqual(await links.evaluateAll(items => items.map(item => item.getAttribute('href'))), [
    '#attention-title', '#batch-title', '#updates-title', '#staging-title', '#release-title',
    '#technology-stack-title', '#typescript-migration-title', '#security-title', '#history-title',
  ], 'The section navigation must prioritize update review and approval before technical details.');
  assert.ok(await main.evaluate(element => {
    const order = ['owner-technologies-title', 'attention-title', 'batch-title', 'updates-title', 'staging-title', 'release-title', 'technology-stack-title'];
    const headings = order.map(id => element.querySelector(`#${id}`));
    return headings.every(Boolean) && headings.slice(1).every((heading, index) =>
      Boolean(headings[index].compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING));
  }), 'Primary update and release controls must precede the technical inventory in reading order.');
  assert.ok(await main.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2),
    'The System Updates dashboard must fit the viewport without page-wide horizontal scrolling.');

  const disclosures = root.locator('details[data-update-details]');
  assert.ok(await disclosures.count(), 'Detailed technical evidence must be organized in expandable sections.');
  assert.ok(await root.locator('details[data-update-details]:not([open])').count(), 'Detailed evidence should be collapsed on first load.');

  for (const link of await links.all()) {
    await assertControlContrast(link, 'System Updates section navigation');
    const href = await link.getAttribute('href');
    await followUpdateDashboardLink(root, link);
    if (href === '#batch-title') await goTo('#advanced-update-controls');
  }
  // Expand technical details through their native controls before existing workflow and approval checks.
  for (const disclosure of await disclosures.all()) {
    if (await disclosure.getAttribute('open') === null) {
      await disclosure.locator(':scope > summary').press('Enter');
      assert.ok(await disclosure.evaluate(element => element.open), 'Technical details must support keyboard expansion.');
    }
  }
  assert.ok(await main.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2),
    'Expanded System Updates technical details must fit the dashboard viewport.');
}

async function verifyAutomationSettingsControls(context) {
  const endpoint = origin + '/_cms/system-updates/automations';
  const response = await context.request.get(endpoint + '?days=30');
  assert.equal(response.status(), 200);
  assert.match(response.headers()['cache-control'], /private.*no-store/);
  const isolated = await response.json();
  assert.ok(isolated.features.length >= 10, 'The isolated registry must describe system and application automations.');
  assert.ok(isolated.features.every(feature => !feature.canEdit && !feature.canRun));
  assert.deepEqual(isolated.runs, []);
  assert.deepEqual(isolated.daily, []);
  assert.equal((await context.request.get(endpoint + '?days=8')).status(), 400);
  assert.equal((await context.request.get(endpoint, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status(), 403);
  assert.equal((await context.request.post(endpoint, { headers: { Origin: origin }, data: {
    action: 'save', featureId: 'technology-review', revision: 'default', setting: { enabled: false, startAt: null, frequency: 'daily' },
  } })).status(), 403, 'Isolated settings must never pause a real automation.');
  assert.equal((await context.request.post(endpoint, { headers: { Origin: origin }, data: {
    action: 'run', featureId: 'technology-review', revision: 'default',
  } })).status(), 403, 'Isolated settings must never dispatch a real automation.');

  // Exercise the actual settings client with deterministic, isolated provider
  // fixtures and verify that the accepted command is distinct from its receipt.
  const fixture = await context.newPage();
  /** @type {import('../src/lib/automation-settings').AutomationFeature} */
  const technology = {
    id: 'technology-review', name: 'Technology stack review', category: 'System maintenance', purpose: 'Review supported versions.',
    provider: 'GitHub Actions', trigger: 'Daily at 9:05 AM PH', control: 'schedule', enabled: true,
    setting: { enabled: true, startAt: null, frequency: 'daily' }, revision: 'default', status: 'enabled',
    reason: 'Using inherited schedule.', canEdit: true, canRun: true,
  };
  /** @type {import('../src/lib/automation-settings').AutomationFeature} */
  const booking = {
    id: 'booking-notifications', name: 'Booking owner alerts', category: 'Notifications', purpose: 'Send booking owner emails.',
    provider: 'Cal.com / Gmail', trigger: 'Verified booking webhook', control: 'toggle', enabled: false,
    setting: { enabled: false, startAt: null, frequency: 'once' }, revision: null, status: 'paused',
    reason: 'Paused by owner.', canEdit: true, canRun: false, workLabel: 'Booking notifications sent',
  };
  /** @type {import('../src/lib/automation-settings').AutomationFeature} */
  const security = {
    id: 'security-audit', name: 'Security advisory monitor', category: 'System maintenance', purpose: 'Detect vulnerabilities.',
    provider: 'GitHub Actions', trigger: 'Daily and main changes', control: 'protected', enabled: true,
    setting: null, status: 'needs-review', reason: 'Blocking findings require review.', canEdit: false, canRun: false,
  };
  const now = new Date().toISOString();
  const todayPH = new Date(Date.parse(now) + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const features = [technology, booking, security];
  /** @type {import('../src/lib/automation-settings').AutomationDaily[]} */
  const daily = [
    { day: todayPH, featureId: technology.id, success: 12, failed: 3, blocked: 1, waiting: 4, skipped: 2, canceled: 1,
      running: 0, unknown: 1, durationMs: 960_000, durationCount: 16 },
    { day: todayPH, featureId: booking.id, success: 2, failed: 0, blocked: 0, waiting: 0, skipped: 0, canceled: 0,
      running: 0, unknown: 0, durationMs: 120_000, durationCount: 2, workCount: 8, workCountRuns: 2 },
  ];
  /** @type {import('../src/lib/automation-settings').AutomationRun[]} */
  const runs = [{ id: 'fixture-history', featureId: technology.id, startedAt: now, outcome: 'failed', reason: 'Fixture failure.' }];
  const saveReceipt = '5f8c921c-888c-40a1-8a5a-79d48c38be81';
  const runReceipt = '6d9d831d-999d-41b2-9b6b-80e59d49cf92';
  const differentReceipt = '7e0e942e-000e-42c3-8c7c-91f60e50da03';
  const requestedDays = [];
  const commands = [];
  /** @type {import('../src/lib/automation-settings').AutomationSetting} */
  const schedule = { enabled: true, startAt: '2027-01-03T05:30:00.000Z', frequency: 'weekly' };
  try {
    await fixture.route(url => url.origin === origin && url.pathname === '/_cms/system-updates/automations', async intercepted => {
      if (intercepted.request().method() === 'GET') {
        const days = Number(new URL(intercepted.request().url()).searchParams.get('days'));
        requestedDays.push(days);
        return intercepted.fulfill({ json: { generatedAt: now, days, features, daily, runs,
          coverage: 'Isolated known daily aggregates and recent execution fixtures.', warnings: [] } });
      }
      const command = intercepted.request().postDataJSON();
      commands.push(command);
      if (command.action === 'save' && command.featureId === technology.id) {
        assert.deepEqual(command, { action: 'save', featureId: technology.id, setting: schedule, revision: 'default' });
        technology.setting = schedule;
        technology.revision = differentReceipt;
        return intercepted.fulfill({ status: 202, json: { accepted: true, pending: true, requestId: saveReceipt, runId: 100,
          message: 'Fixture schedule accepted.' } });
      }
      if (command.action === 'save' && command.featureId === booking.id) {
        assert.deepEqual(command, { action: 'save', featureId: booking.id, revision: null,
          setting: { enabled: true, startAt: null, frequency: 'once' } });
        booking.enabled = true;
        booking.setting = { enabled: true, startAt: null, frequency: 'once' };
        booking.revision = differentReceipt;
        booking.status = 'enabled';
        return intercepted.fulfill({ json: { accepted: true, pending: false, message: 'Fixture settings saved.' } });
      }
      assert.deepEqual(command, { action: 'run', featureId: technology.id, revision: saveReceipt });
      runs.unshift({ id: 'unrelated-run', featureId: technology.id, startedAt: new Date().toISOString(),
        outcome: 'success', requestId: differentReceipt, reason: 'Unrelated scheduled activity.' });
      return intercepted.fulfill({ status: 202, json: { accepted: true, pending: true, requestId: runReceipt, runId: 101,
        message: 'Fixture run accepted.' } });
    });
    await fixture.setViewportSize({ width: 390, height: 844 });
    await visit(fixture, '/_cms/system-updates#automation-settings-title');
    const panel = fixture.locator('[data-automation-dashboard]');
    await panel.locator('[data-automation-content]').waitFor({ state: 'visible' });
    const analytics = panel.locator('[data-automation-analytics-metrics]');
    assert.match(await analytics.innerText(), /Observed runs\s+26/);
    assert.match(await analytics.innerText(), /77.8%/);
    assert.equal(await panel.locator('[data-automation-history] li').count(), 1,
      'Reported daily counts must not be limited to the recent execution list.');
    assert.ok(await panel.locator('.automation-chart-bar').count() > 0);
    await panel.locator('[data-automation-days]').selectOption('7');
    await analytics.getByText('Past 7 days', { exact: true }).waitFor();
    await panel.locator('[data-automation-days]').selectOption('90');
    await analytics.getByText('Past 90 days', { exact: true }).waitFor();
    assert.ok([7, 30, 90].every(period => requestedDays.includes(period)));
    await panel.locator('[data-automation-history-category]').selectOption(booking.id);
    await analytics.getByText('Booking notifications sent', { exact: true }).waitFor();
    assert.match(await analytics.innerText(), /Booking notifications sent\s+8\s+Across 2 measured executions/);
    await panel.locator('[data-automation-history-category]').selectOption('');
    assert.equal(await analytics.getByText('Booking notifications sent', { exact: true }).count(), 0,
      'Different business units must not be pooled across automations.');

    const scheduleRow = panel.locator(`[data-automation-feature="${technology.id}"]`);
    await scheduleRow.locator(':scope > summary').press('Enter');
    await scheduleRow.getByLabel('Start date', { exact: true }).fill('2027-01-03');
    await scheduleRow.getByLabel('Run time (PH)', { exact: true }).fill('13:30');
    await scheduleRow.getByLabel('Frequency', { exact: true }).selectOption('weekly');
    await scheduleRow.getByRole('button', { name: 'Save settings', exact: true }).click();
    await scheduleRow.locator('.automation-pending').waitFor({ state: 'visible' });
    assert.match(await scheduleRow.locator('.automation-pending').innerText(), /Fixture schedule accepted/);
    assert.ok(await scheduleRow.getByRole('switch').isDisabled(), 'A different receipt must leave the setting unconfirmed.');
    technology.revision = saveReceipt;
    await panel.locator('[data-automation-refresh]').click();
    await scheduleRow.locator('.automation-pending').waitFor({ state: 'hidden' });
    assert.ok(await scheduleRow.getByRole('switch').isEnabled());
    await scheduleRow.getByLabel('Start date', { exact: true }).waitFor();
    assert.equal(await scheduleRow.getByLabel('Start date', { exact: true }).inputValue(), '2027-01-03');
    assert.equal(await scheduleRow.getByLabel('Run time (PH)', { exact: true }).inputValue(), '13:30',
      'The requested Philippines time must round-trip from UTC.');

    const bookingRow = panel.locator(`[data-automation-feature="${booking.id}"]`);
    await bookingRow.locator(':scope > summary').press('Enter');
    await bookingRow.getByRole('switch').check();
    assert.equal(await bookingRow.getByLabel('Start date', { exact: true }).count(), 0,
      'Verified event-triggered notifications use their event trigger instead of a fabricated calendar.');
    await bookingRow.getByRole('button', { name: 'Save settings', exact: true }).click();
    await bookingRow.locator('summary').getByText('Configuration: On', { exact: true }).waitFor();
    const securityRow = panel.locator(`[data-automation-feature="${security.id}"]`);
    await securityRow.locator(':scope > summary').press('Enter');
    assert.equal(await securityRow.getByRole('switch').count(), 0);
    assert.equal(await securityRow.getByRole('button', { name: 'Run now', exact: true }).count(), 0);

    fixture.once('dialog', dialog => dialog.accept());
    await scheduleRow.getByRole('button', { name: 'Run now', exact: true }).click();
    await scheduleRow.locator('.automation-pending').waitFor({ state: 'visible' });
    assert.match(await scheduleRow.locator('.automation-pending').innerText(), /Fixture run accepted/);
    assert.ok(await scheduleRow.getByRole('button', { name: 'Run now', exact: true }).isDisabled(),
      'Unrelated provider activity must not confirm the requested execution.');
    runs.unshift({ id: 'exact-run', featureId: technology.id, startedAt: new Date().toISOString(),
      outcome: 'running', requestId: runReceipt, reason: 'Exact requested execution.' });
    await panel.locator('[data-automation-refresh]').click();
    await scheduleRow.locator('.automation-pending').waitFor({ state: 'hidden' });
    assert.ok(await scheduleRow.getByRole('button', { name: 'Run now', exact: true }).isEnabled());
    assert.equal(commands.length, 3);
    for (const width of [1280, 390, 320]) {
      await fixture.setViewportSize({ width, height: 844 });
      assert.ok(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2),
        `Automation controls and charts must fit the ${width}px viewport.`);
    }
  } finally {
    await fixture.close();
  }
  console.log('[QA] Automation Settings registry, scheduling, switches, protected controls, daily analytics, receipt correlation and mobile layout verified.');
}

async function verifyGlobalSettingsCategories(page, rowHeight) {
  const nav = page.getByRole('navigation', { name: 'Settings categories' });
  const expected = ['Brand', 'SEO', 'Legal information', 'Article categories', 'Theme', 'Breadcrumbs',
    'Colors', 'Typography', 'Page layout', 'Buttons', 'Contact', 'Policies'];
  await nav.getByRole('button', { name: 'Policies', exact: true }).waitFor({ state: 'visible' });
  const rows = nav.getByRole('button');
  assert.deepEqual(await rows.evaluateAll(buttons => buttons.map(button => button.innerText.trim())), expected,
    'Global Settings categories are missing or in the wrong order.');

  const icons = [];
  for (const row of await rows.all()) {
    icons.push(await assertCompactMenuRow(row));
    const style = await row.evaluate(element => {
      const rowStyle = getComputedStyle(element);
      const labelStyle = getComputedStyle(element.querySelector('span') ?? element);
      return { label: element.innerText.trim(), height: element.getBoundingClientRect().height,
        fontSize: labelStyle.fontSize, lineHeight: labelStyle.lineHeight, fontWeight: labelStyle.fontWeight,
        gap: rowStyle.columnGap, radius: rowStyle.borderRadius };
    });
    assert.ok(Math.abs(style.height - rowHeight) <= 0.5, `${style.label} category row is ${style.height}px tall.`);
    assert.deepEqual([style.fontSize, style.lineHeight, style.fontWeight, style.gap, style.radius],
      ['14px', '20px', '500', '9px', '6px'], `${style.label} category typography and layout differ from the compact sidebar.`);
    await assertControlContrast(row, `Global Settings ${style.label}`);
  }
  assert.equal(new Set(icons).size, expected.length, 'Global Settings categories must have distinct icons.');
  assert.ok(await nav.evaluate(element => element.scrollWidth <= element.clientWidth + 1 &&
    document.documentElement.scrollWidth <= innerWidth + 2), 'Global Settings navigation scrolls horizontally.');
  return nav;
}

// Confirm every selectable packaged font has a working face and local asset.
// The wider sample exercises available subsets while permitting ordinary
// browser fallback for a glyph that the published font family does not cover.
async function verifyPackagedFonts(page) {
  const fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    const bothStyles = ['DM Sans Variable', 'Inter Variable', 'JetBrains Mono Variable', 'Lora Variable',
      'Montserrat Variable', 'Playfair Display Variable', 'Roboto Variable', 'Source Serif 4 Variable', 'Work Sans Variable'];
    const faces = [
      ...bothStyles.flatMap(family => ['normal', 'italic'].map(style => ({ family, style, weights: [400, 700] }))),
      ...['Manrope Variable', 'Space Grotesk Variable'].map(family => ({ family, style: 'normal', weights: [400, 700] })),
      { family: 'Poppins', style: 'normal', weights: [400, 600, 700, 800] },
      { family: 'Poppins', style: 'italic', weights: [400, 700] },
      { family: 'Instrument Serif', style: 'italic', weights: [400] },
    ];
    const failed = [];
    for (const { family, style, weights } of faces) {
      for (const weight of weights) {
        const declaration = style + ' ' + weight + ' 16px "' + family + '"';
        const loaded = await document.fonts.load(declaration, 'DALAYON 0123').catch(() => []);
        if (!loaded.some(font => font.status === 'loaded' && font.family.replace(/^["']|["']$/g, '') === family))
          failed.push(family + ' ' + style + ' ' + weight);
        await document.fonts.load(declaration, 'Ññ Café ₱').catch(() => { failed.push(family + ' subset'); });
      }
    }
    const assets = new Set();
    function collect(rules, base) {
      for (const rule of rules) {
        if (rule.type === CSSRule.FONT_FACE_RULE) {
          for (const match of rule.style.getPropertyValue('src').matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
            const url = new URL(match[1], base);
            if (url.origin === location.origin) assets.add(url.href);
          }
        } else if (rule.cssRules) collect(rule.cssRules, base);
      }
    }
    for (const sheet of document.styleSheets) {
      if (!sheet.href || new URL(sheet.href).origin === location.origin) collect(sheet.cssRules, sheet.href || location.href);
    }
    const assetList = [...assets];
    for (let index = 0; index < assetList.length; index += 12) {
      await Promise.all(assetList.slice(index, index + 12).map(async asset => {
        try {
          const response = await fetch(asset, { cache: 'force-cache' });
          if (!response.ok) failed.push(new URL(asset).pathname + ' HTTP ' + response.status);
          await response.body?.cancel().catch(() => {});
        } catch { failed.push(new URL(asset).pathname); }
      }));
    }
    return { combinations: faces.reduce((count, face) => count + face.weights.length, 0),
      assets: assets.size, failed };
  });
  assert.ok(fonts.assets >= 13, 'The local packaged typography assets are missing.');
  assert.deepEqual(fonts.failed, [], 'One or more selectable site fonts or font assets failed to load.');
  console.log(`[QA] ${fonts.combinations} packaged font/style/weight combinations and ${fonts.assets} local font assets verified.`);
}

async function publicSmokeChecks() {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const context = await isolatedContext(viewport);
    try {
      const page = await context.newPage();
      for (const route of ['/', '/contact/', '/services/', '/book/']) {
        await visit(page, route);
        const layout = await page.evaluate(() => ({
          title: document.title.trim(), width: document.documentElement.scrollWidth, viewport: innerWidth,
          heading: Boolean(document.querySelector('main h1')), main: Boolean(document.querySelector('main')),
        }));
        assert.ok(layout.title && layout.main && layout.heading, `${engine}: ${route} lacks main page content.`);
        assert.ok(layout.width <= layout.viewport + 2,
          `${engine}: ${route} has horizontal overflow at ${viewport.width}px.`);
      }
      await visit(page, '/contact/');
      assert.ok(await page.locator('form.contact-form').first().isVisible(), `${engine}: contact form is missing.`);
      assert.equal(await page.locator('form.contact-form').first().evaluate(form => form.checkValidity()), false);
      await visit(page, '/services/');
      const finder = page.locator('dalayon-service-finder select');
      const options = await finder.locator('option').evaluateAll(items => items.map(item => item.value).filter(Boolean));
      assert.ok(options.length >= 2, `${engine}: service options missing.`);
      await finder.selectOption(options[0]);
      assert.equal(await page.locator('dalayon-service-finder a').first().getAttribute('href'), options[0]);
      console.log(`[QA] ${engine}: four public routes, forms and service navigation at ${viewport.width}px passed.`);
    } finally { await context.close(); }
  }
}

async function fontChecks() {
  const context = await isolatedContext({ width: 1440, height: 900 });
  try {
    const page = await context.newPage();
    await visit(page, '/');
    await verifyPackagedFonts(page);
  } finally { await context.close(); }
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
  const policyStates = new Map();
  for (const file of draftFiles.filter((item) => item.endsWith('.json'))) {
    const content = JSON.parse(await readFile(join('src/content/site-pages', file), 'utf8'));
    if (file === 'privacy-policy.json') policyIsDraft = content.draft ?? true;
    if (['privacy-policy.json', 'terms.json'].includes(file)) policyStates.set('/' + file.slice(0, -5) + '/', content.draft ?? true);
    if (content.draft ?? true) assert.ok(!routeKeys.has('/' + file.slice(0, -5)), 'A draft page was exported publicly.');
  }
  const sitemapFiles = (await readdir(dist)).filter((file) => /^sitemap-\d+\.xml$/.test(file));
  assert.ok(sitemapFiles.length && (await readFile(join(dist, 'robots.txt'), 'utf8')).includes('https://qa.dalayon.invalid/sitemap-index.xml'),
    'Production metadata must include the XML sitemap.');
  const sitemap = (await Promise.all(sitemapFiles.map((file) => readFile(join(dist, file), 'utf8')))).join('');
  assert.ok(!sitemap.includes('qa-update-fixture') && !sitemap.includes('/_cms/') && !sitemap.includes('/admin/'),
    'The sitemap includes a private URL.');
  for (const [path, draft] of policyStates) {
    assert.equal(sitemap.includes('https://qa.dalayon.invalid' + path), !draft, 'Policy sitemap visibility is incorrect.');
    assert.equal(routeKeys.has(pathKey(path)), !draft, 'Policy route visibility is incorrect.');
  }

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
      for (const [path, draft] of policyStates) {
        if (draft) assert.ok(!info.links.some((href) => href && new URL(href, origin + route).pathname === path),
          `Draft policy ${path} exposed on ${route}.`);
        else assert.equal(await page.locator(`footer a[href="${path}"]`).count(), 1, `Approved policy ${path} must have one footer link on ${route}.`);
      }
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
  await verifyPackagedFonts(page);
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
  if (!policyIsDraft) assert.ok(await page.locator('.booking-links a[href="/privacy-policy/"]').count(), 'Booking privacy notice missing.');
  for (const [path, draft] of policyStates) {
    if (draft) await visit(page, path, 404);
    else {
      await visit(page, path);
      if (process.env.QA_APPROVED_POLICY_FIXTURE) assert.ok(await page.getByText('Synthetic approved QA legal copy.', { exact: true }).count(), 'Approved fixture policy body missing.');
      assert.ok(await page.locator('.policy-details').getByText('Effective date').count(), 'Policy effective date missing.');
      assert.ok(await page.locator('.policy-details a[href^="mailto:"]').count(), 'Policy contact missing.');
    }
  }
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
  const privacyFile = resolve('src/content/site-pages/privacy-policy.json');
  const legalSettingsFile = resolve('src/content/settings/site.json');
  const original = await readFile(fixtureFile, 'utf8');
  const originalPrivacy = await readFile(privacyFile, 'utf8');
  const originalLegalSettings = await readFile(legalSettingsFile, 'utf8');
  const title = 'QA saved title ' + Date.now();
  async function waitForSavedDocument(file, matches) {
    const deadline = Date.now() + 30_000;
    let pendingRead;
    for (;;) {
      let data;
      try {
        data = JSON.parse(await readFile(file, 'utf8'));
        pendingRead = undefined;
      } catch (error) {
        if (!(error instanceof SyntaxError) && error?.code !== 'ENOENT') throw error;
        pendingRead = error;
      }
      if (data && matches(data)) return data;
      if (Date.now() >= deadline) throw new Error('TinaCMS did not persist the expected disposable document: ' + file, { cause: pendingRead });
      await new Promise(resolve => setTimeout(resolve, 250));
    }
  }
  try {
    await visit(page, '/_cms/pages/qa-update-fixture?standalone');
    assert.equal(await page.title(), 'QA update fixture | DALAYON');
    assert.ok(await page.locator('[data-standalone-preview]').count(), 'Saved draft preview is missing.');
    const draftHero = page.locator('[data-standalone-preview] .hero');
    const draftLink = draftHero.getByRole('link', { name: 'QA service link', exact: true });
    assert.equal(await draftLink.getAttribute('href'), '/services/', 'Custom button destination did not render.');
    assert.ok(await draftLink.evaluate(link => link.classList.contains('button-link')), 'Custom link-style button did not render.');
    const heroMargins = () => draftHero.evaluate(hero => {
      const style = getComputedStyle(hero);
      return [style.getPropertyValue('--hero-margin-top').trim(), style.marginBlockEnd];
    });
    assert.deepEqual(await heroMargins(), ['17px', '80px'], 'Custom desktop section margins did not render.');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.deepEqual(await heroMargins(), ['17px', '0px'], 'Mobile section margin inheritance or explicit zero is broken.');
    await page.setViewportSize({ width: 1440, height: 900 });
    console.log('[QA] Custom responsive section margins and button style/destination verified.');
    await visit(page, '/admin/index.html#/~/_cms/home');
    const enter = page.getByRole('button', { name: 'Enter Edit Mode', exact: true });
    await enter.waitFor({ state: 'visible' });
    await enter.click();
    await page.locator('#tina-iframe').waitFor();
    const frame = page.frameLocator('#tina-iframe');
    await frame.locator('main').first().waitFor();
    const deepLinkPage = await context.newPage();
    try {
      const route = '/_cms/privacy-retention';
      const managedHash = '#/~' + route;
      const endpointRequests = [];
      deepLinkPage.on('request', request => {
        const url = new URL(request.url());
        if (url.pathname.startsWith(route + '/')) endpointRequests.push(url);
      });
      await visit(deepLinkPage, '/admin/index.html' + managedHash + '?qa=1');
      const deepLinkFrame = deepLinkPage.frameLocator('#tina-iframe');
      const syntheticWorkspace = deepLinkFrame.locator('#privacy-workspace[data-qa="true"]');
      await syntheticWorkspace.waitFor();
      await deepLinkFrame.getByText('Isolated test mode', { exact: true }).waitFor();
      await deepLinkPage.waitForFunction(hash => location.hash === hash, managedHash + '?qa=1');
      assert.equal(await syntheticWorkspace.evaluate(() => location.search), '?qa=1');
      assert.ok(endpointRequests.length > 0 && endpointRequests.every(url => url.searchParams.get('qa') === '1'),
        'A direct synthetic email link made a managed privacy request.');

      // The actual mode switch is only rendered on hosted builds; reproduce its navigation in local QA.
      await syntheticWorkspace.evaluate((_, destination) => location.assign(destination), route);
      const managedWorkspace = deepLinkFrame.locator('#privacy-workspace[data-qa="false"]');
      await managedWorkspace.waitFor();
      await deepLinkFrame.getByText('Isolated test mode', { exact: true }).waitFor();
      await deepLinkPage.waitForFunction(hash => location.hash === hash, managedHash);
      assert.equal(await managedWorkspace.evaluate(() => location.search), '', 'Returning to managed records retained the synthetic query.');
      console.log('[QA] Synthetic privacy email deep link and return to managed route verified.');
    } finally {
      await deepLinkPage.close();
    }
    await page.locator('[data-dalayon-preview-modes]').waitFor();
    await page.locator('[data-dalayon-preview-modes]').getByRole('button', { name: 'Mobile', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[data-dalayon-preview-viewport]')?.getAttribute('data-dalayon-preview-viewport') === 'mobile');
    assert.ok((await page.locator('#tina-iframe').boundingBox()).width <= 430, 'Mobile TinaCMS preview did not resize.');
    await page.locator('[data-dalayon-preview-modes]').getByRole('button', { name: 'Desktop', exact: true }).click();
    const historyToolbar = page.locator('[data-dalayon-preview-history]');
    for (const name of ['Undo', 'Redo']) {
      const action = historyToolbar.getByRole('button', { name, exact: true });
      await assertControlContrast(action, `Editor ${name} icon`, { minimum: 3, disabled: true, icon: true });
    }
    const resetButton = page.getByRole('button', { name: 'Reset', exact: true }).filter({ visible: true }).first();
    await assertControlContrast(resetButton, 'Editor Reset', { disabled: true });

    const policiesHash = '#/~/_cms/policies';
    const policiesLink = page.locator(`a[href="${policiesHash}"]:visible`).first();
    if (!(await policiesLink.isVisible())) await page.getByRole('button', { name: 'Open navigation menu' }).click();
    await policiesLink.waitFor({ state: 'visible' });
    const drawer = await verifyMenuDrawer(page);
    const homepageMenu = drawer.getByRole('link', { name: 'Homepage', exact: true });
    const pagesMenu = drawer.getByRole('link', { name: 'Pages', exact: true });
    assert.equal(await homepageMenu.getAttribute('aria-current'), 'page', 'The active Homepage menu item is not identified.');
    assert.notEqual(await homepageMenu.evaluate(link => getComputedStyle(link).backgroundColor),
      await pagesMenu.evaluate(link => getComputedStyle(link).backgroundColor), 'The active menu item is not visually distinct.');
    await homepageMenu.focus();
    await page.keyboard.press('Tab');
    assert.ok(await pagesMenu.evaluate(link => document.activeElement === link && link.matches(':focus-visible') &&
      getComputedStyle(link).outlineStyle !== 'none' && parseFloat(getComputedStyle(link).outlineWidth) >= 2),
    'Keyboard navigation needs a visible focus indicator on the compact menu.');
    // Close the drawer before changing the viewport so Tina can settle its responsive editor.
    await drawer.locator(':scope > div:first-child > button').click();
    await drawer.waitFor({ state: 'hidden' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('[data-dalayon-mobile-view]').waitFor({ state: 'attached' });
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    const mobileDrawer = await verifyMenuDrawer(page);
    await mobileDrawer.locator(':scope > div:first-child > button').click();
    await mobileDrawer.waitFor({ state: 'hidden' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('[data-dalayon-mobile-view]').waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    await policiesLink.waitFor({ state: 'visible' });
    console.log('[QA] Compact desktop and mobile drawer, all collection and native options, icon accessibility and keyboard focus verified.');
    assert.ok(await policiesLink.evaluate(link => Boolean(link.closest('li')?.previousElementSibling?.querySelector('a[data-dalayon-editor-collection="siteSettings"]'))),
      'Policies must be next to Global Settings in the main menu.');
    await policiesLink.click();
    const waitForPolicies = async () => {
      await page.waitForFunction(target => location.hash.split('?')[0] === target, policiesHash);
      await frame.getByRole('heading', { name: 'Policies', exact: true }).waitFor({ state: 'visible' });
      await page.locator('nav[data-dalayon-global-tool-navigation]:visible').locator(`a[aria-current="page"][href="${policiesHash}"]`).waitFor({ state: 'visible' });
    };
    await waitForPolicies();
    await verifyToolMenuPanels(page);
    await assertControlContrast(frame.getByRole('link', { name: 'Refresh status' }), 'Policies refresh', { boundary: true });
    const privacyLink = page.locator('nav[data-dalayon-global-tool-navigation]:visible a[data-dalayon-editor-collection="privacyRetention"]');
    const reviewBadge = privacyLink.locator('[data-dalayon-privacy-count]');
    await reviewBadge.waitFor({ state: 'visible' });
    assert.match(await reviewBadge.innerText(), /^\d+\+?$/, 'The fixture sidebar must show the review notification count.');
    assert.match(await privacyLink.getAttribute('aria-label') ?? '', /Privacy & retention, .*need review/);
    await assertControlContrast(reviewBadge, 'Privacy review notification count');
    await privacyLink.click();
    await frame.getByRole('heading', { name: 'Privacy & retention', exact: true }).waitFor();
    assert.equal(await privacyLink.getAttribute('aria-current'), 'page');
    const dashboardCount = frame.locator('#review-attention-count');
    await dashboardCount.filter({ hasText: /\d+/ }).waitFor();
    const loadedCount = (await dashboardCount.innerText()).trim();
    assert.equal((await reviewBadge.innerText()).replace(/\+$/, ''), loadedCount,
      'The managed editor sidebar and dashboard must show the same review count.');
    await verifyToolMenuPanels(page);
    await page.locator('nav[data-dalayon-global-tool-navigation]:visible').getByRole('link', { name: 'Policies', exact: true }).click();
    await waitForPolicies();
    const policyEntries = frame.locator('article.policy');
    assert.equal(await policyEntries.count(), 2, 'The dedicated policy list must contain exactly the two existing documents.');
    const policyRoutes = [['Privacy Policy', '/_cms/pages/privacy-policy'], ['Terms & Conditions', '/_cms/pages/terms']];
    for (const [label, route] of policyRoutes) {
      const card = policyEntries.filter({ has: frame.getByRole('heading', { name: label, exact: true }) });
      await card.getByText('Draft', { exact: true }).waitFor({ state: 'visible' });
      await card.getByText('Required', { exact: true }).waitFor({ state: 'visible' });
      assert.equal(await card.getByRole('link', { name: `Edit ${label}` }).getAttribute('href'), `/admin/index.html#/~${route}`);
      await card.locator('summary').click();
      assert.ok((await card.locator('details ul').innerText()).includes('Confirm'), `${label} missing shared legal review issues.`);
      await card.locator('summary').click();
      const [preview] = await Promise.all([page.waitForEvent('popup'), card.getByRole('link', { name: `Preview ${label}` }).click()]);
      await preview.locator('[data-standalone-preview]').waitFor({ state: 'visible' });
      assert.equal(new URL(preview.url()).pathname, route);
      await preview.getByRole('heading', { name: label, exact: true }).first().waitFor({ state: 'visible' });
      await preview.close();
    }
    const policyRefresh = frame.getByRole('link', { name: 'Refresh status' });
    const policyStatusRoute = '**/_cms/policies';
    let releasePolicyStatus;
    const delayedPolicyStatus = new Promise(resolve => { releasePolicyStatus = resolve; });
    await page.route(policyStatusRoute, async intercepted => {
      await delayedPolicyStatus;
      await intercepted.fulfill({ status: 503, body: 'Synthetic policy status failure.' });
    });
    try {
      await policyRefresh.click();
      await frame.locator('[data-editor-feedback="pending"]').getByText('Refreshing saved policy and legal details…', { exact: true }).waitFor();
      assert.equal(await policyRefresh.getAttribute('aria-busy'), 'true');
    } finally {
      releasePolicyStatus();
    }
    const policyRefreshFailure = frame.locator('[data-editor-feedback="failed"]').filter({ hasText: 'Policy status refresh failed.' });
    await policyRefreshFailure.waitFor();
    assert.equal(await policyRefresh.getAttribute('aria-busy'), null);
    assert.equal(await policyEntries.count(), 2, 'A failed refresh must keep the previously displayed policy status.');
    await policyRefreshFailure.getByRole('button', { name: 'Dismiss notification' }).click();
    await page.unroute(policyStatusRoute);
    await policyRefresh.click();
    const policyRefreshSuccess = frame.locator('[data-editor-feedback="success"]').filter({ hasText: 'Saved policy and legal details refreshed.' });
    await policyRefreshSuccess.waitFor();
    await policyRefreshSuccess.getByRole('button', { name: 'Dismiss notification' }).click();
    await waitForPolicies();
    await frame.getByRole('link', { name: 'Edit Privacy Policy' }).click();
    await page.waitForFunction(() => location.hash.split('?')[0] === '#/~/_cms/pages/privacy-policy');
    const policySettings = page.getByRole('button', { name: 'Page settings', exact: true });
    await policySettings.waitFor({ state: 'visible' });
    if ((await policySettings.getAttribute('aria-expanded')) !== 'true') await policySettings.click();
    await page.getByRole('group', { name: 'Policy information', exact: true }).waitFor({ state: 'visible' });
    await page.getByLabel('Effective date', { exact: true }).waitFor({ state: 'visible' });
    await page.getByLabel('Last reviewed date', { exact: true }).waitFor({ state: 'visible' });
    for (const name of ['Effective date', 'Last reviewed date']) {
      await assertControlContrast(page.getByLabel(name, { exact: true }).filter({ visible: true }).first(), `Policy ${name}`, { boundary: true });
    }
    const testEffectiveDate = '2026-08-10';
    await page.getByLabel('Effective date', { exact: true }).fill(testEffectiveDate);
    const savePolicy = page.getByRole('button', { name: /^Save(?: page)?$/i }).first();
    await savePolicy.click();
    const savedPolicy = await waitForSavedDocument(privacyFile, data => data.policy?.effectiveDate === testEffectiveDate);
    assert.equal(savedPolicy.draft, true, 'Editing policy metadata must preserve its draft state.');
    if (!(await policiesLink.isVisible())) await page.getByRole('button', { name: 'Open navigation menu' }).click();
    await policiesLink.click();
    await waitForPolicies();
    const dateText = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(testEffectiveDate + 'T00:00:00Z'));
    await policyEntries.filter({ has: frame.getByRole('heading', { name: 'Privacy Policy', exact: true }) }).getByText(dateText, { exact: true }).waitFor({ state: 'visible' });
    await frame.getByRole('link', { name: 'Manage details' }).click();
    await page.waitForFunction(() => location.hash === '#/~/_cms/settings?group=legal');
    await page.getByLabel('Registered company or legal entity name', { exact: true }).waitFor({ state: 'visible' });
    await page.getByLabel('Privacy contact email', { exact: true }).waitFor({ state: 'visible' });
    await page.getByLabel('Legal contact email', { exact: true }).waitFor({ state: 'visible' });
    await assertControlContrast(page.getByLabel('Registered company or legal entity name', { exact: true }), 'Global Settings company name', { boundary: true });
    const testCompanyName = 'QA Legal Settings Fixture';
    await page.getByLabel('Registered company or legal entity name', { exact: true }).fill(testCompanyName);
    await Promise.all([
      page.locator('[data-dalayon-save-status]').filter({ hasText: /^Changes saved$/ }).waitFor({ state: 'visible' }),
      page.getByRole('button', { name: /^Save(?: settings)?$/i }).first().click(),
    ]);
    await waitForSavedDocument(legalSettingsFile, data => data.legal?.companyName === testCompanyName);
    await page.getByRole('button', { name: 'Policies', exact: true }).click();
    await waitForPolicies();
    await frame.locator('.legal-fields > div').filter({ hasText: 'Registered company name' }).getByText('Entered', { exact: true }).waitFor({ state: 'visible' });
    assert.equal(await frame.getByText('Draft', { exact: true }).count(), 2, 'Saving shared legal information prematurely changed policy readiness.');
    const mobileHub = await context.newPage();
    await mobileHub.setViewportSize({ width: 390, height: 844 });
    await visit(mobileHub, '/_cms/policies');
    assert.ok(await mobileHub.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Policies dashboard scrolls horizontally at mobile width.');
    await mobileHub.getByRole('link', { name: 'Edit Privacy Policy' }).waitFor({ state: 'visible' });
    await mobileHub.getByRole('link', { name: 'Manage details' }).waitFor({ state: 'visible' });
    await mobileHub.close();
    console.log('[QA] Policies hub navigation, draft statuses, private previews, native policy and legal settings, and responsive dashboard verified.');

    // Fixed policy documents retain their canonical URLs in the generic Pages collection and native Admin routes.
    await page.evaluate(() => { location.hash = '#/collections/sitePage/~'; });
    const normalPageActions = page.getByRole('button', { name: 'Actions for QA update fixture', exact: true });
    await normalPageActions.waitFor({ state: 'visible' });
    assert.equal(await normalPageActions.isDisabled(), false, 'Normal page actions were disabled by policy protection.');
    await assertControlContrast(normalPageActions, 'Collection row action icon', { minimum: 3, icon: true });
    await assertControlContrast(page.locator('input[name="search"]:visible').first(), 'Collection search placeholder', { placeholder: true });
    for (const [label] of policyRoutes) {
      const action = page.getByRole('button', { name: `Actions for ${label}`, exact: true });
      assert.equal(await action.isDisabled(), true,
        `${label} can be renamed or deleted via generic page actions.`);
      await assertControlContrast(action, `${label} protected action icon`, { minimum: 3, disabled: true, icon: true });
    }
    for (const [duplicate, route] of [['#/collections/duplicate/sitePage/~/privacy-policy', '/_cms/pages/privacy-policy'], ['#/collections/duplicate/sitePage/terms', '/_cms/pages/terms']]) {
      await page.evaluate(hash => { location.hash = hash; }, duplicate);
      await page.waitForFunction(expected => location.hash.split('?')[0] === '#/~' + expected, route);
      await frame.locator('main').first().waitFor();
    }
    await page.evaluate(() => { location.hash = '#/collections/edit/sitePage/~/privacy-policy'; });
    const visibleEffectiveDate = page.getByLabel('Effective date', { exact: true }).filter({ visible: true }).first();
    await visibleEffectiveDate.waitFor({ state: 'visible' });
    await page.evaluate(() => { location.hash = '#/collections/edit/sitePage/~/qa-update-fixture'; });
    await page.getByRole('button', { name: /^Save(?: page)?$/i }).first().waitFor({ state: 'visible' });
    await visibleEffectiveDate.waitFor({ state: 'hidden' });
    await visit(page, '/admin/index.html#/~/_cms/policies');
    await waitForPolicies();
    console.log('[QA] Fixed policy document actions and native Admin metadata verified.');

    // System Updates is a main menu utility with its own navigation, separate from the integration Apps.
    const apps = [['website-activity', 'Inquiries'], ['klaviyo', 'Klaviyo'], ['netlify-forms', 'Netlify Forms'], ['bookings', 'Bookings']];
    const systemHash = '#/~/_cms/system-updates';
    const initialLink = page.locator(`a[href="${systemHash}"]:visible`).first();
    // Return to an editable page to verify the main navigation placement of System Updates.
    await page.locator('nav[data-dalayon-global-tool-navigation]:visible').getByRole('link', { name: 'Global Settings', exact: true }).click();
    const categoryNav = await verifyGlobalSettingsCategories(page, 34);
    const brandCategory = categoryNav.getByRole('button', { name: 'Brand', exact: true });
    const seoCategory = categoryNav.getByRole('button', { name: 'SEO', exact: true });
    await brandCategory.focus();
    await page.keyboard.press('Tab');
    assert.ok(await seoCategory.evaluate(element => document.activeElement === element && element.matches(':focus-visible') &&
      getComputedStyle(element).outlineStyle !== 'none' && parseFloat(getComputedStyle(element).outlineWidth) >= 2),
    'Global Settings category keyboard navigation needs a visible focus indicator.');
    await page.keyboard.press('Enter');
    await page.getByRole('heading', { name: 'SEO', exact: true }).waitFor({ state: 'visible' });
    const description = page.getByLabel('Default meta description', { exact: true });
    await description.waitFor({ state: 'visible' });
    assert.equal(await description.evaluate(element => getComputedStyle(element).fontSize), '14px');
    assert.equal(await page.locator('[data-dalayon-global-settings-header] [data-dalayon-menu-icon]').getAttribute('data-dalayon-menu-icon'), 'seo');
    await categoryNav.locator('button[aria-current="true"]').filter({ hasText: /^SEO$/ }).waitFor({ state: 'visible' });
    // The existing outline buttons animate their hover and active colors.
    await page.waitForFunction(() => {
      const active = document.querySelector('nav[aria-label="Settings categories"] button[aria-current="true"]');
      return active && getComputedStyle(active).backgroundColor === 'rgb(228, 239, 254)';
    });
    assert.deepEqual(await seoCategory.evaluate(element => {
      const row = getComputedStyle(element);
      return [row.backgroundColor, row.color, getComputedStyle(element.querySelector('span') ?? element).fontWeight];
    }), ['rgb(228, 239, 254)', 'rgb(36, 79, 143)', '650'], 'The selected Global Settings category needs the shared active style.');
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();
    await page.getByRole('heading', { name: 'SEO', exact: true }).waitFor({ state: 'hidden' });
    await categoryNav.locator('button[aria-current="true"]').waitFor({ state: 'hidden' });
    assert.ok(await seoCategory.evaluate(element => document.activeElement === element),
      'Closing Global Settings should return focus to the selected category.');
    await page.locator('[data-dalayon-settings-panel]').waitFor({ state: 'detached' });

    // Start on a mobile viewport before Tina mounts its native responsive editor.
    const mobileSettingsContext = await isolatedContext({ width: 390, height: 844 });
    try {
      const mobileSettings = await mobileSettingsContext.newPage();
      await visit(mobileSettings, '/admin/index.html#/~/_cms/home');
      await mobileSettings.getByRole('button', { name: 'Enter Edit Mode', exact: true }).click();
      await mobileSettings.locator('#tina-iframe').waitFor({ state: 'attached' });
      await mobileSettings.locator('[data-dalayon-mobile-view]').waitFor({ state: 'attached' });
      await mobileSettings.getByRole('button', { name: 'Open navigation menu' }).click();
      await mobileSettings.getByRole('link', { name: 'Global Settings', exact: true }).click();
      const mobileViews = mobileSettings.getByRole('navigation', { name: 'Mobile editor views' });
      await mobileViews.getByRole('button', { name: 'Sections', exact: true }).click();
      await mobileSettings.locator('[data-dalayon-mobile-view="outline"]').waitFor({ state: 'attached' });
      const mobileCategoryNav = await verifyGlobalSettingsCategories(mobileSettings, 38);
      await mobileCategoryNav.getByRole('button', { name: 'Typography', exact: true }).click();
      await mobileSettings.locator('[data-dalayon-mobile-view="edit"]').waitFor({ state: 'attached' });
      await mobileSettings.getByLabel('Body font', { exact: true }).waitFor({ state: 'visible' });
      await mobileSettings.getByRole('button', { name: 'Close settings', exact: true }).click();
      await mobileSettings.locator('[data-dalayon-mobile-view="outline"]').waitFor({ state: 'attached' });
      await mobileCategoryNav.getByRole('button', { name: 'Typography', exact: true }).waitFor({ state: 'visible' });
    } finally { await mobileSettingsContext.close(); }
    console.log('[QA] All 12 Global Settings categories, compact desktop/mobile typography and icons, keyboard selection, and settings panel close verified.');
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
      await verifyToolMenuPanels(page);
    };
    await waitForSystem();
    await appNav.waitFor({ state: 'visible' });
    assert.deepEqual(await appNav.locator('a').evaluateAll(links => links.map(link => link.getAttribute('href'))), apps.map(([path]) => `#/~/_cms/apps/${path}`),
      'Only the four integration Apps should appear in Apps navigation.');
    assert.equal(await systemNav.locator('a').count(), 1, 'System navigation should contain its standalone System Updates entry.');
    assert.equal(await systemLink.locator('[data-dalayon-system-update-count]').count(), 1, 'System Updates must show a shared review notification badge.');
    await verifySystemUpdatesLayout(frame);
    const attentionSection = frame.getByRole('region', { name: 'Needs your attention' });
    await attentionSection.waitFor({ state: 'visible' });
    for (const link of await attentionSection.locator('a[href^="#"]').all()) {
      const href = await link.getAttribute('href');
      await followUpdateDashboardLink(frame, link);
      if (href === '#batch-title') await followUpdateDashboardLink(frame, frame.locator('nav[data-owner-update-navigation] a[href="#advanced-update-controls"]'));
    }
    await frame.getByRole('list', { name: 'Release preparation checklist' }).waitFor({ state: 'visible' });
    const attentionEndpoint = origin + '/_cms/system-updates/attention';
    const attentionResponse = await context.request.get(attentionEndpoint);
    assert.equal(attentionResponse.status(), 200);
    assert.match(attentionResponse.headers()['cache-control'], /private.*no-store/);
    const updateAttention = await attentionResponse.json();
    assert.ok(updateAttention.count === null || Number.isSafeInteger(updateAttention.count));
    assert.equal(typeof updateAttention.incomplete, 'boolean');
    if (updateAttention.computedAt === await attentionSection.getAttribute('data-system-update-attention')) {
      assert.equal(await attentionSection.getAttribute('data-attention-count'), updateAttention.count === null ? '' : String(updateAttention.count));
      assert.equal(await attentionSection.getAttribute('data-attention-incomplete'), String(updateAttention.incomplete));
    }
    assert.equal((await context.request.get(attentionEndpoint, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status(), 403);
    assert.equal(await frame.locator('[data-update-action]').count(), 0, 'Unconfigured local editor must use GitHub workflow links.');
    assert.equal((await context.request.post(origin + '/_cms/system-updates/action', { data: { action: 'owner-approve-version', name: 'astro', from: '7.5.3', to: '7.5.5' }, headers: { Origin: origin } })).status(), 403,
      'Isolated QA must never grant actual owner cloud permissions.');
    assert.equal((await context.request.post(origin + '/_cms/system-updates/action', { data: { action: 'prepare' }, headers: { Origin: origin } })).status(), 403,
      'Isolated QA must never dispatch a real update workflow.');
    await verifyAutomationSettingsControls(context);
    const releaseSection = frame.getByRole('region', { name: 'Release and recovery' });
    const releaseEligible = await releaseSection.getAttribute('data-release-eligible');
    if (releaseEligible === 'true') {
      assert.match(await releaseSection.getByRole('link', { name: 'Prepare release candidate' }).getAttribute('href'), /\/actions\/workflows\/prepare-system-release\.yml$/);
    } else {
      assert.ok(await releaseSection.getByRole('button', { name: 'Prepare release candidate' }).isDisabled(), 'Unverified or stale stage must not enable release preparation.');
    }
    assert.match(await releaseSection.getByRole('link', { name: 'Prepare recovery candidate' }).getAttribute('href'), /\/actions\/workflows\/prepare-system-recovery\.yml$/);
    const technologySection = frame.locator('section[data-technology-stack-state]');
    await technologySection.getByRole('heading', { name: 'Technology stack', exact: true }).waitFor({ state: 'visible' });
    assert.ok(['partial', 'verified', 'unavailable'].includes(await technologySection.getAttribute('data-technology-stack-state')));
    assert.match(await technologySection.getByRole('link', { name: 'View automatic stack review' }).getAttribute('href'), /\/actions\/workflows\/auto-review-technology\.yml$/);
    assert.match(await technologySection.getByRole('link', { name: 'Open Node runtime review' }).getAttribute('href'), /\/actions\/workflows\/review-node-runtime\.yml$/);
    assert.match(await technologySection.getByRole('link', { name: 'Open GitHub Actions review' }).getAttribute('href'), /\/actions\/workflows\/review-github-actions\.yml$/);
    if (await technologySection.getByRole('table', { name: 'Full-stack npm versions' }).count()) {
      for (const name of ['astro', 'react', 'typescript', '@netlify/blobs', 'tinacms']) {
        assert.equal(await technologySection.locator(`[data-stack-package="${name}"]`).count(), 1);
      }
    }
    const typescriptSection = frame.locator('section[data-typescript-migration-state]');
    await typescriptSection.getByRole('heading', { name: 'TypeScript 7 migration readiness', exact: true }).waitFor({ state: 'visible' });
    const typescriptState = await typescriptSection.getAttribute('data-typescript-migration-state');
    const typescriptPrepareAllowed = await typescriptSection.getAttribute('data-typescript-prepare-allowed');
    assert.ok(['waiting', 'review', 'unknown', 'installed'].includes(typescriptState), 'Unknown TypeScript migration state.');
    const autoState = await typescriptSection.getAttribute('data-typescript-auto-state');
    const autoApproval = await typescriptSection.getAttribute('data-typescript-auto-approval');
    assert.ok(['waiting', 'preparing', 'testing', 'ready', 'failed', 'unverified', 'staged', 'installed'].includes(autoState));
    await typescriptSection.getByRole('heading', { name: 'Automatic migration', exact: true }).waitFor();
    assert.match(await typescriptSection.getByRole('link', { name: 'View automatic migration checks' }).getAttribute('href'), /\/actions\/(workflows\/auto-typescript-7\.yml|runs\/\d+)$/);
    if (autoApproval === 'true') {
      assert.equal(autoState, 'ready');
      assert.match(await typescriptSection.locator('#automatic-typescript-sha').inputValue(), /^[a-f0-9]{40}$/);
      assert.match(await typescriptSection.getByRole('link', { name: 'Approve migration for private staging' }).getAttribute('href'), /\/actions\/workflows\/stage-system-update\.yml$/);
      await typescriptSection.getByRole('link', { name: 'Review candidate changes' }).waitFor();
      await typescriptSection.getByRole('link', { name: 'View migration tests' }).waitFor();
    } else {
      assert.ok(await typescriptSection.getByRole('button', { name: 'Approve migration for private staging' }).isDisabled());
    }
    await typescriptSection.getByRole('heading', { name: 'TypeScript migration verification', exact: true }).waitFor();
    assert.equal(await typescriptSection.locator('.v4-checklist li').count(), 4, 'TypeScript migration verification instructions are incomplete.');
    const typescriptTable = typescriptSection.getByRole('table', { name: 'Monitored TypeScript dependencies' });
    if (await typescriptTable.count()) {
      for (const dependency of ['astro', '@astrojs/check', '@astrojs/netlify', 'precinct', 'ts-api-utils']) {
        await typescriptTable.getByRole('rowheader', { name: dependency, exact: true }).waitFor();
      }
      assert.match(await typescriptSection.locator('a[href*="netlify/cli/issues/13505"]').getAttribute('href'), /\/netlify\/cli\/issues\/13505$/);
      assert.match(await typescriptSection.locator('a[href*="typescript-eslint/ts-api-utils/issues/1051"]').getAttribute('href'), /\/typescript-eslint\/ts-api-utils\/issues\/1051$/);
    }
    assert.match(await typescriptSection.getByRole('link', { name: 'View scheduled TypeScript checks', exact: true }).getAttribute('href'), /\/actions\/workflows\/monitor-typescript-7\.yml$/);
    assert.match(await typescriptSection.getByRole('link', { name: 'Refresh compatibility evidence', exact: true }).getAttribute('href'), /refresh=1#typescript-migration-title$/);
    if (typescriptPrepareAllowed === 'true') {
      assert.notEqual(typescriptState, 'unknown', 'Unverified TypeScript evidence cannot enable preparation.');
      assert.match(await typescriptSection.getByRole('link', { name: 'Prepare TypeScript 7 migration', exact: true }).getAttribute('href'), /\/actions\/workflows\/prepare-typescript-7\.yml$/);
    } else {
      assert.ok(await typescriptSection.getByRole('button', { name: 'Prepare TypeScript 7 migration', exact: true }).isDisabled(), 'Unverified migration evidence must keep preparation disabled.');
    }
    const v4Section = frame.locator('section[data-v4-release-state]');
    await v4Section.getByRole('heading', { name: 'TinaCMS v4 readiness', exact: true }).waitFor({ state: 'visible' });
    const v4State = await v4Section.getAttribute('data-v4-release-state');
    assert.ok(['not-released', 'prerelease', 'available', 'installed', 'unknown'].includes(v4State), 'Unknown v4 release state.');
    await v4Section.getByRole('heading', { name: 'Required checks before a major upgrade', exact: true }).waitFor();
    assert.ok(await v4Section.locator('.v4-checklist li').count() >= 4, 'The migration compatibility checklist is incomplete.');
    const monitor = v4Section.getByRole('link', { name: 'View scheduled release checks' });
    assert.match(await monitor.getAttribute('href'), /\/actions\/workflows\/monitor-tinacms-v4\.yml$/);
    if (v4State === 'available') {
      assert.match(await v4Section.getByRole('link', { name: 'Prepare TinaCMS v4 migration' }).getAttribute('href'), /\/actions\/workflows\/prepare-tinacms-v4\.yml$/);
    } else if (v4State !== 'installed') {
      assert.ok(await v4Section.getByRole('button', { name: 'Prepare TinaCMS v4 migration' }).isDisabled(), 'Unverified release must not enable preparation.');
    }
    const batchSection = frame.locator('section[data-batch-update-state]');
    await batchSection.getByRole('heading', { name: 'Update All', exact: true }).waitFor({ state: 'visible' });
    assert.ok(await batchSection.getByRole('button', { name: 'Prepare All', exact: true }).isDisabled(), 'Unconfigured local editor must not enable direct discovery preparation.');
    const batchState = await batchSection.getAttribute('data-batch-update-state');
    assert.ok(['not-run', 'preparing', 'awaiting-tests', 'testing', 'failed', 'blocked', 'stale', 'unverified', 'ready', 'staged', 'released', 'no-updates'].includes(batchState), 'Unknown combined update status.');
    if (['preparing', 'awaiting-tests', 'testing'].includes(batchState)) {
      assert.ok(await batchSection.getByRole('button', { name: 'Update All', exact: true }).isDisabled(), 'Active combined tests must disable a second preparation.');
    } else {
      assert.match(await batchSection.getByRole('link', { name: 'Update All', exact: true }).getAttribute('href'), /\/actions\/workflows\/update-all\.yml$/);
    }
    if (batchState === 'ready') {
      assert.match(await batchSection.getByRole('link', { name: 'Approve tested batch', exact: true }).getAttribute('href'), /\/actions\/workflows\/approve-update-all\.yml$/);
    } else {
      assert.ok(await batchSection.getByRole('button', { name: 'Approve tested batch', exact: true }).isDisabled(), 'An unverified combined update must not enable approval.');
    }
    const mobileSystem = await context.newPage();
    await mobileSystem.setViewportSize({ width: 390, height: 844 });
    // Direct links in existing owner messages and review queues must open their evidence on first load.
    await visit(mobileSystem, '/_cms/system-updates#provider-health-title');
    const providerEvidence = mobileSystem.locator('details[data-update-details="provider-evidence"]');
    await providerEvidence.locator(':scope > .disclosure-body').waitFor({ state: 'visible' });
    assert.equal(await providerEvidence.evaluate(element => element.open), true, 'A direct provider link must expand its evidence.');
    await verifySystemUpdatesLayout(mobileSystem);
    await mobileSystem.getByRole('heading', { name: 'TypeScript 7 migration readiness', exact: true }).waitFor();
    await mobileSystem.getByRole('heading', { name: 'TinaCMS v4 readiness', exact: true }).waitFor();
    await mobileSystem.getByRole('heading', { name: 'Update All', exact: true }).waitFor();
    await mobileSystem.getByRole('heading', { name: 'Technology stack', exact: true }).waitFor();
    assert.ok(await mobileSystem.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), 'System Updates dashboard scrolls horizontally on mobile.');
    await assertControlContrast(mobileSystem.getByRole('link', { name: 'Refresh results', exact: true }), 'System Updates refresh', { boundary: true });

    // Exercise both disabled styles without depending on registry or GitHub update availability.
    // Use the rendered controls' classes and Astro scope attributes for the isolated test buttons.
    const buttonStyles = await mobileSystem.evaluate(() => {
      const snapshot = element => {
        const { color, backgroundColor, borderColor, opacity, cursor } = getComputedStyle(element);
        return { color, backgroundColor, borderColor, opacity, cursor };
      };
      return ['a.button.primary', 'a.button:not(.primary)'].map(selector => {
        const enabled = document.querySelector(selector);
        if (!enabled) throw new Error('Dashboard test control not found: ' + selector);
        const disabled = document.createElement('button');
        disabled.className = enabled.className;
        for (const attribute of enabled.attributes) {
          if (attribute.name.startsWith('data-astro-cid-')) disabled.setAttribute(attribute.name, attribute.value);
        }
        disabled.type = 'button';
        disabled.disabled = true;
        disabled.textContent = 'Disabled QA control';
        enabled.after(disabled);
        const result = { selector, disabled: snapshot(disabled), enabled: snapshot(enabled) };
        disabled.remove();
        return result;
      });
    });
    const luminance = color => {
      const channels = color.match(/[\d.]+/g).map(Number);
      assert.equal(channels[3] ?? 1, 1, 'Dashboard button colors must be opaque.');
      const [red, green, blue] = channels.slice(0, 3).map(channel => {
        const normalized = channel / 255;
        return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    for (const { selector, disabled, enabled } of buttonStyles) {
      const light = luminance(disabled.backgroundColor);
      const dark = luminance(disabled.color);
      const ratio = (Math.max(light, dark) + 0.05) / (Math.min(light, dark) + 0.05);
      assert.ok(ratio >= 4.5, 'Disabled ' + selector + ' label has insufficient contrast: ' + ratio.toFixed(2) + ':1.');
      assert.equal(disabled.opacity, '1', 'Disabled button labels must not be faded.');
      assert.equal(disabled.cursor, 'not-allowed', 'Disabled controls must retain their unavailable cursor.');
      assert.notDeepEqual([disabled.color, disabled.backgroundColor, disabled.borderColor], [enabled.color, enabled.backgroundColor, enabled.borderColor],
        'Disabled dashboard controls must look distinct from enabled controls.');
    }
    const checkUpdates = mobileSystem.getByRole('link', { name: 'Check for updates', exact: true });
    const checkUrl = new URL(await checkUpdates.getAttribute('href'), origin).href;
    const renderedSnapshot = await mobileSystem.content();
    await mobileSystem.route(checkUrl, intercepted => intercepted.fulfill({ contentType: 'text/html', body: renderedSnapshot }));
    const pendingCheck = await checkUpdates.evaluate(element => {
      element.click();
      const pending = document.querySelector('[data-editor-feedback="pending"]');
      const bounds = pending?.getBoundingClientRect();
      return { text: pending?.textContent, busy: element.getAttribute('aria-busy'),
        fits: bounds && bounds.left >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight };
    });
    assert.match(pendingCheck.text, /Checking for updates/);
    assert.equal(pendingCheck.busy, 'true');
    assert.ok(pendingCheck.fits, 'System Updates notification must fit the mobile viewport.');
    await mobileSystem.waitForURL(checkUrl);
    await mobileSystem.locator('[data-editor-feedback="info"], [data-editor-feedback="warning"]').first().waitFor({ state: 'visible' });
    assert.equal(await checkUpdates.getAttribute('aria-busy'), null);
    await mobileSystem.unroute(checkUrl);

    // Exercise the real direct-action script with an isolated, mocked owner
    // button. The local endpoint itself continues to reject real dispatches.
    const fixtureSha = 'a'.repeat(40);
    const firstRun = 900001;
    const ownerVersion = { name: 'astro', from: '7.5.3', to: '7.5.5' };
    const snapshotFor = (runId, state) => {
      const url = `https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/${runId}`;
      return { checkedAt: new Date().toISOString(), githubState: 'available', currentMain: fixtureSha,
        activity: [{ kind: 'update-all.yml', state: 'success', url, sha: fixtureSha }],
        batch: { state, preparationUrl: url, report: { runId, mainSha: fixtureSha } } };
    };
    const mockPages = await mobileSystem.evaluate(({ snapshots, ownerVersion }) => Object.fromEntries(Object.entries(snapshots).map(([name, snapshot]) => {
      const documentCopy = document.documentElement.cloneNode(true);
      const main = documentCopy.querySelector('main');
      main.dataset.updateFeedbackSnapshot = JSON.stringify(snapshot);
      main.removeAttribute('data-auto-refresh');
      if (snapshot.cloudProgressSummary) documentCopy.querySelector('[data-owner-cloud-activity]').dataset.cloudProgressSnapshot = JSON.stringify(snapshot.cloudProgressSummary);
      documentCopy.querySelector('[data-editor-feedback-container]')?.remove();
      const inline = documentCopy.querySelector('[data-update-feedback]');
      inline.hidden = true;
      inline.textContent = '';
      const original = [...documentCopy.querySelectorAll('section[data-batch-update-state] :is(button,a)')].find(control => control.textContent.trim() === 'Update All');
      if (!original) throw new Error('Rendered Update All control unavailable');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = original.className;
      for (const attribute of original.attributes) if (attribute.name.startsWith('data-astro-cid-')) button.setAttribute(attribute.name, attribute.value);
      button.dataset.updateAction = 'prepare';
      button.dataset.updateProgress = 'prepare';
      button.textContent = 'Update All';
      original.replaceWith(button);
      const prepareAll = documentCopy.querySelector('section[data-batch-update-state] button[data-maintenance-mode="all"]');
      prepareAll.disabled = false;
      prepareAll.dataset.updateAction = 'prepare-maintenance';
      const ownerActionArea = documentCopy.querySelector('[data-owner-technology-row="astro"] .technology-action');
      if (!ownerActionArea) throw new Error('Rendered Astro update row unavailable');
      ownerActionArea.closest('[data-owner-technology-group]').open = true;
      const ownerButton = button.cloneNode(false);
      delete ownerButton.dataset.updateProgress;
      const waiting = snapshot.ownerCloudUpdates?.some(approval => approval.status === 'waiting');
      ownerButton.dataset.updateAction = waiting ? 'owner-cancel-version' : 'owner-approve-version';
      ownerButton.dataset.ownerName = ownerVersion.name;
      ownerButton.dataset.ownerLabel = ownerActionArea.closest('[data-owner-technology-row]').querySelector('.technology-name strong').textContent.trim();
      ownerButton.dataset.ownerFrom = ownerVersion.from;
      ownerButton.dataset.ownerTo = ownerVersion.to;
      ownerButton.textContent = waiting ? 'Cancel approval' : 'Update';
      ownerActionArea.replaceChildren(ownerButton);
      return [name, '<!doctype html>' + documentCopy.outerHTML];
    })), { ownerVersion, snapshots: {
      old: snapshotFor(firstRun - 1, 'ready'), ready: snapshotFor(firstRun, 'ready'), empty: snapshotFor(firstRun + 1, 'no-updates'),
      maintenance: (() => { const snapshot = snapshotFor(firstRun + 2, 'ready'); snapshot.batch.report.maintenanceMode = 'all'; return snapshot; })(),
      ownerWaiting: { ...snapshotFor(firstRun + 2, 'ready'),
        activity: [{ kind: 'owner-cloud-update-approval.yml', state: 'success', url: `https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/${firstRun + 3}`, sha: fixtureSha }],
        ownerCloudUpdates: [{ ...ownerVersion, status: 'waiting' }] },
      ownerCancelled: { ...snapshotFor(firstRun + 2, 'ready'),
        activity: [{ kind: 'owner-cloud-update-approval.yml', state: 'success', url: `https://github.com/dalayonwebsite-continuum/company-portfolio/actions/runs/${firstRun + 4}`, sha: fixtureSha }],
        ownerCloudUpdates: [{ ...ownerVersion, status: 'cancelled' }] },
      ...Object.fromEntries(['cooldown', 'candidate-tests', 'staging', 'release-checks', 'applying', 'post-release', 'blocked', 'applied'].map(phase =>
        [`cloud-${phase}`, { ...snapshotFor(firstRun + 2, 'ready'), cloudProgressSummary: [{ grantId: '7654321-1', phase, count: 5 }] }])),
    } });
    const mockSystem = await context.newPage();
    const actionGate = Promise.withResolvers();
    let mockState = 'old';
    let dispatches = 0;
    try {
      await mockSystem.route(url => url.origin === origin && url.pathname === '/_cms/system-updates', route =>
        route.fulfill({ contentType: 'text/html', body: mockPages[mockState] }));
      await mockSystem.route(origin + '/_cms/system-updates/action', async route => {
        const expected = [{ action: 'prepare' }, { action: 'prepare' }, { action: 'prepare-maintenance', mode: 'all' },
          { action: 'owner-approve-version', ...ownerVersion }, { action: 'owner-cancel-version', ...ownerVersion }][dispatches];
        assert.deepEqual(route.request().postDataJSON(), expected);
        const runId = firstRun + dispatches++;
        if (runId === firstRun) await actionGate.promise;
        await route.fulfill({ status: 202, json: { message: 'Update review started.', runId, baseSha: fixtureSha } });
      });
      await visit(mockSystem, '/_cms/system-updates');
      const mockMenu = mockSystem.locator('nav[data-owner-update-navigation][aria-label="System Updates menu"]');
      const openMockSection = async href => followUpdateDashboardLink(mockSystem, mockMenu.locator(`a[href="${href}"]`));
      await openMockSection('#batch-title');
      const button = mockSystem.locator('[data-update-action="prepare"]');
      await button.click();
      await mockSystem.locator('[data-editor-feedback="pending"]').getByText('Starting combined update checks…').waitFor();
      assert.equal(await button.getAttribute('aria-busy'), 'true');
      assert.ok(await button.isDisabled());
      await button.evaluate(element => element.click());
      actionGate.resolve();
      await mockSystem.locator('[data-editor-feedback="pending"]').getByText('Update review started. Results will refresh automatically.').waitFor();
      assert.equal(dispatches, 1);
      assert.equal(await mockSystem.locator('[data-editor-feedback="success"]').count(), 0, 'HTTP 202 must not report success.');

      // The stale successful preparation belongs to a previous run. A reload
      // must retain the pending indicator and the duplicate-dispatch guard.
      await mockSystem.reload({ waitUntil: 'domcontentloaded' });
      await mockSystem.locator('[data-editor-feedback="pending"]').waitFor();
      await mockMenu.locator('a[href="#batch-title"][aria-current="location"]').waitFor({ state: 'visible' });
      await button.waitFor({ state: 'visible' });
      assert.equal(await button.getAttribute('aria-busy'), 'true');
      assert.ok(await button.isDisabled());
      assert.equal(await mockSystem.locator('[data-editor-feedback="success"]').count(), 0);
      mockState = 'ready';
      await mockSystem.reload({ waitUntil: 'domcontentloaded' });
      await mockSystem.locator('[data-editor-feedback="success"]').getByText('Combined update tests passed.', { exact: false }).waitFor();
      assert.equal(await button.getAttribute('aria-busy'), null);
      assert.ok(await button.isEnabled());

      await button.click();
      await mockSystem.locator('[data-editor-feedback="pending"]').getByText('Update review started. Results will refresh automatically.').waitFor();
      mockState = 'empty';
      await mockSystem.reload({ waitUntil: 'domcontentloaded' });
      await mockSystem.locator('[data-editor-feedback="info"]').getByText('No compatible updates are available for this batch.', { exact: false }).waitFor();
      assert.equal(dispatches, 2);
      assert.ok(await button.isEnabled());

      const prepareAll = mockSystem.locator('[data-update-action="prepare-maintenance"][data-maintenance-mode="all"]');
      await prepareAll.click();
      await mockSystem.locator('[data-editor-feedback="pending"]').getByText('Update review started. Results will refresh automatically.').waitFor();
      assert.equal(await prepareAll.getAttribute('aria-busy'), 'true');
      assert.ok(await prepareAll.isDisabled());
      assert.ok(await button.isDisabled());
      mockState = 'maintenance';
      await mockSystem.reload({ waitUntil: 'domcontentloaded' });
      await mockSystem.locator('[data-editor-feedback="success"]').getByText('Combined update tests passed.', { exact: false }).waitFor();
      assert.equal(dispatches, 3);
      assert.ok(await prepareAll.isEnabled());

      await openMockSection('#owner-technologies-title');
      const mockAstroGroup = mockSystem.locator('[data-owner-technology-group="Astro"]');
      if (await mockAstroGroup.getAttribute('open') === null) await mockAstroGroup.locator(':scope > summary').press('Enter');
      const ownerUpdate = mockSystem.locator('[data-update-action="owner-approve-version"]');
      mockSystem.once('dialog', async dialog => {
        assert.match(dialog.message(), /Approve Astro 7\.5\.3 → 7\.5\.5\?/);
        await dialog.accept();
      });
      await ownerUpdate.click();
      await mockSystem.locator('[data-editor-feedback="pending"]').getByText('Update review started. Results will refresh automatically.').waitFor();
      assert.ok(await ownerUpdate.isDisabled());
      mockState = 'ownerWaiting';
      await mockSystem.reload({ waitUntil: 'domcontentloaded' });
      await mockSystem.locator('[data-editor-feedback="success"]').getByText('Permission recorded for this exact version.', { exact: false }).waitFor();
      await mockMenu.locator('a[href="#owner-technologies-title"][aria-current="location"]').waitFor({ state: 'visible' });
      assert.equal(dispatches, 4);

      const ownerCancel = mockSystem.locator('[data-update-action="owner-cancel-version"]');
      if (await mockAstroGroup.getAttribute('open') === null) await mockAstroGroup.locator(':scope > summary').press('Enter');
      mockSystem.once('dialog', async dialog => {
        assert.match(dialog.message(), /Cancel the approval for Astro 7\.5\.3 → 7\.5\.5\?/);
        await dialog.accept();
      });
      await ownerCancel.click();
      await mockSystem.locator('[data-editor-feedback="pending"]').getByText('Update review started. Results will refresh automatically.').waitFor();
      mockState = 'ownerCancelled';
      await mockSystem.reload({ waitUntil: 'domcontentloaded' });
      await mockSystem.locator('[data-editor-feedback="success"]').getByText('Cancellation recorded for this exact version.', { exact: false }).waitFor();
      assert.equal(dispatches, 5);
      await openMockSection('#batch-title');
      await button.waitFor({ state: 'visible' });

      // Scheduled cloud actions are performed elsewhere. Only meaningful
      // owner-facing status changes announce once per exact verified grant.
      mockState = 'cloud-cooldown';
      await mockSystem.reload({ waitUntil: 'domcontentloaded' });
      await openMockSection('#owner-cloud-activity-title');
      assert.equal(await mockSystem.locator('[data-editor-feedback]').count(), 0, 'First observation should display history without replaying popups.');
      const phases = [ ['candidate-tests'], ['staging'], ['release-checks'], ['applying'], ['post-release'],
        ['blocked', 'warning', 'Needs attention'], ['applied', 'success', 'Implemented'] ];
      for (const [phase, tone, label] of phases) {
        mockState = `cloud-${phase}`;
        await mockSystem.reload({ waitUntil: 'domcontentloaded' });
        await mockSystem.waitForFunction(expected => JSON.parse(sessionStorage.getItem('dalayon-owner-cloud-progress') ?? '[]').some(group => group.phase === expected), phase);
        if (!tone) {
          assert.equal(await mockSystem.locator('[data-editor-feedback]').count(), 0, 'Internal phases must not trigger an additional progress popup.');
          continue;
        }
        const notification = mockSystem.locator(`[data-editor-feedback="${tone}"]`).getByText(`${label} · 5 approved versions. See Update status.`, { exact: true });
        await notification.waitFor({ state: 'visible' });
        assert.equal(await notification.count(), 1, 'A five-package approval must announce its current stage only once.');
        await mockSystem.reload({ waitUntil: 'domcontentloaded' });
        assert.equal(await notification.count(), 0, 'Reloading an identical cloud status must not replay its notification.');
      }
      assert.equal(dispatches, 5, 'Automatic activity display must not dispatch or apply updates.');
    } finally {
      actionGate.resolve();
      await mockSystem.close();
    }
    await mobileSystem.close();
    console.log('[QA] System Updates technology list, advanced navigation, migration readiness, Update All, exact owner approval and cancellation, disabled button contrast and mobile dashboard verified.');

    // Tina's collection menu can remain mounted during transitions. Use the dedicated visible tool navigation.
    for (let cycle = 0; cycle < 2; cycle++) {
      for (const [path, heading] of apps) {
        await appNav.waitFor({ state: 'visible' });
        const hash = `#/~/_cms/apps/${path}`;
        await appNav.locator(`a[href="${hash}"]`).click();
        await page.waitForFunction((target) => location.hash.split('?')[0] === target, hash);
        await page.frameLocator('#tina-iframe').getByRole('heading', { name: heading, exact: true }).first().waitFor({ state: 'visible' });
        await appNav.locator(`[aria-current="page"][href="${hash}"]`).waitFor({ state: 'visible' });
        await verifyToolMenuPanels(page);
        if (cycle === 0) {
          const app = page.frameLocator('#tina-iframe');
          const main = app.locator('main');
          const variants = {
            'website-activity': ['button refresh-button', 'button reply-button'],
            klaviyo: ['button', 'button primary'],
            bookings: ['button', 'button button--primary', 'button button--danger'],
          }[path];
          if (variants) await verifyScopedDisabledButtons(main, heading, variants);
          const primaryLink = main.locator('a.button').first();
          await assertControlContrast(primaryLink, `${heading} main action`);
          if (path === 'netlify-forms') await assertControlContrast(primaryLink, 'Netlify Forms main action', { boundary: true });
          if (path === 'website-activity') {
            // The local editor has no authenticated inbox. Exercise the real client
            // handlers using DOM-only controls and intercepted, synthetic responses.
            const inboxUrl = await main.evaluate(() => location.origin + location.pathname + location.search);
            const refreshGate = Promise.withResolvers();
            await page.route(inboxUrl, async intercepted => {
              await refreshGate.promise;
              await intercepted.fulfill({ contentType: 'text/html', body: '<main data-gmail-view data-live="true" data-total-unread="0"></main>' });
            });
            await main.evaluate(element => {
              const fixture = document.createElement('div');
              fixture.innerHTML = '<button type="button" data-refresh-gmail>Fixture refresh</button>' +
                '<details data-inquiry-menu="qa-inquiry" open><summary>Fixture actions</summary><button type="button" data-inquiry-action="archive">Fixture archive</button></details>' +
                '<form data-contact-reply="qa-inquiry"><textarea></textarea><button type="submit">Fixture reply</button></form><p data-reply-status></p>';
              element.append(fixture);
            });
            const refresh = app.getByRole('button', { name: 'Fixture refresh' });
            try {
              await refresh.click();
              await app.locator('[data-editor-feedback="pending"]').getByText('Refreshing inquiries…').waitFor({ state: 'visible' });
              assert.equal(await refresh.getAttribute('aria-busy'), 'true');
            } finally { refreshGate.resolve(); }
            const refreshed = app.locator('[data-editor-feedback="success"]').getByText('Inquiries refreshed.');
            await refreshed.waitFor({ state: 'visible' });
            await app.locator('[data-editor-feedback="success"]').getByRole('button', { name: 'Dismiss notification' }).click();
            for (const [suffix, button, pending, outcome, message, response] of [
              ['/actions', 'Fixture archive', 'Updating inquiry…', 'success', 'Synthetic archive complete.', { status: 200, json: { message: 'Synthetic archive complete.' } }],
              ['/reply', 'Fixture reply', 'Sending reply…', 'warning', 'Synthetic delivery unconfirmed.', { status: 409, json: { state: 'unknown', message: 'Synthetic delivery unconfirmed.' } }],
            ]) {
              const endpoint = new URL(new URL(inboxUrl).pathname + suffix, origin).href;
              const gate = Promise.withResolvers();
              await page.route(endpoint, async intercepted => { await gate.promise; await intercepted.fulfill(response); });
              try {
                if (suffix === '/actions') await app.getByText('Fixture actions', { exact: true }).click();
                else await app.locator('[data-contact-reply] textarea').fill('Fictional QA reply');
                await app.getByRole('button', { name: button }).click();
                await app.locator('[data-editor-feedback="pending"]').getByText(pending).waitFor({ state: 'visible' });
              } finally { gate.resolve(); }
              const popup = app.locator(`[data-editor-feedback="${outcome}"]`).filter({ hasText: message });
              await popup.waitFor({ state: 'visible' });
              await popup.getByRole('button', { name: 'Dismiss notification' }).click();
              await page.unroute(endpoint);
            }
            await page.unroute(inboxUrl);
          }
          if (path === 'klaviyo') {
            const check = app.getByRole('button', { name: 'Check list access' });
            const endpoint = new URL(await check.getAttribute('data-check-connection'), origin).href;
            for (const [state, tone, message] of [
              ['verified', 'success', 'Synthetic newsletter list'],
              ['missing', 'warning', 'Synthetic setup is missing.'],
              ['failed', 'failed', 'Synthetic list access failed.'],
            ]) {
              const gate = Promise.withResolvers();
              await page.route(endpoint, async intercepted => { await gate.promise; await intercepted.fulfill({ json: { state, message } }); });
              try {
                await check.click();
                await app.locator('[data-editor-feedback="pending"]').getByText('Checking Klaviyo list access…').waitFor({ state: 'visible' });
                assert.equal(await check.getAttribute('aria-busy'), 'true');
                assert.equal(await check.isDisabled(), true);
              } finally { gate.resolve(); }
              const popup = app.locator(`[data-editor-feedback="${tone}"]`).filter({ hasText: message });
              await popup.waitFor({ state: 'visible' });
              assert.equal(await check.getAttribute('aria-busy'), null);
              assert.equal(await check.isDisabled(), false);
              await popup.getByRole('button', { name: 'Dismiss notification' }).click();
              await page.unroute(endpoint);
            }
            // The native newsletter view replaces this iframe's document. During
            // the request show loading, then display the actual local access notice.
            const subscribersLink = app.getByRole('link', { name: 'Newsletter Subscribers' });
            const pendingNavigation = await subscribersLink.evaluate(element => {
              element.click();
              return { text: document.querySelector('[data-editor-feedback="pending"]')?.textContent,
                busy: element.getAttribute('aria-busy') };
            });
            assert.match(pendingNavigation.text, /Loading records/);
            assert.equal(pendingNavigation.busy, 'true');
            await app.locator('[data-editor-feedback="warning"]').getByText('Live subscribers are available in the hosted TinaCMS editor.').waitFor({ state: 'visible' });
          }
        }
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
    await verifyToolMenuPanels(page);
    await systemLink.click();
    await waitForSystem();
    console.log('[QA] Previous System Updates link remains compatible and highlights the standalone navigation.');

    // Global links must stay available when switching back from the System dashboard.
    await page.locator('nav[data-dalayon-global-tool-navigation]:visible').getByRole('link', { name: 'Policies', exact: true }).click();
    await waitForPolicies();
    await verifyToolMenuPanels(page);
    await systemLink.click();
    await waitForSystem();
    await privacyLink.click();
    await frame.getByRole('heading', { name: 'Privacy & retention', exact: true }).waitFor({ state: 'visible' });
    await page.locator('nav[data-dalayon-global-tool-navigation]:visible').locator('a[aria-current="page"]').filter({ hasText: 'Privacy & retention' }).waitFor({ state: 'visible' });
    await verifyToolMenuPanels(page);
    await systemLink.click();
    await waitForSystem();
    console.log('[QA] Global, System and Apps navigation remains visible on every tool and supports navigation across sections.');

    await visit(page, '/admin/index.html#/~/_cms/pages/qa-update-fixture');
    await page.frameLocator('#tina-iframe').locator('main').first().waitFor();
    const settings = page.getByRole('button', { name: 'Page settings', exact: true });
    await settings.waitFor({ state: 'visible' });
    if ((await settings.getAttribute('aria-expanded')) !== 'true') await settings.click();
    assert.equal(await page.getByRole('group', { name: 'Policy information', exact: true }).count(), 0, 'Policy dates appeared on a non-policy page.');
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
      try {
        await visit(page, '/_cms/pages/qa-update-fixture?standalone');
        if (await page.title() === `${title} | DALAYON`) break;
      } catch (error) {
        // Vite may reload this same preview while Tina's saved document is indexed.
        // Keep the bounded verification window, and surface unrelated navigation failures.
        const target = origin + '/_cms/pages/qa-update-fixture?standalone';
        if (!String(error).includes(`interrupted by another navigation to "${target}"`)) throw error;
      }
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
    await writeFile(privacyFile, originalPrivacy);
    await writeFile(legalSettingsFile, originalLegalSettings);
    await context.close();
  }
}

async function privacyChecks() {
  const route = '/_cms/privacy-retention';
  const context = await isolatedContext({ width: 1440, height: 900 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  let sampleRequests = 0;
  page.on('request', request => {
    if ([route + '/automation/sample', route + '/automation/app-samples'].includes(new URL(request.url()).pathname)) sampleRequests++;
  });
  try {
    await visit(page, route + '?qa=1');
    await page.getByRole('heading', { name: 'Privacy & retention', exact: true }).waitFor();
    await page.waitForFunction(() => {
      const button = document.querySelector('#new-privacy-request');
      return button instanceof HTMLButtonElement && !button.disabled;
    });
    await verifyScopedDisabledButtons(page.locator('main'), 'Privacy & retention', ['button primary', 'button secondary']);
    await assertControlContrast(page.locator('#privacy-refresh'), 'Privacy refresh', { boundary: true });
    const inventoryResponse = await context.request.get(origin + route + '/inventory?qa=1');
    assert.equal(inventoryResponse.status(), 200);
    assert.match(inventoryResponse.headers()['cache-control'], /no-store/);
    const inventory = await inventoryResponse.json();
    assert.ok(['qa', 'fixture'].includes(inventory.mode));
    assert.deepEqual(inventory.sources.map(source => source.id).sort(), ['bookings', 'inquiries', 'newsletter']);
    assert.ok(inventory.sources.every(source => source.candidates.length > 0));
    const attentionEndpoint = origin + route + '/review-attention';
    const attentionResponse = await context.request.get(attentionEndpoint);
    assert.equal(attentionResponse.status(), 200);
    assert.match(attentionResponse.headers()['cache-control'], /no-store/);
    const attention = await attentionResponse.json();
    assert.equal(attention.mode, 'fixture');
    assert.ok(Number.isSafeInteger(attention.count) && attention.count > 0);
    assert.equal(attention.incomplete, true, 'The synthetic partial booking source must keep the review count marked incomplete.');
    assert.ok(attention.warningCount >= 1);
    assert.ok(!JSON.stringify(attention).includes('example-inquiry'), 'The sidebar endpoint must only return aggregate data.');
    assert.equal((await context.request.get(attentionEndpoint, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status(), 403);
    const reviewPanel = page.locator('#privacy-review-attention');
    await reviewPanel.waitFor({ state: 'visible' });
    await page.waitForFunction(() => /\d/.test(document.querySelector('#review-attention-count')?.textContent ?? ''));
    assert.match(await page.locator('#review-attention-count').innerText(), new RegExp('^' + attention.count + '\\+?$'));
    await page.locator('#attention-source-bookings').click();
    const bookingAttention = page.locator('#retention-source-bookings');
    await bookingAttention.waitFor({ state: 'visible' });
    assert.ok(await bookingAttention.getAttribute('data-source-attention') !== null, 'Incomplete source must have a visible review marker.');
    await page.locator('#attention-source-inquiries').click();
    assert.ok(await page.locator('#retention-source-inquiries [data-review-attention="true"]').count() > 0, 'Untracked inquiry candidate must be highlighted.');
    await page.locator('#attention-open-cases').click();
    await page.locator('#privacy-register').waitFor({ state: 'visible' });
    assert.ok(await page.locator('[data-case-attention]').count() > 0, 'Open register case must be highlighted.');
    await page.locator('#privacy-record-filter').selectOption('all');
    const inventoryRoute = '**/_cms/privacy-retention/inventory?qa=1';
    let releaseInventory;
    const pendingInventory = new Promise(resolve => { releaseInventory = resolve; });
    await page.route(inventoryRoute, async intercepted => {
      await pendingInventory;
      await intercepted.fulfill({ status: 503, json: { message: 'Synthetic inventory failure.' } });
    });
    try {
      await page.locator('#privacy-refresh').click();
      await page.locator('[data-editor-feedback="pending"]').getByText('Checking retention sources, privacy cases and notification status…', { exact: true }).waitFor();
      assert.equal(await page.locator('#privacy-refresh').getAttribute('aria-busy'), 'true');
      assert.equal(await page.locator('#privacy-refresh').isDisabled(), true);
    } finally {
      releaseInventory();
    }
    await page.getByText(/Inventory unavailable/).waitFor();
    const refreshWarning = page.locator('[data-editor-feedback="warning"]').filter({ hasText: 'Privacy data refreshed with incomplete information.' });
    await refreshWarning.waitFor();
    assert.equal(await page.locator('#privacy-refresh').getAttribute('aria-busy'), null);
    const dismissRefreshWarning = async () => {
      await refreshWarning.getByRole('button', { name: 'Dismiss notification' }).click();
      await refreshWarning.waitFor({ state: 'hidden' });
    };
    await dismissRefreshWarning();
    await page.waitForFunction(() => document.querySelector('#review-attention-coverage')?.textContent === 'Incomplete scan');
    assert.equal(await page.locator('#review-attention-count').innerText(), await page.locator('#metric-open').innerText(),
      'An unavailable inventory must preserve the known open-case count and identify incomplete coverage.');
    await page.unroute(inventoryRoute);
    await page.locator('#privacy-refresh').click();
    await page.waitForFunction(expected => document.querySelector('#review-attention-count')?.textContent === String(expected), attention.count);
    await dismissRefreshWarning();
    const automationPanel = page.locator('section[aria-labelledby="automation-title"]');
    await automationPanel.getByRole('heading', { name: 'Automatic retention checks' }).waitFor();
    await automationPanel.getByText('Isolated test mode', { exact: true }).waitFor();
    assert.ok((await automationPanel.innerText()).includes('8:00 AM Philippine time'));
    assert.ok((await automationPanel.innerText()).includes('dalayonwebsite@gmail.com'));
    const automationEndpoint = origin + route + '/automation?qa=1';
    const automationResponse = await context.request.get(automationEndpoint);
    assert.equal(automationResponse.status(), 200);
    assert.match(automationResponse.headers()['cache-control'], /no-store/);
    const automation = await automationResponse.json();
    assert.ok(['qa', 'fixture'].includes(automation.mode));
    assert.equal(automation.enabled, false);
    assert.equal(automation.configured, false);
    assert.equal(automation.state, 'not-run');
    assert.equal(automation.notification, 'not-run');
    assert.equal(automation.summary, undefined);
    assert.equal(await automationPanel.getByRole('button', { name: 'Send sample notification', exact: true }).count(), 0);
    assert.equal(await page.locator('#app-notification-samples').count(), 0, 'Local mode must hide app sample email controls.');
    const sampleEndpoint = origin + route + '/automation/sample?qa=1';
    const sampleStatus = await context.request.get(sampleEndpoint);
    assert.equal(sampleStatus.status(), 403, 'Local synthetic mode must not expose the owner sample sender.');
    const sampleSend = await context.request.post(sampleEndpoint, { data: {}, headers: { Origin: origin } });
    assert.equal(sampleSend.status(), 403, 'Local synthetic mode must reject a sample send.');
    const appSampleEndpoint = origin + route + '/automation/app-samples?qa=1';
    assert.equal((await context.request.get(appSampleEndpoint)).status(), 403, 'Local mode must never expose the app sample sender.');
    assert.equal((await context.request.post(appSampleEndpoint, { data: { kind: 'inquiry' }, headers: { Origin: origin } })).status(), 403,
      'Local mode must reject branded app sample email delivery.');
    const blockedAutomation = await context.request.get(automationEndpoint, { headers: { 'Sec-Fetch-Site': 'cross-site' } });
    assert.equal(blockedAutomation.status(), 403);
    const automationRoute = '**/_cms/privacy-retention/automation?qa=1';
    await page.route(automationRoute, intercepted => intercepted.fulfill({ json: {
      mode: 'hosted', enabled: true, senderConfigured: true, configured: true,
      state: 'partial', notification: 'sent', lastCheckedAt: '2026-12-26T00:00:00Z',
      lastNotificationAt: '2026-12-26T00:01:00Z',
      summary: {
        checkedAt: '2026-12-26T00:00:00Z', totalCandidates: 2, totalVerification: 1, totalCases: 3,
        newCandidates: 1, newVerification: 1, newCases: 2, newWarnings: 1, registerIncomplete: true,
        sources: [
          { id: 'inquiries', status: 'available', scanned: 3, candidates: 2, verification: 0 },
          { id: 'bookings', status: 'partial', scanned: 1, candidates: 0, verification: 1 },
          { id: 'newsletter', status: 'unavailable', scanned: 0, candidates: 0, verification: 0 },
        ],
      },
    } }));
    await page.locator('#privacy-refresh').click();
    await automationPanel.getByText('Partial check', { exact: true }).waitFor();
    assert.equal(await automationPanel.getByRole('button', { name: 'Send sample notification', exact: true }).count(), 0,
      'A mocked hosted automation status cannot expose the hosted owner sample controls in local mode.');
    assert.equal(await page.locator('#automation-candidates').innerText(), '2');
    assert.equal(await page.locator('#automation-verification').innerText(), '1');
    assert.equal(await page.locator('#automation-due-cases').innerText(), '3');
    assert.equal(await automationPanel.getByText('Unavailable', { exact: true }).count(), 1);
    assert.equal(await page.locator('#automation-register-notice').isVisible(), true);
    await dismissRefreshWarning();
    await page.unroute(automationRoute);
    await page.route(automationRoute, intercepted => intercepted.fulfill({ status: 503, json: { message: 'Synthetic status failure.' } }));
    await page.locator('#privacy-refresh').click();
    await automationPanel.getByText('Status unavailable', { exact: true }).waitFor();
    await dismissRefreshWarning();
    await page.waitForFunction(() => {
      const control = document.querySelector('#new-privacy-request');
      return control instanceof HTMLButtonElement && !control.disabled;
    });
    await page.unroute(automationRoute);
    await page.locator('#privacy-refresh').click();
    await automationPanel.getByText('Isolated test mode', { exact: true }).waitFor();
    await dismissRefreshWarning();
    assert.equal(sampleRequests, 0, 'Local browser must never request sample delivery status or make a send.');
    const endpoint = origin + route + '/records?qa=1';
    const post = async (data, status = 200, requestOrigin = origin) => {
      const response = await context.request.post(endpoint, { data, headers: { Origin: requestOrigin } });
      assert.equal(response.status(), status, await response.text());
      return response.json();
    };
    const blockedCreate = { action: 'create', id: randomUUID(), kind: 'erasure', receivedOn: '2026-12-01', reviewOn: '2026-12-25' };
    await post(blockedCreate, 403, 'https://example.invalid');
    await post({ ...blockedCreate, reference: 'ordinary-reference' }, 400);
    await post({ ...blockedCreate, reference: 'QA-manual-reference' }, 400);

    const createButton = page.locator('#create-privacy-case');
    const referenceField = page.locator('#case-reference');
    const kindField = page.locator('#case-kind');
    await page.locator('#new-privacy-request').click();
    await page.locator('#privacy-create-form').waitFor({ state: 'visible' });
    await kindField.selectOption('retention-review');
    assert.equal(await referenceField.isEditable(), true, 'Manually opened retention reviews must still accept an opaque provider reference.');
    await referenceField.fill('QA-manual-retention-reference');
    await kindField.selectOption('erasure');
    assert.equal(await referenceField.isEditable(), false, 'New privacy requests must automatically generate their references.');
    assert.equal(await referenceField.inputValue(), '', 'A retention reference must not carry into a new privacy request.');
    assert.equal(await referenceField.getAttribute('placeholder'), 'Automatically generated on creation');
    await assertControlContrast(referenceField, 'Automatic privacy reference field', { boundary: true, placeholder: true });
    await page.locator('#case-received').fill(blockedCreate.receivedOn);
    await page.locator('#case-review-date').fill(blockedCreate.reviewOn);
    const invalidCreateFields = await page.locator('#privacy-create-form').evaluate(form => Array.from(form.querySelectorAll(':invalid')).map(element => ({ id: element.id, message: element.validationMessage })));
    assert.deepEqual(invalidCreateFields, [], 'The filled synthetic create request must pass native validation.');
    const [createdResponse] = await Promise.all([
      page.waitForResponse(response => response.url() === endpoint && response.request().method() === 'POST'),
      createButton.click({ timeout: 8_000 }),
    ]);
    assert.equal(createdResponse.status(), 200, await createdResponse.text());
    const create = createdResponse.request().postDataJSON();
    assert.equal(Object.hasOwn(create, 'reference'), false, 'The browser must not choose a privacy request reference.');
    const id = create.id;
    const created = (await createdResponse.json()).record;
    assert.equal(created.reference, 'QA-PRIV-001');
    await page.getByText('Case created.', { exact: true }).waitFor();
    const caseCreatedNotice = page.locator('[data-editor-feedback="success"]').filter({ hasText: 'Privacy case created successfully.' });
    await caseCreatedNotice.waitFor();
    await caseCreatedNotice.getByRole('button', { name: 'Dismiss notification' }).click();
    assert.match(await page.locator('#case-title').innerText(), /QA-PRIV-001/);
    assert.equal(created.version, 1);
    assert.deepEqual((await post(create)).record, created);
    assert.equal((await (await context.request.get(attentionEndpoint)).json()).count, attention.count + 1,
      'An independently opened privacy case must raise the review count.');
    const update = { action: 'update', id, version: created.version, reviewOn: created.reviewOn, identity: 'verified', holdReason: 'Synthetic hold', decision: 'approved', decisionNote: 'Synthetic authorized review', tasks: created.tasks, status: 'open' };
    const held = (await post(update)).record;
    assert.equal(held.holdReason, 'Synthetic hold');
    const completedTasks = held.tasks.map(task => ({ ...task, status: 'completed', evidence: 'Synthetic provider evidence' }));
    await post({ ...update, version: held.version, tasks: completedTasks, status: 'completed' }, 400);
    await post({ ...update, version: held.version, holdReason: '', status: 'completed' }, 400);
    const closed = (await post({ ...update, version: held.version, holdReason: '', tasks: completedTasks, status: 'completed' })).record;
    assert.equal(closed.status, 'completed');
    assert.equal((await (await context.request.get(attentionEndpoint)).json()).count, attention.count,
      'Completing a separate privacy request must lower the review count again.');
    await post({ ...update, version: closed.version, holdReason: 'Reopen attempt' }, 409);
    const persisted = await (await context.request.get(endpoint)).json();
    assert.deepEqual(persisted.records.find(record => record.id === id), closed);
    await page.locator('#privacy-refresh').click();
    await page.getByText(created.reference, { exact: true }).first().waitFor();
    await dismissRefreshWarning();

    await page.locator('#new-privacy-request').click();
    assert.equal(await referenceField.isEditable(), false);
    assert.equal(await referenceField.inputValue(), '', 'Starting another request must not reuse the prior generated reference.');
    const [secondResponse] = await Promise.all([
      page.waitForResponse(response => response.url() === endpoint && response.request().method() === 'POST'),
      createButton.click({ timeout: 8_000 }),
    ]);
    assert.equal(secondResponse.status(), 200, await secondResponse.text());
    const second = (await secondResponse.json()).record;
    assert.equal(second.reference, 'QA-PRIV-002', 'The next privacy request must receive the next automatic reference.');
    await page.getByText('Case created.', { exact: true }).waitFor();
    await caseCreatedNotice.getByRole('button', { name: 'Dismiss notification' }).click();
    assert.match(await page.locator('#case-title').innerText(), /QA-PRIV-002/);
    const secondTasks = second.tasks.map(task => ({ ...task, status: 'not-applicable', evidence: 'Synthetic fixture verification' }));
    await post({ action: 'update', id: second.id, version: second.version, reviewOn: second.reviewOn, identity: 'verified', holdReason: '',
      decision: 'retain', decisionNote: 'Synthetic fixture review', tasks: secondTasks, status: 'completed' });
    await page.locator('#privacy-refresh').click();
    await page.waitForFunction(expected => document.querySelector('#review-attention-count')?.textContent === String(expected), attention.count);
    await dismissRefreshWarning();

    const countBeforeReview = await page.locator('#review-attention-count').innerText();
    await page.getByRole('button', { name: 'Start review', exact: true }).first().click();
    const candidateReference = await page.locator('#case-reference').inputValue();
    assert.match(candidateReference, /^QA-/);
    assert.equal(await page.locator('#case-reference').isEditable(), false, 'A source-linked retention review must preserve the provider reference.');
    await assertControlContrast(page.locator('#case-reference'), 'Privacy reference field', { boundary: true });
    assert.equal(await page.locator('#case-kind').inputValue(), 'retention-review');
    assert.equal(await page.locator('#case-kind').isDisabled(), true, 'A source-linked retention review must retain its request type.');
    await page.locator('#create-privacy-case').click();
    await page.getByText('Case created.', { exact: true }).waitFor();
    await caseCreatedNotice.getByRole('button', { name: 'Dismiss notification' }).click();
    assert.equal(await page.locator('#review-attention-count').innerText(), countBeforeReview,
      'Starting a case for a flagged record must not inflate the notification count.');
    assert.equal(await page.locator('.candidate[data-review-attention="true"]').filter({ hasText: candidateReference }).count(), 0,
      'The source row should link to its existing open review instead of being highlighted as a new untracked item.');
    assert.equal(await page.locator('.record-row[data-case-attention]').filter({ hasText: candidateReference }).count(), 1);
    assert.equal(await page.locator('.task[data-task-attention]').count(), created.tasks.length,
      'Every unresolved provider verification task must be highlighted when a case opens.');
    const firstTaskStatus = page.locator('#task-status-' + created.tasks[0].system);
    await firstTaskStatus.selectOption('not-applicable');
    assert.equal(await page.locator('.task[data-task-attention]').count(), created.tasks.length,
      'Selecting an outcome without required evidence must keep the task highlighted.');
    const firstTaskEvidence = page.locator('#task-evidence-' + created.tasks[0].system);
    await firstTaskEvidence.fill('Synthetic evidence for highlight test');
    assert.equal(await page.locator('.task[data-task-attention]').count(), created.tasks.length - 1,
      'The highlight must respond to the case field without recording an automatic decision.');
    await page.locator('#attention-open-cases').click();
    assert.equal(await firstTaskEvidence.inputValue(), 'Synthetic evidence for highlight test',
      'Jumping to a review filter must preserve any unsaved case fields.');
    await page.locator('#privacy-record-filter').selectOption('all');
    await firstTaskStatus.selectOption('pending');
    await firstTaskEvidence.fill('');
    assert.equal(await page.locator('#edit-hold-reason').inputValue(), '');
    await assertControlContrast(page.locator('#edit-hold-reason'), 'Privacy hold field placeholder', { boundary: true, placeholder: true });
    await page.locator('#edit-hold-reason').fill('Synthetic preservation check');
    await page.locator('#save-privacy-case').click();
    await page.getByText('Changes saved.', { exact: true }).waitFor();
    await page.locator('[data-editor-feedback="success"]').filter({ hasText: 'Privacy case changes saved.' }).getByRole('button', { name: 'Dismiss notification' }).click();
    assert.equal(await page.locator('#case-state').innerText(), 'On hold');
    await page.reload();
    await page.locator('.record-row').filter({ hasText: candidateReference }).getByRole('button', { name: 'Open case' }).click();
    assert.equal(await page.locator('#edit-hold-reason').inputValue(), 'Synthetic preservation check');
    assert.equal(await page.locator('#edit-identity').inputValue(), 'not-required');
    await page.locator('#edit-hold-reason').fill('');
    await page.locator('#edit-decision').selectOption('retain');
    await page.locator('#edit-decision-note').fill('Synthetic retention decision');
    for (const task of created.tasks) {
      await page.locator('#task-status-' + task.system).selectOption('not-applicable');
      await page.locator('#task-evidence-' + task.system).fill('Synthetic no-record verification');
    }
    await page.locator('#complete-privacy-case').click();
    const confirmation = page.getByRole('button', { name: 'Confirm completion', exact: true });
    await confirmation.waitFor();
    const [result] = await Promise.all([
      page.waitForResponse(response => response.url().includes('/privacy-retention/records') && response.request().method() === 'POST', { timeout: 15_000 }),
      confirmation.click(),
    ]);
    assert.equal(result.status(), 200, await result.text());
    await page.getByText('Case completed and recorded.', { exact: true }).waitFor();
    await page.locator('[data-editor-feedback="success"]').filter({ hasText: 'Privacy case marked complete.' }).getByRole('button', { name: 'Dismiss notification' }).click();
    assert.equal(await page.locator('#case-state').innerText(), 'Completed');
    assert.equal(await page.locator('.record-row[data-case-attention]').filter({ hasText: candidateReference }).count(), 0,
      'Completed cases must no longer appear as open review alerts.');
    assert.equal(await page.locator('.task[data-task-attention]').count(), 0, 'A completed case must clear pending-task indicators.');
    assert.equal(await page.locator('#case-actions').isVisible(), false);
    await assertControlContrast(page.locator('#edit-hold-reason'), 'Completed privacy hold field', { boundary: true, disabled: true });
    await assertControlContrast(page.locator('#edit-identity'), 'Completed privacy identity field', { boundary: true, disabled: true });
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 2);
      assert.equal(overflow, false, 'Privacy & retention dashboard overflows at ' + width + 'px.');
    }
    console.log('[QA] Privacy inventory, isolated automatic check status, automatic request references, source-linked retention reviews, independent status failure recovery, synthetic case persistence, same-origin guard, legal hold, required evidence, completion and responsive dashboard verified.');
  } catch (error) {
    console.error('[QA] Privacy dashboard diagnostic:', {
      errors,
      inventory: await page.locator('#inventory-status').innerText().catch(() => ''),
      register: await page.locator('#register-status').innerText().catch(() => ''),
      caseStatus: await page.locator('#edit-status').innerText().catch(() => ''),
      createStatus: await page.locator('#create-status').innerText().catch(() => ''),
      createForm: await page.locator('#privacy-create-form').evaluate(form => ({
        hidden: form.hidden,
        busy: form.querySelector('#create-privacy-case')?.disabled,
        invalid: Array.from(form.querySelectorAll(':invalid')).map(element => ({ id: element.id, message: element.validationMessage })),
      })).catch(() => undefined),
      notices: await page.locator('[data-editor-feedback]').allTextContents().catch(() => []),
    });
    throw error;
  } finally { await context.close(); }
}

try {
  if (mode === 'public') await publicChecks();
  else if (mode === 'public-smoke') await publicSmokeChecks();
  else if (mode === 'fonts') await fontChecks();
  else if (mode === 'privacy') await privacyChecks();
  else { await privacyChecks(); await editorChecks(); }
} finally { await browser.close(); }
