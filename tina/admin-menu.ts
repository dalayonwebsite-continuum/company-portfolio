import { createCollectionListUpdater } from './collection-list';
import { installCreateDocumentStyles } from './create-document-layout';
import { installAdminContrastStyles } from './admin-contrast';
import { compactMenuDrawer, decorateMenuAction, installAdminMenuLayoutStyles } from './admin-menu-layout';
import { navigateEditorPage } from './editor-pages';
import { protectEditorNavigation } from './editor-navigation';
import { installMediaAccessibility } from './media-accessibility';
import { installCollectionListStyles } from './collection-list-styles';
import { activeEditorApp, activeEditorTool, editorApps, editorTools, gmailEditorApp, gmailUnreadMessage, klaviyoEditorApp, klaviyoNewSubscribersMessage, policiesEditor, privacyRetentionEditor, privacyRetentionEditorRoute, privacyReviewAttentionMessage, systemUpdateAttentionMessage, systemUpdatesEditor } from '../src/lib/editor-pages';
import { cloudPreviewReady, renewCloudPreviewSession } from './cloud-preview';
import type { TinaCMS } from 'tinacms';

const menuGroups = [
  { firstCollection: 'page', label: 'Main page' },
  { firstCollection: 'sitePage', label: 'Pages' },
  { firstCollection: 'headerGroup', label: 'Global' },
] as const;

const editorRoutes = new Map([
  ['page', '/_cms/home'],
  ['headerGroup', '/_cms/header'],
  ['footerGroup', '/_cms/footer'],
  ['siteSettings', '/_cms/settings'],
  ...editorTools.map(({ id, url }) => [id, url] as const),
]);
const collectionLink = (name: string) => `:is(a[href$="/collections/${name}/~"], a[data-dalayon-editor-collection="${name}"])`;
const homepageLink = collectionLink('page');
const groupLinks = [...new Set([...menuGroups.map(({ firstCollection }) => firstCollection), ...editorRoutes.keys()])].map(collectionLink).join(',');
let menuObserver: MutationObserver | undefined;
let menuEvents: AbortController | undefined;
type AppCounter = {
  app: typeof editorTools[number];
  attribute: string;
  endpoint: string;
  message: string;
  field: string;
  count: number | null;
  description: (count: number) => string;
  liveView?: string;
  interval?: number;
  review?: { incomplete: boolean; computedAt: number };
};
const appCounters: AppCounter[] = [
  {
    app: gmailEditorApp, attribute: 'data-dalayon-gmail-count', endpoint: '/unread', message: gmailUnreadMessage,
    field: 'totalUnread', count: 0, description: (count) => `${count} unread`, liveView: '[data-gmail-view][data-live]',
  },
  {
    app: klaviyoEditorApp, attribute: 'data-dalayon-klaviyo-count', endpoint: '/new-subscribers', message: klaviyoNewSubscribersMessage,
    field: 'newSubscribers', count: 0, description: (count) => `${count} new subscriber${count === 1 ? '' : 's'}`,
  },
  {
    app: privacyRetentionEditor, attribute: 'data-dalayon-privacy-count', endpoint: '/review-attention', message: privacyReviewAttentionMessage,
    field: 'count', count: null, description: (count) => `${count} ${count === 1 ? 'item needs' : 'items need'} review`,
    liveView: '[data-privacy-review-attention]', interval: 5 * 60_000, review: { incomplete: false, computedAt: 0 },
  },
  {
    app: systemUpdatesEditor, attribute: 'data-dalayon-system-update-count', endpoint: '/attention', message: systemUpdateAttentionMessage,
    field: 'count', count: null, description: (count) => `${count} ${count === 1 ? 'update item needs' : 'update items need'} review`,
    liveView: '[data-system-update-attention]', interval: 5 * 60_000, review: { incomplete: false, computedAt: 0 },
  },
];
const searchableCollections = new Set(['sitePage', 'project', 'blog']);

function updateCollectionRoute(root: HTMLElement) {
  const hash = window.location.hash;
  const collection = hash.match(/^#\/collections\/([^/?#]+)/)?.[1];
  const allowed = searchableCollections.has(collection ?? '');
  root.toggleAttribute('data-dalayon-collection-search', allowed);
  root.toggleAttribute('data-dalayon-create-document', /^#\/collections\/new\/(?:sitePage|project|blog)(?:\/|$)/.test(hash));
  if (allowed) root.querySelector('form input[name="search"][placeholder="Search..."]')?.setAttribute('aria-label', 'Search documents');
  const activeTool = activeEditorTool(hash);
  if (activeTool) showToolNavigation(root);
  for (const [id, route] of editorRoutes) {
    const current = activeTool ? activeTool.id === id : hash.split('?', 1)[0] === '#/~' + route;
    for (const link of root.querySelectorAll(collectionLink(id))) {
      if (current) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }
}

function scopeCollectionSearch(root: HTMLElement) {

  if (!document.querySelector('[data-dalayon-collection-search-styles]')) {
    // Tina's search switch applies to every collection, so scope its native form to these three lists.
    const style = document.createElement('style');
    style.setAttribute('data-dalayon-collection-search-styles', '');
    style.textContent = '#root:not([data-dalayon-collection-search]) form:has(input[name="search"][placeholder="Search..."]) { display: none; }';
    document.head.append(style);
    window.addEventListener('hashchange', () => updateCollectionRoute(root));
  }
  updateCollectionRoute(root);
}

function menuHeading(name: string, label: string) {
  const item = document.createElement('li');
  item.setAttribute('role', 'presentation');
  item.dataset.dalayonMenuGroup = name;

  const heading = document.createElement('h4');
  heading.className = 'uppercase font-sans font-bold text-sm text-gray-700';
  heading.textContent = label;
  item.append(heading);
  return item;
}

function groupCollections(list: HTMLUListElement) {
  const originalHeading = list.previousElementSibling;
  if (!(originalHeading instanceof HTMLElement) || originalHeading.tagName !== 'H4' ||
    originalHeading.textContent?.trim() !== 'Collections') return;

  const rows = menuGroups.map(({ firstCollection }) => list.querySelector(collectionLink(firstCollection))?.closest('li'));
  if (!rows.every(row => row?.parentElement === list)) return;

  // Insert headings between Tina's existing menu rows.
  for (const [index, { firstCollection, label }] of menuGroups.entries()) {
    const row = rows[index];
    if (!row) continue;
    const existing = list.querySelector(`[data-dalayon-menu-group="${firstCollection}"]`);
    if (existing) {
      if (existing.nextElementSibling !== row) row.before(existing);
      continue;
    }
    row.before(menuHeading(firstCollection, label));
  }

  originalHeading.style.display = 'none';
}

function toolLink({ id, label, url }: typeof editorTools[number]) {
  const link = document.createElement('a');
  link.className = 'flex items-center gap-2 rounded-md px-2 py-2 text-sm font-medium text-gray-800 hover:bg-gray-100';
  link.dataset.dalayonEditorCollection = id;
  link.href = '#/~' + url;
  link.textContent = label;
  decorateMenuAction(link, id);
  const counter = appCounters.find(({ app }) => app.id === id);
  if (counter) {
    const badge = document.createElement('span');
    badge.setAttribute(counter.attribute, '');
    badge.setAttribute('aria-hidden', 'true');
    Object.assign(badge.style, {
      marginInlineStart: 'auto', paddingInline: '0.45rem', borderRadius: '1rem',
      background: '#e1edfd', color: '#244f8f', fontSize: '0.75rem', fontVariantNumeric: 'tabular-nums',
    });
    if (counter.review) {
      Object.assign(badge.style, {
        background: '#ffe7ba', color: '#713b08', fontWeight: '700', flexShrink: '0',
        minWidth: '20px', textAlign: 'center',
      });
    }
    link.append(badge);
    updateAppCounter(counter, link, badge);
  }
  return link;
}

function updateAppCounter(counter: AppCounter, link: HTMLElement, badge: HTMLElement) {
  const count = counter.count ?? 0;
  const incomplete = counter.review?.incomplete ?? false;
  const visible = count > 0 || incomplete;
  badge.hidden = !visible;
  badge.textContent = count > 0 ? String(count) + (incomplete ? '+' : '') : incomplete ? '!' : '0';
  if (counter.review) link.toggleAttribute('data-dalayon-review-attention', visible);
  if (count > 0) {
    const description = counter.description(count) + (incomplete ? ', review data incomplete' : '');
    link.setAttribute('aria-label', `${counter.app.label}, ${description}`);
  } else if (incomplete) {
    link.setAttribute('aria-label', `${counter.app.label}, review count unavailable`);
  } else link.removeAttribute('aria-label');
  if (counter.review) {
    if (visible) link.title = link.getAttribute('aria-label') ?? counter.app.label;
    else link.removeAttribute('title');
  }
}

function watchAppCounter(counter: AppCounter, root: HTMLElement, signal: AbortSignal, localMode = false) {
  let fetching = false;
  let version = 0;
  let reviewRequest: AbortController | undefined;
  let reviewSuspended = false;
  let resumeReviewAfterRequest = false;
  const privacyCounter = counter.app.id === privacyRetentionEditor.id;
  const frame = () => document.querySelector<HTMLIFrameElement>('#tina-iframe');
  const active = () => (counter.review ? activeEditorTool(location.hash) : activeEditorApp(location.hash))?.id === counter.app.id;
  const validCount = (count: unknown): count is number => typeof count === 'number' && Number.isSafeInteger(count) && count >= 0;
  const show = (count: number | null, incomplete = false) => {
    counter.count = count;
    if (counter.review) counter.review.incomplete = incomplete;
    for (const badge of root.querySelectorAll<HTMLElement>(`[${counter.attribute}]`)) {
      if (badge.parentElement) updateAppCounter(counter, badge.parentElement, badge);
    }
  };
  const syntheticReview = () => {
    if (!privacyCounter) return false;
    // Tina can mount a managed pathname before restoring the requested synthetic query.
    // The outer deep link and the pending transition both forbid managed sidebar reads.
    if (root.hasAttribute('data-dalayon-retention-qa-pending') ||
      (active() && new URLSearchParams(location.hash.split('?')[1]).get('qa') === '1')) return true;
    const document = frame()?.contentDocument;
    const url = document && new URL(document.URL);
    return Boolean(url && url.origin === location.origin && url.pathname.replace(/\/$/, '') === privacyRetentionEditorRoute && url.searchParams.get('qa') === '1');
  };
  const reviewFrame = () => {
    const document = frame()?.contentDocument;
    if (!document || syntheticReview()) return false;
    const url = new URL(document.URL);
    return url.origin === location.origin && url.pathname.replace(/\/$/, '') === counter.app.url;
  };
  const showResult = (result: Record<string, unknown> | undefined) => {
    const count = result?.[counter.field];
    if (!counter.review) {
      if (validCount(count)) show(count);
      return;
    }
    const mode = result?.mode;
    if (privacyCounter && !(localMode ? mode === 'fixture' : mode === 'hosted' || mode === 'isolated')) return;
    if (!(validCount(count) || count === null) || typeof result?.incomplete !== 'boolean') return;
    const computedAt = typeof result.computedAt === 'string' ? Date.parse(result.computedAt) : Date.now();
    // An inventory cached before a managed review was created or completed cannot replace its fresh dashboard count.
    if (!Number.isFinite(computedAt) || computedAt < counter.review.computedAt) return;
    counter.review.computedAt = computedAt;
    show(count, result.incomplete || count === null);
  };

  if (counter.review) {
    counter.review.computedAt = 0;
    show(null);
    reviewSuspended = syntheticReview();
  }

  function suspendReview() {
    if (reviewSuspended) return;
    reviewSuspended = true;
    version++;
    reviewRequest?.abort();
  }

  async function refresh() {
    if (syntheticReview()) {
      suspendReview();
      return;
    }
    if (fetching || document.hidden || signal.aborted) return;
    if (counter.liveView && active() && (!counter.review || reviewFrame())) {
      const view = frame()?.contentDocument?.querySelector(counter.liveView);
      const timestampAttr = privacyCounter ? 'data-privacy-review-attention' : 'data-system-update-attention';
      if (view && (!counter.review || Date.now() - Date.parse(view.getAttribute(timestampAttr) ?? '') < (counter.interval ?? 0))) return;
    }
    const requestedVersion = version;
    reviewRequest = counter.review ? new AbortController() : undefined;
    const requestSignal = reviewRequest ? AbortSignal.any([signal, reviewRequest.signal]) : signal;
    fetching = true;
    try {
      const getCount = () => fetch(counter.app.url + counter.endpoint, { cache: 'no-store', signal: requestSignal });
      let response = await getCount();
      if (response.status === 401 && !localMode && !requestSignal.aborted && !syntheticReview()) {
        const session = await renewCloudPreviewSession();
        if (session === 'unavailable' || requestSignal.aborted || syntheticReview()) {
          if (counter.review && !requestSignal.aborted && !syntheticReview() && requestedVersion === version) show(null, true);
          return;
        }
        if (session === 'ready') response = await getCount();
      }
      if (requestSignal.aborted || syntheticReview()) return;
      if (response.ok) {
        const result = await response.json();
        if (requestedVersion === version && !requestSignal.aborted && !syntheticReview()) showResult(result);
      } else if (requestedVersion === version && [401, 403].includes(response.status)) {
        if (counter.review) counter.review.computedAt = 0;
        show(0);
      } else if (counter.review && requestedVersion === version && !requestSignal.aborted) {
        show(null, true);
      }
    } catch {
      // Inquiries and Klaviyo retain their last count; privacy coverage must be explicit when unavailable.
      if (counter.review && requestedVersion === version && !requestSignal.aborted && !syntheticReview()) show(null, true);
    } finally {
      fetching = false;
      reviewRequest = undefined;
      if (resumeReviewAfterRequest) {
        resumeReviewAfterRequest = false;
        void refresh();
      }
    }
  }

  if (privacyCounter) {
    const reviewModeChanged = () => {
      if (syntheticReview()) {
        suspendReview();
        return;
      }
      if (!reviewSuspended) return;
      reviewSuspended = false;
      if (fetching) resumeReviewAfterRequest = true;
      else void refresh();
    };
    window.addEventListener('hashchange', reviewModeChanged, { signal });
    root.addEventListener('load', (event) => {
      if (event.target instanceof HTMLIFrameElement && event.target.id === 'tina-iframe') reviewModeChanged();
    }, { capture: true, signal });
  }

  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin || event.source !== frame()?.contentWindow ||
      !active() || event.data?.type !== counter.message || (counter.review && (!reviewFrame() || privacyCounter && event.data.mode === 'qa'))) return;
    version++;
    showResult(event.data);
  }, { signal });
  window.addEventListener(cloudPreviewReady, refresh, { signal });
  window.addEventListener('online', refresh, { signal });
  document.addEventListener('visibilitychange', refresh, { signal });
  const timer = window.setInterval(refresh, counter.interval ?? 30_000);
  signal.addEventListener('abort', () => window.clearInterval(timer), { once: true });
  void refresh();
}

function toolNavigation(label: string, entries: readonly typeof editorTools[number][]) {
  const navigation = document.createElement('nav');
  navigation.setAttribute('aria-label', label);
  const heading = document.createElement('h4');
  heading.className = 'uppercase font-sans font-bold text-sm text-gray-700';
  heading.textContent = label;
  navigation.append(heading, ...entries.map(toolLink));
  return navigation;
}

function showToolNavigation(root: HTMLElement) {
  const emptyPanel = root.querySelector('a[href="https://tina.io/docs/r/visual-editing-setup"]')?.closest('div');
  if (!emptyPanel || emptyPanel.querySelector('[data-dalayon-app-navigation]')) return;
  emptyPanel.dataset.dalayonAppEmpty = '';
  const globalNavigation = toolNavigation('Global', [policiesEditor, privacyRetentionEditor]);
  globalNavigation.dataset.dalayonGlobalToolNavigation = '';
  const settingsLink = document.createElement('a');
  settingsLink.className = 'flex items-center rounded-md px-2 py-2 text-sm font-medium text-gray-800 hover:bg-gray-100';
  settingsLink.dataset.dalayonEditorCollection = 'siteSettings';
  settingsLink.href = '#/~/_cms/settings';
  settingsLink.textContent = 'Global Settings';
  decorateMenuAction(settingsLink, 'siteSettings');
  globalNavigation.querySelector('a')?.before(settingsLink);
  const systemNavigation = toolNavigation('System', [systemUpdatesEditor]);
  systemNavigation.dataset.dalayonSystemNavigation = '';
  const appNavigation = toolNavigation('Apps', editorApps);
  appNavigation.dataset.dalayonAppNavigation = '';
  emptyPanel.append(globalNavigation, systemNavigation, appNavigation);
}

function groupTools(list: HTMLUListElement) {
  if (!list.querySelector(collectionLink(policiesEditor.id))) {
    const settingsRow = list.querySelector(collectionLink('siteSettings'))?.closest('li');
    if (settingsRow?.parentElement === list) {
      const policyItem = document.createElement('li');
      policyItem.append(toolLink(policiesEditor));
      settingsRow.after(policyItem);
    }
  }
  if (!list.querySelector(collectionLink(privacyRetentionEditor.id))) {
    const policyRow = list.querySelector(collectionLink(policiesEditor.id))?.closest('li');
    if (policyRow?.parentElement === list) {
      const privacyItem = document.createElement('li');
      privacyItem.append(toolLink(privacyRetentionEditor));
      policyRow.after(privacyItem);
    }
  }
  if (list.querySelector('[data-dalayon-menu-group="apps"]')) return;
  const systemItem = document.createElement('li');
  systemItem.append(toolLink(systemUpdatesEditor));
  list.append(menuHeading('system', 'System'), systemItem);
  list.append(menuHeading('apps', 'Apps'));
  for (const app of editorApps) {
    const item = document.createElement('li');
    item.append(toolLink(app));
    list.append(item);
  }
}

function groupMenus(root: HTMLElement) {
  // The visual editor and the document list each have their own menu.
  for (const link of root.querySelectorAll(homepageLink)) {
    const list = link.closest('ul');
    if (!list) continue;
    groupCollections(list);
    groupTools(list);
    for (const [name, url] of editorRoutes) {
      const editorLink = list.querySelector<HTMLAnchorElement>(collectionLink(name));
      if (!editorLink) continue;
      editorLink.dataset.dalayonEditorCollection = name;
      editorLink.setAttribute('href', '#/~' + url);
    }
    compactMenuDrawer(list);
  }
  updateCollectionRoute(root);
}

function preservePrivacyTestLink(root: HTMLElement, signal: AbortSignal) {
  const managedHash = '#/~' + privacyRetentionEditorRoute;
  const qaHash = managedHash + '?qa=1';
  const pendingAttribute = 'data-dalayon-retention-qa-pending';
  let lastHash = '';
  let pending = false;

  function sync() {
    const hash = window.location.hash;
    if (lastHash !== hash) {
      lastHash = hash;
      if (hash === qaHash) pending = true;
      else if (hash !== managedHash) pending = false;
    }
    root.toggleAttribute(pendingAttribute, pending);
    if (!pending) return;

    const frame = root.querySelector<HTMLIFrameElement>('#tina-iframe');
    if (!frame) return;
    const url = new URL(frame.src, location.origin);
    if (url.origin !== location.origin || url.pathname !== privacyRetentionEditorRoute) return;
    const loadedUrl = frame.contentDocument && new URL(frame.contentDocument.URL);
    if (frame.contentDocument?.readyState === 'complete' && loadedUrl &&
      loadedUrl.pathname === privacyRetentionEditorRoute && loadedUrl.searchParams.get('qa') === '1') {
      pending = false;
      root.removeAttribute(pendingAttribute);
      return;
    }
    // Tina's preview pathname omits URL queries on first navigation.
    if (url.searchParams.get('qa') !== '1') frame.src = privacyRetentionEditorRoute + '?qa=1';
  }

  const observer = new MutationObserver(sync);
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  window.addEventListener('hashchange', sync, { signal });
  root.addEventListener('load', (event) => {
    if (event.target instanceof HTMLIFrameElement && event.target.id === 'tina-iframe') sync();
  }, { capture: true, signal });
  signal.addEventListener('abort', () => {
    observer.disconnect();
    root.removeAttribute(pendingAttribute);
  }, { once: true });
  sync();
}

export function organizeAdminMenu(cms: TinaCMS) {
  if (typeof document === 'undefined') return;
  const root = document.getElementById('root');
  if (!root) return;
  scopeCollectionSearch(root);
  installCreateDocumentStyles();
  installCollectionListStyles();
  installAdminContrastStyles();
  installAdminMenuLayoutStyles();
  menuEvents?.abort();
  menuEvents = new AbortController();
  preservePrivacyTestLink(root, menuEvents.signal);
  const updateCollectionList = createCollectionListUpdater(root, cms, menuEvents.signal);
  const syncLocation = protectEditorNavigation(root, cms, menuEvents.signal);
  const updateMedia = installMediaAccessibility(root, menuEvents.signal);
  let clearedToolState: typeof cms.state | undefined;
  const clearSettledToolForms = () => {
    const tool = activeEditorTool(location.hash);
    const previewDocument = root.querySelector<HTMLIFrameElement>('#tina-iframe')?.contentDocument;
    if (!tool || previewDocument?.readyState !== 'complete') return;
    const url = new URL(previewDocument.URL);
    if (url.origin !== location.origin || activeEditorTool('#/~' + url.pathname)?.id !== tool.id) return;

    const state = cms.state;
    if (!state || state === clearedToolState || (!state.forms.length && !state.formLists.length)) return;
    if (state.forms.some(({ tinaForm }) => tinaForm.dirty || tinaForm.submitting)) return;

    // Tina's pending preview queries can register a previous page's forms after its URL changes.
    // Tool dashboards have no editable Tina forms. Wait for the destination iframe to finish loading.
    clearedToolState = state;
    cms.removeAllForms();
    cms.dispatch({ type: 'form-lists:clear' });
  };
  root.addEventListener('load', (event) => {
    if (event.target instanceof HTMLIFrameElement && event.target.id === 'tina-iframe') clearSettledToolForms();
  }, { capture: true, signal: menuEvents.signal });
  root.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[data-dalayon-editor-collection]');
    const url = link && editorRoutes.get(link.dataset.dalayonEditorCollection ?? '');
    if (!url) return;
    event.preventDefault();
    navigateEditorPage({ url });
    if (activeEditorTool('#/~' + url)) {
      link?.closest('.z-overlay')?.querySelector<HTMLButtonElement>('.w-96 button.pointer-events-auto.p-2')?.click();
    }
  }, { capture: true, signal: menuEvents.signal });

  menuObserver?.disconnect();
  menuObserver = new MutationObserver((changes) => {
    syncLocation();
    clearSettledToolForms();
    updateCollectionRoute(root);
    updateCollectionList();
    updateMedia();
    if (changes.some(({ addedNodes }) => Array.from(addedNodes).some(node =>
      node instanceof Element && (node.matches(groupLinks) || node.querySelector(groupLinks))))) {
      groupMenus(root);
    }
  });
  menuObserver.observe(root, { childList: true, subtree: true });
  clearSettledToolForms();
  groupMenus(root);
  if (cms.api.tina) {
    const localMode = cms.api.tina.isLocalMode;
    for (const counter of appCounters) {
      if (!localMode || counter.review) watchAppCounter(counter, root, menuEvents.signal, localMode);
    }
  }
  updateCollectionList();
}
