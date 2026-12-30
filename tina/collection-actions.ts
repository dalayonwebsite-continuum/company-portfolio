import type { TinaAdminApi, TinaCMS } from 'tinacms';
import type { EditorPage } from '../src/lib/editor-pages';
import { getPolicyDefinition } from '../src/lib/policies';

const buttonStyle = 'rounded border border-gray-200 px-3 py-2 text-sm font-medium hover:bg-gray-50';
export type CollectionDocumentChange = { entry: EditorPage; newPath?: string };

export function actionButton(label: string, style = buttonStyle) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = style;
  button.textContent = label;
  return button;
}

export function createCollectionActionDialog(titleId: string, container?: HTMLElement) {
  const dialog = document.createElement('dialog');
  dialog.dataset.dalayonCollectionActionDialog = '';
  const heading = document.createElement('h2');
  heading.id = titleId;
  heading.className = 'mb-3 text-lg font-semibold';
  dialog.setAttribute('aria-labelledby', heading.id);
  const content = document.createElement('div');
  dialog.append(heading, content);
  container?.append(dialog);
  return { dialog, heading, content };
}

export function createFilteredDocumentActions(cms: TinaCMS, container: HTMLElement, refresh: (change: CollectionDocumentChange) => void) {
  const { dialog, heading, content } = createCollectionActionDialog('dalayon-collection-action-title', container);
  let pending = false;
  dialog.addEventListener('cancel', (event) => {
    if (pending) event.preventDefault();
  });

  function confirmAction(label: string, filename: string, entry: EditorPage, perform: (newName: string) => Promise<string | void>, parse = (value: string) => value) {
    const rename = label === 'Rename';
    const form = document.createElement('form');
    form.className = 'grid gap-3 text-sm';
    heading.textContent = `${label} ${filename}`;
    const message = document.createElement('p');
    message.textContent = rename ? 'Renaming changes this document’s URL.' : 'This permanently deletes the document and removes references to it.';
    form.append(message);

    const input = document.createElement('input');
    if (rename) {
      const field = document.createElement('label');
      field.textContent = 'New filename';
      input.className = 'rounded border border-gray-300 px-3 py-2';
      input.required = true;
      field.append(input);
      form.append(field);
    }

    const errorMessage = document.createElement('p');
    errorMessage.className = 'text-red-700';
    errorMessage.setAttribute('role', 'alert');
    const controls = document.createElement('div');
    controls.className = 'flex justify-end gap-2';
    const cancel = actionButton('Cancel');
    cancel.onclick = () => dialog.close();
    const submit = actionButton(label, `rounded px-3 py-2 text-sm font-medium text-white ${rename ? 'bg-blue-700' : 'bg-red-700'}`);
    submit.type = 'submit';
    controls.append(cancel, submit);
    form.append(errorMessage, controls);
    content.replaceChildren(form);
    (rename ? input : cancel).focus();

    form.onsubmit = async (event) => {
      event.preventDefault();
      if (pending) return;
      const name = parse(input.value.trim());
      if (rename && (!name || name === filename)) {
        errorMessage.textContent = 'Enter a different filename.';
        input.focus();
        return;
      }
      pending = true;
      input.disabled = cancel.disabled = submit.disabled = true;
      submit.setAttribute('aria-busy', 'true');
      submit.textContent = rename ? 'Renaming…' : 'Deleting…';
      errorMessage.textContent = '';
      try {
        const newPath = await perform(name);
        dialog.close();
        refresh({ entry, newPath: newPath ?? undefined });
      } catch (error) {
        errorMessage.textContent = rename && error instanceof Error && /already exists/i.test(error.message)
          ? 'That filename is already in use. Enter a different name.'
          : `Could not ${label.toLowerCase()} the document. Try again.`;
      } finally {
        pending = false;
        input.disabled = cancel.disabled = submit.disabled = false;
        submit.removeAttribute('aria-busy');
        submit.textContent = label;
      }
    };
  }

  return (entry: EditorPage, collection: string) => {
    const trigger = actionButton('⋮', 'inline-flex h-11 w-11 items-center justify-center rounded text-xl hover:bg-gray-100 focus-visible:ring-2');
    trigger.dataset.dalayonFilterAction = '';
    trigger.setAttribute('aria-label', `Actions for ${entry.name}`);
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.onclick = () => {
      if (dialog.open || pending) return;
      const admin: TinaAdminApi = cms.api.admin;
      const definition = admin.schema.getCollection(collection);
      const ui = definition.ui;
      const relativePath = entry.path.slice(definition.path.length + 1);
      const extensionIndex = relativePath.lastIndexOf('.');
      const stem = relativePath.slice(0, extensionIndex);
      const filename = stem.slice(stem.lastIndexOf('/') + 1);
      const folder = stem.slice(0, -filename.length);
      const target = `/${collection}/~/${stem.split('/').map(encodeURIComponent).join('/')}`;
      const choices = document.createElement('div');
      choices.className = 'grid gap-1';
      const link = (label: string, route: string) => {
        const anchor = document.createElement('a');
        anchor.className = `${buttonStyle} block`;
        anchor.textContent = label;
        anchor.href = `#/collections/${route}${target}`;
        anchor.onclick = () => dialog.close();
        choices.append(anchor);
      };
      const action = (label: string, run: () => void) => {
        const control = actionButton(label, `${buttonStyle} text-left`);
        control.onclick = run;
        choices.append(control);
      };

      heading.textContent = `Actions for ${entry.name}`;
      link('Edit in Admin', 'edit');
      const fixedPolicy = collection === 'sitePage' && Boolean(getPolicyDefinition(entry.path));
      if (!fixedPolicy && ui?.allowedActions?.create !== false) link('Duplicate', 'duplicate');
      if (!fixedPolicy && ui?.allowedActions?.delete !== false) {
        action('Rename', () => confirmAction('Rename', filename, entry, async (name) => {
          const newRelativePath = folder + name + relativePath.slice(extensionIndex);
          await admin.renameDocument({ collection, relativePath, newRelativePath });
          return definition.path + '/' + newRelativePath;
        }, ui?.filename?.parse));
        if (!admin.api.usingProtectedBranch()) {
          action('Delete', () => confirmAction('Delete', filename, entry, () => admin.deleteDocument({ collection, relativePath })));
        }
      }
      action('Close', () => dialog.close());
      content.replaceChildren(choices);
      dialog.showModal();
    };
    return trigger;
  };
}
