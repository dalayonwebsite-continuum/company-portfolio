import { articleCategoryLabel } from '../src/lib/article-categories';
import type { TinaAdminApi, TinaCMS } from 'tinacms';
import { articleDirectories, publishedPath, templatePreviewPath, type EditorialCollection, type EditorPage } from '../src/lib/editor-pages';
import { getPolicyDefinition } from '../src/lib/policies';
import { getEditorPages } from './editor-pages';
import { visibilityBadges } from './publishing-status';
import { createCollectionFilters, reconcileCollectionEntries } from './collection-filters';
import { createCollectionFolders } from './collection-folders';

const collectionDirectories = { ...articleDirectories, sitePage: 'src/content/site-pages/' };
function currentStatusCollection() {
  const name = window.location.hash.match(/^#\/collections\/([^/?#]+)/)?.[1];
  return name === 'blog' || name === 'project' || name === 'sitePage' ? name : undefined;
}

function redirectPolicyDuplicate() {
  const filename = window.location.hash.match(/^#\/collections\/duplicate\/sitePage\/(?:~\/)?([^/?#]+)\/?(?:[?#]|$)/)?.[1];
  if (!filename) return false;
  let policy;
  try {
    policy = getPolicyDefinition(decodeURIComponent(filename));
  } catch {
    return false;
  }
  if (!policy) return false;
  // The actual policy editor always works with its canonical record and URL.
  window.location.replace('#/~' + policy.previewPath);
  return true;
}

function metadataCell(row: HTMLTableRowElement, tag: 'td' | 'th', name: string) {
  const existing = row.querySelector<HTMLTableCellElement>(`[data-dalayon-collection-column="${name}"]`);
  if (existing) return existing;
  const cell = document.createElement(tag);
  cell.dataset.dalayonCollectionColumn = name;
  row.insertBefore(cell, row.lastElementChild);
  return cell;
}

function addCollectionColumns(root: HTMLElement, collection: EditorialCollection, entries: Map<string, EditorPage> | undefined,
  missingStatus: (path: string, title: string | undefined) => string) {
  const table = Array.from(root.querySelectorAll('table')).find((candidate) =>
    Array.from(candidate.tHead?.rows[0]?.cells ?? []).some((cell) => cell.textContent === 'Template'));
  const header = table?.tHead?.rows[0];
  if (!table || !header) return;
  const pages = collection === 'sitePage';
  header.lastElementChild?.setAttribute('aria-label', 'Actions');

  for (const label of pages ? ['Status'] : ['Category', 'Status']) {
    const cell = metadataCell(header, 'th', label);
    cell.scope = 'col';
    cell.className = header.cells[0].className;
    if (cell.textContent !== label) cell.textContent = label;
  }

  for (const row of table.tBodies[0]?.rows ?? []) {
    const titleCell = row.cells[0];
    const path = titleCell?.querySelector('a > span > span:last-child')?.textContent?.trim();
    const link = titleCell?.querySelector<HTMLAnchorElement>('a');
    if (link && !link.hasAttribute('href')) {
      const preview = path && templatePreviewPath(path);
      const folder = row.cells[1]?.colSpan === 4 ? row.cells[1]?.firstElementChild?.textContent?.trim() : undefined;
      const href = preview ? '#/~' + preview : folder?.startsWith('/')
        ? `#/collections/${collection}/~/${folder.slice(1).split('/').map(encodeURIComponent).join('/')}` : undefined;
      if (href) {
        link.dataset.dalayonCollectionLink = '';
        link.href = href;
      }
    }
    if (!path?.startsWith(collectionDirectories[collection])) continue;
    const entry = entries?.get(path);
    const title = titleCell.querySelector('a > span > span:first-child')?.textContent?.trim();
    const actions = row.lastElementChild?.querySelector<HTMLButtonElement>('button[aria-haspopup]');
    if (actions) {
      const fixedPolicy = pages && Boolean(getPolicyDefinition(path));
      if (fixedPolicy) {
        if (!actions.hasAttribute('data-dalayon-policy-actions-disabled')) {
          actions.dataset.dalayonPolicyActionsDisabled = String(actions.disabled);
        }
        if (!actions.disabled) actions.disabled = true;
        actions.title = 'Use Global > Policies to edit this fixed policy document.';
      } else if (actions.hasAttribute('data-dalayon-policy-actions-disabled')) {
        actions.disabled = actions.dataset.dalayonPolicyActionsDisabled === 'true';
        delete actions.dataset.dalayonPolicyActionsDisabled;
        actions.removeAttribute('title');
      }
      actions.setAttribute('aria-label', title ? `Actions for ${title}` : 'Document actions');
    }
    if (collection !== 'sitePage') {
      const category = metadataCell(row, 'td', 'Category');
      category.className = 'px-3 py-3 text-sm text-gray-900';
      const categoryLabel = entry ? articleCategoryLabel(entry.category, collection) ?? 'Uncategorized' : '—';
      if (category.textContent !== categoryLabel) category.textContent = categoryLabel;
      let caption = titleCell.querySelector('[data-dalayon-title-category]');
      if (!caption) {
        caption = document.createElement('span');
        caption.setAttribute('data-dalayon-title-category', '');
        titleCell.append(caption);
      }
      const categoryText = entry ? categoryLabel : '';
      if (caption.textContent !== categoryText) caption.textContent = categoryText;
    }

    const status = metadataCell(row, 'td', 'Status');
    status.className = 'px-3 py-3 whitespace-nowrap';
    const badge = entry ? visibilityBadges[entry.publishedUrl ? 'published' : 'draft'] : undefined;
    const label = badge?.label ?? missingStatus(path, title);
    if (status.textContent === label) continue;
    const pill = document.createElement('span');
    pill.textContent = label;
    if (badge) {
      pill.className = 'inline-flex items-center rounded-full px-2 py-1 text-xs font-semibold';
      pill.style.backgroundColor = badge.backgroundColor;
      pill.style.color = badge.color;
    }
    status.replaceChildren(pill);
  }
}

export function createCollectionListUpdater(root: HTMLElement, cms: TinaCMS, signal: AbortSignal) {
  const updateFilters = createCollectionFilters(root, cms);
  const updateFolders = createCollectionFolders(root, cms, signal);
  const admin: TinaAdminApi = cms.api.admin;
  let active: EditorialCollection | undefined;
  let projectRoute: string | undefined;
  let request: AbortController | undefined;
  let entries: Map<string, EditorPage> | undefined;
  let metadataFailed = false;
  const lookups = new Map<string, 'loading' | 'unavailable'>();
  signal.addEventListener('abort', () => request?.abort(), { once: true });
  window.addEventListener('hashchange', redirectPolicyDuplicate, { signal });

  function render(collection: EditorialCollection) {
    addCollectionColumns(root, collection, entries, (path, title) => {
      if (!entries || !request) return metadataFailed ? 'Unavailable' : 'Loading…';
      const pending = lookups.get(path);
      if (pending) return pending === 'loading' ? 'Loading…' : 'Unavailable';

      // Tina can list a newly written file before the separate page index includes it.
      const current = request;
      const relativePath = path.slice(collectionDirectories[collection].length);
      lookups.set(path, 'loading');
      void admin.fetchDocument(collection, relativePath).then(async ({ document }) => {
        if (current.signal.aborted) return;
        const url = templatePreviewPath(path);
        const values = document?._values as Partial<EditorPage> & { title?: string; draft?: boolean } | undefined;
        if (!values || !url) throw new Error('Collection document metadata unavailable.');

        // A native rename leaves the title intact. Verify matching rows before retaining them
        // in the filtered list, since its index may still contain the previous filename.
        const name = values.title ?? title ?? relativePath;
        const matching = [...(entries?.values() ?? [])].filter((entry) => entry.path !== path && entry.name === name);
        await Promise.all(matching.map(async (entry) => {
          const oldPath = entry.path.slice(collectionDirectories[collection].length);
          try {
            await admin.fetchDocument(collection, oldPath);
          } catch (error) {
            if (!current.signal.aborted && entries?.get(entry.path) === entry &&
              error instanceof Error && error.message.includes(`Unable to find record ${entry.path}`)) {
              entries.delete(entry.path);
            }
          }
        }));
        if (current.signal.aborted) return;
        entries?.set(path, {
          path, url, name,
          publishedUrl: values.draft === false ? publishedPath(collection, relativePath) : undefined,
          category: values.category, author: values.author, date: values.date,
          featured: values.featured, showInNavigation: values.showInNavigation, hideTitle: values.hideTitle,
        });
        render(collection);
      }).catch(() => {
        if (current.signal.aborted) return;
        lookups.set(path, 'unavailable');
        render(collection);
      });
      return 'Loading…';
    });
    updateFilters(collection, entries);
  }

  function refresh(collection: EditorialCollection) {
    const next = new AbortController();
    request = next;
    metadataFailed = false;
    void getEditorPages(next.signal, collection).then((pages) => {
      if (next.signal.aborted || currentStatusCollection() !== collection) return;
      metadataFailed = !pages;
      entries = pages ? new Map(reconcileCollectionEntries(pages).map((entry) => [entry.path, entry])) : undefined;
      render(collection);
    });
  }

  root.addEventListener('click', (event) => {
    const link = event.target instanceof Element ? event.target.closest('a[data-dalayon-collection-link]') : null;
    if (!link) return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) event.stopPropagation();
    else event.preventDefault(); // Tina's own click handler supplies routing and folder history.
  }, { capture: true, signal });

  return () => {
    if (redirectPolicyDuplicate()) return;
    const collection = currentStatusCollection();
    const nextProjectRoute = collection === 'project' ? window.location.hash : undefined;
    const changedCollection = active !== collection;
    if (changedCollection) {
      root.querySelectorAll('[data-dalayon-collection-column]').forEach((cell) => cell.remove());
      entries = undefined;
      active = collection;
    }
    if (changedCollection || projectRoute !== nextProjectRoute) {
      projectRoute = nextProjectRoute;
      request?.abort();
      lookups.clear();
      if (active) refresh(active);
    }
    if (active) render(active);
    else updateFilters(active, entries);
    updateFolders(active);
  };
}
