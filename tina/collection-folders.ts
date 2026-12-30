import type { TinaAdminApi, TinaCMS } from 'tinacms';
import { projectFolderSlug, validProjectFolderName, type ProjectFolderUrl } from '../src/lib/editor-pages';
import { cloudPreviewReady } from './cloud-preview';
import { actionButton, createCollectionActionDialog } from './collection-actions';

const route = '#/collections/project/~';
const folderFeedbackKey = 'dalayon-folder-action-result';
const parentOf = (path: string) => path.split('/').slice(0, -1).join('/');
const folderRoute = (path: string) => path ? route + '/' + path.split('/').map(encodeURIComponent).join('/') : route;

type FolderResult = { files?: number; folders?: string[]; path?: string; revision?: string; urls?: ProjectFolderUrl[]; error?: string };
type FolderScan = { hash: string; folders?: Set<string>; error?: string };

async function requestFolder(path: string, fields: { action: 'list' | 'inspect' | 'rename' | 'delete'; name?: string; expectedFiles?: number; revision?: string; includeUrls?: boolean }) {
  const response = await fetch('/_cms/project-folders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path, ...fields }),
  });
  const result: FolderResult = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Could not reach the folder controls. Try again.');
  return result;
}

async function showRenameImpact(path: string, input: HTMLInputElement, parent: HTMLElement, message: HTMLElement) {
  const current = '/work/' + projectFolderSlug(path) + '/';
  const list = document.createElement('ul');
  list.className = 'grid max-h-44 gap-2 overflow-auto text-xs';
  const rules = document.createElement('textarea');
  rules.readOnly = true;
  rules.rows = 3;
  rules.className = 'w-full rounded border border-gray-300 p-2 font-mono text-xs';
  rules.setAttribute('aria-label', 'Netlify redirect rules');
  const redirects = document.createElement('details');
  const title = document.createElement('summary');
  title.textContent = 'Redirect rules for the next Netlify deploy';
  const instructions = document.createElement('p');
  instructions.textContent = 'Copy these rules into public/_redirects before deploying the rename.';
  redirects.append(title, instructions, rules);
  redirects.hidden = true;
  parent.append(list, redirects);
  message.textContent = 'Checking case study URLs…';

  try {
    const result = await requestFolder(path, { action: 'inspect', includeUrls: true });
    const { urls = [] } = result;
    const render = () => {
      const name = input.value.trim();
      const next = '/work/' + [parentOf(path), name].filter(Boolean).map(projectFolderSlug).join('/') + '/';
      const affected = validProjectFolderName(name) && next !== current ? urls : [];
      message.textContent = affected.length ? `${affected.length} case study ${affected.length === 1 ? 'URL will' : 'URLs will'} change.`
        : urls.length ? 'Enter a new folder name to check the URL changes.' : 'No case study URLs change when this folder is renamed.';
      list.replaceChildren(...affected.map(({ path: from, published }) => {
        const item = document.createElement('li');
        const to = next + from.slice(current.length);
        item.textContent = `${published ? 'Ready to publish' : 'Draft'} · ${from} → ${to}`;
        return item;
      }));
      rules.value = affected.filter(({ published }) => published).map(({ path: from }) => `${from} ${next + from.slice(current.length)} 301`).join('\n');
      redirects.hidden = !rules.value;
    };
    input.addEventListener('input', render);
    render();
    return result;
  } catch (failure) {
    message.textContent = failure instanceof Error ? failure.message : 'Could not check the case study URLs.';
    throw failure;
  }
}

async function folderIndexed(admin: TinaAdminApi, path: string) {
  const parent = parentOf(path);
  const folder = parent ? '~/' + parent : '~';
  let cursor: string | undefined;
  do {
    const result = await admin.fetchCollection('project', true, folder, cursor, undefined, 'asc');
    if (!('documents' in result)) return false;
    if (result.documents?.edges?.some(({ node }) => node.__typename === 'Folder' && node.path === '~/' + path)) return true;
    const info = result.documents?.pageInfo;
    cursor = info?.hasNextPage && info.endCursor !== cursor ? info.endCursor : undefined;
  } while (cursor);
  return false;
}

export function createCollectionFolders(root: HTMLElement, cms: TinaCMS, signal: AbortSignal) {
  const { dialog, heading, content } = createCollectionActionDialog('dalayon-folder-action-title');
  const status = document.createElement('p');
  status.className = 'my-2 text-sm text-amber-800';
  status.setAttribute('role', 'status');
  let pending = false;
  let scan: FolderScan | undefined;
  const isLocal = cms.api.tina?.isLocalMode === true;
  const previousFeedback = history.state?.[folderFeedbackKey];
  if (typeof previousFeedback === 'string') {
    const { [folderFeedbackKey]: _, ...state } = history.state;
    history.replaceState(state, '');
    cms.alerts.success(previousFeedback);
  }
  dialog.addEventListener('cancel', (event) => { if (pending) event.preventDefault(); });
  dialog.addEventListener('close', () => { if (!dialog.open) dialog.remove(); });
  signal.addEventListener('abort', () => status.remove(), { once: true });

  async function refresh(path: string, renamed: string | undefined, originalRoute: string) {
    const indexedPath = renamed ?? path;
    for (let attempt = 0; attempt < 10; attempt++) {
      const indexed = await folderIndexed(cms.api.admin, indexedPath).catch(() => undefined);
      if (indexed === Boolean(renamed)) break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    const message = renamed ? 'Folder renamed.' : 'Folder deleted.';
    if (window.location.hash !== originalRoute) {
      cms.alerts.success(message);
      return;
    }
    const target = originalRoute === folderRoute(path) ? folderRoute(renamed ?? parentOf(path)) : originalRoute;
    history.replaceState({ ...history.state, [folderFeedbackKey]: message }, '', target);
    window.location.reload();
  }

  function confirm(path: string, action: 'rename' | 'delete') {
    const originalRoute = window.location.hash;
    const renaming = action === 'rename';
    const title = renaming ? 'Rename folder' : 'Delete folder';
    heading.textContent = title;
    const form = document.createElement('form');
    form.className = 'grid gap-3 text-sm';
    const message = document.createElement('p');
    const error = document.createElement('p');
    error.className = 'text-red-700';
    error.setAttribute('role', 'alert');
    form.append(message);
    const input = document.createElement('input');
    const folderName = path.split('/').at(-1) ?? path;
    let renameImpact: Promise<FolderResult> | undefined;
    if (renaming) {
      const field = document.createElement('label');
      field.textContent = 'New folder name';
      input.className = 'rounded border border-gray-300 px-3 py-2';
      input.value = folderName;
      input.required = true;
      field.append(input);
      form.append(field);
      renameImpact = showRenameImpact(path, input, form, message);
    }

    const controls = document.createElement('div');
    controls.className = 'flex justify-end gap-2';
    const cancel = actionButton('Cancel');
    cancel.onclick = () => dialog.close();
    const submit = actionButton(title, `rounded px-3 py-2 text-sm font-medium text-white ${renaming ? 'bg-blue-700' : 'bg-red-700'}`);
    submit.type = 'submit';
    controls.append(cancel, submit);
    form.append(error, controls);
    content.replaceChildren(form);
    (renaming ? input : cancel).focus();
    if (renaming) input.select();

    let expectedFiles: number | undefined;
    let revision: string | undefined;
    if (renameImpact) {
      submit.disabled = true;
      void renameImpact.then((result) => {
        revision = result.revision;
        submit.disabled = false;
      }).catch(() => {});
    }
    if (!renaming) {
      submit.disabled = true;
      message.textContent = 'Checking folder contents…';
      void requestFolder(path, { action: 'inspect' }).then(({ files, revision: inspectedRevision }) => {
        if (files === undefined) throw new Error('Could not check the folder contents.');
        expectedFiles = files;
        revision = inspectedRevision;
        const contents = files ? `its ${files} ${files === 1 ? 'file' : 'files'}, including contents of nested folders` : 'any empty subfolders';
        message.textContent = isLocal ? `Delete “${folderName}” and ${contents} from this checkout?`
          : `Delete “${folderName}” and ${contents} in one GitHub commit?`;
        submit.disabled = false;
      }).catch((failure: Error) => { message.textContent = failure.message; });
    }

    form.onsubmit = async (event) => {
      event.preventDefault();
      if (pending || submit.disabled) return;
      pending = true;
      input.disabled = cancel.disabled = submit.disabled = true;
      submit.setAttribute('aria-busy', 'true');
      submit.textContent = renaming ? 'Renaming…' : 'Deleting…';
      error.textContent = '';
      try {
        const result = await requestFolder(path, { action, name: renaming ? input.value.trim() : undefined, expectedFiles, revision });
        submit.textContent = 'Updating list…';
        await refresh(path, result.path, originalRoute);
        dialog.close();
      } catch (failure) {
        error.textContent = failure instanceof Error ? failure.message : 'Could not update the folder.';
      } finally {
        pending = false;
        input.disabled = cancel.disabled = submit.disabled = false;
        submit.removeAttribute('aria-busy');
        submit.textContent = title;
      }
    };
  }

  function mountTrigger(host: HTMLElement, path: string) {
    const existing = host.querySelector<HTMLButtonElement>(':scope > [data-dalayon-folder-action]');
    if (existing?.dataset.dalayonFolderAction === path) return;
    existing?.remove();
    const trigger = actionButton('⋮', 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded text-xl hover:bg-gray-100 focus-visible:ring-2');
    const name = path.split('/').at(-1) ?? path;
    trigger.dataset.dalayonFolderAction = path;
    trigger.setAttribute('aria-label', `Folder actions for ${name}`);
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.onclick = () => {
      if (dialog.open || pending) return;
      heading.textContent = `Folder actions for ${name}`;
      const choices = document.createElement('div');
      choices.className = 'grid gap-1';
      const rename = actionButton('Rename folder');
      rename.onclick = () => confirm(path, 'rename');
      const remove = actionButton('Delete folder');
      remove.onclick = () => confirm(path, 'delete');
      const close = actionButton('Close');
      close.onclick = () => dialog.close();
      choices.append(rename, remove, close);
      content.replaceChildren(choices);
      document.body.append(dialog);
      dialog.showModal();
    };
    host.append(trigger);
  }

  function updateFolderRows(table: HTMLTableElement, currentPath: string, folders?: Set<string>) {
    const shown = new Set<string>();
    for (const row of table.tBodies[0]?.rows ?? []) {
      const pathCell = row.cells[1];
      const path = pathCell?.querySelector(':scope > span')?.textContent?.trim();
      if (row.cells.length !== 2 || pathCell?.colSpan !== 4 || !path?.startsWith('/')) continue;
      const folder = path.slice(1);
      // Tina can retain entries for folders whose files have moved or been deleted.
      row.hidden = (folders ? !folders.has(folder) : false) || shown.has(folder);
      if (row.hidden) continue;
      shown.add(folder);
      pathCell.dataset.dalayonFolderPath = '';
      mountTrigger(pathCell, folder);
    }
    const breadcrumb = currentPath && table.querySelector<HTMLElement>('tbody > tr:first-child > td[colspan="5"] > div');
    if (currentPath && breadcrumb) mountTrigger(breadcrumb, currentPath);
  }

  function update(collection?: string) {
    if (collection !== 'project') {
      scan = undefined;
      status.remove();
      return;
    }
    const hash = window.location.hash;
    const current = hash.match(/^#\/collections\/project\/~\/([^?#]+)$/)?.[1];
    const currentPath = current ? decodeURIComponent(current) : '';
    if (scan?.hash !== hash) {
      const result: FolderScan = { hash };
      scan = result;
      const stillCurrent = () => !signal.aborted && scan === result && window.location.hash === hash;
      void requestFolder(currentPath, { action: 'list' }).then(({ folders }) => {
        if (!stillCurrent()) return;
        if (!folders) throw new Error('Could not load the folder list.');
        const prefix = currentPath ? currentPath + '/' : '';
        result.folders = new Set(folders.map((name) => prefix + name));
        update('project');
      }).catch((error: unknown) => {
        if (!stillCurrent()) return;
        result.error = error instanceof Error ? error.message : 'Could not load the folder list.';
        update('project');
      });
    }
    const table = root.querySelector<HTMLTableElement>('.overflow-x-auto > table');
    const container = table?.parentElement;
    if (container && scan.error) {
      const message = `Folder actions unavailable. ${scan.error}`;
      if (status.textContent !== message) status.textContent = message;
      if (container.previousElementSibling !== status) container.before(status);
    } else {
      status.remove();
    }
    if (table && scan.folders) updateFolderRows(table, currentPath, isLocal ? scan.folders : undefined);
  }

  if (!isLocal) window.addEventListener(cloudPreviewReady, () => {
    if (!window.location.hash.startsWith(route) || scan?.folders) return;
    scan = undefined;
    update('project');
  }, { signal });
  return update;
}
