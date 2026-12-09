const viewOptions = [
  { id: 'outline', label: 'Sections' },
  { id: 'edit', label: 'Settings' },
  { id: 'preview', label: 'Preview' },
] as const;

type MobileEditorView = typeof viewOptions[number]['id'];

let currentView: MobileEditorView | null = null;
let selectView: ((view: MobileEditorView) => boolean) | undefined;
const listeners = new Set<() => void>();

export function getMobileEditorView() { return currentView; }

export function watchMobileEditorView(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function showMobileEditorView(view: MobileEditorView) {
  return selectView?.(view) ?? false;
}

export function createMobileEditorViews(onViewChange: () => void) {
  const media = window.matchMedia('(max-width: 739px)');
  const navigation = document.createElement('nav');
  navigation.dataset.dalayonMobileViews = '';
  navigation.setAttribute('aria-label', 'Mobile editor views');

  const empty = document.createElement('p');
  empty.dataset.dalayonMobileEditEmpty = '';
  empty.textContent = 'Choose an item in Sections to open its settings here.';

  let viewport: HTMLElement | null = null;
  let route = '';
  let selected: MobileEditorView = 'outline';

  const buttons = viewOptions.map(({ id, label }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', () => {
      if (id === 'edit' && !document.querySelector('.dalayon-editor-form [data-section-settings-header]')) {
        const settings = document.querySelector<HTMLButtonElement>('.dalayon-page-settings-toggle');
        if (settings && !settings.closest('.dalayon-page-settings')?.querySelector('.dalayon-outline-disclosure[data-open="true"]')) {
          settings.click();
        }
      }
      show(id);
    });
    navigation.append(button);
    return { id, button };
  });

  function sync() {
    const active = viewport && media.matches ? selected : null;
    if (viewport) {
      if (active) viewport.dataset.dalayonMobileView = active;
      else delete viewport.dataset.dalayonMobileView;
    }
    for (const { id, button } of buttons) button.setAttribute('aria-pressed', String(id === active));
    if (currentView === active) return;
    currentView = active;
    listeners.forEach((listener) => listener());
    onViewChange();
  }

  function show(view: MobileEditorView) {
    if (!media.matches || !viewport) return false;
    const changing = view !== selected;
    selected = view;
    sync();
    if (changing) buttons.find(({ id }) => id === view)?.button.focus({ preventScroll: true });
    return true;
  }

  selectView = show;
  media.addEventListener('change', sync);
  return {
    mount(next: HTMLElement | null) {
      if (viewport === next) return;
      if (viewport) delete viewport.dataset.dalayonMobileView;
      viewport = next;
      if (viewport) viewport.append(navigation, empty);
      else {
        navigation.remove();
        empty.remove();
      }
      sync();
    },
    syncPage(initialView: MobileEditorView = 'outline') {
      if (route === window.location.hash) return;
      route = window.location.hash;
      selected = initialView;
      sync();
    },
  };
}

const mobile = 'body:has([data-dalayon-mobile-view])';
const outline = 'body:has([data-dalayon-mobile-view="outline"])';
const edit = 'body:has([data-dalayon-mobile-view="edit"])';
const preview = 'body:has([data-dalayon-mobile-view="preview"])';
const resizeHandle = '[data-testid="resize-handle"]';
const rail = `:has(> ${resizeHandle})`;
const railWrapper = `:has(> * > ${resizeHandle})`;
const sidebar = `${rail} > div.h-full`;
const settings = '.dalayon-editor-form:has([data-section-settings-header])';
const mobileToolbar = '[data-dalayon-mobile-view] > [data-dalayon-preview-toolbar]';

export const mobileEditorStyles = `
[data-dalayon-mobile-views],
[data-dalayon-mobile-edit-empty] { display: none; }

${mobile} {
  --dalayon-mobile-actions-height: 44px;
  --dalayon-mobile-dock-height: calc(48px + env(safe-area-inset-bottom, 0px));
  --dalayon-mobile-save-width: 156px;
}

${mobile} div:has(> [data-dalayon-mobile-view]) { block-size: 100dvh; }
[data-dalayon-mobile-view] { padding-block: var(--dalayon-mobile-actions-height) var(--dalayon-mobile-dock-height); }

${mobile} ${rail} {
  width: 100vw !important;
  max-width: 100vw !important;
  block-size: calc(100dvh - var(--dalayon-mobile-dock-height));
}

${mobile} ${sidebar} {
  left: 0 !important;
  visibility: visible !important;
  pointer-events: auto;
  padding-block-start: var(--dalayon-mobile-actions-height);
  border-inline-end: 0;
  transition: none !important;
}

${mobile} button:is([aria-label="Hide editing panel"], [aria-label="Show editing panel"]),
${mobile} :is(.dalayon-outline-handoff, .dalayon-settings-handoff) { display: none; }

${mobile} .dalayon-editor-form ~ .h-16 {
  block-size: var(--dalayon-mobile-actions-height);
  background: #f8f9fc;
  visibility: visible !important;
  opacity: 1 !important;
  pointer-events: auto;
  transition: none;
}

${mobile} .dalayon-editor-form ~ .h-16 > div > button { block-size: 36px; min-inline-size: 0; padding-inline: 8px; }

${outline} ${settings},
${outline} .dalayon-page-settings > .dalayon-outline-disclosure { display: none; }

${edit} ${settings} {
  position: relative;
  inset: auto;
  flex: 1 1 0;
  inline-size: 100%;
  min-block-size: 0;
  border: 0;
  border-radius: 0;
  box-shadow: none;
  translate: none !important;
  opacity: 1 !important;
  visibility: visible !important;
  transition: none;
}

${edit}:has(.dalayon-editor-form [data-section-settings-header]) .dalayon-outline-slot {
  position: absolute;
  inset: 0;
  visibility: hidden;
  pointer-events: none;
}

${edit} .dalayon-outline-slot [data-dalayon-settings-menu]:popover-open { pointer-events: auto; }
${edit}:not(:has(.dalayon-editor-form [data-section-settings-header])) .dalayon-page-controls > :not(.dalayon-page-settings),
${edit} .dalayon-editor-form ~ :is(.dalayon-publish-panel-slot, .flex-none.border-t:not(.h-16)) { display: none; }

/* Tina's fixed sidebar wrappers cover the preview even when the panel is hidden. */
${preview} :is(${railWrapper}, ${rail}, ${sidebar}) {
  pointer-events: none;
}

${preview} ${sidebar} { visibility: hidden !important; }

[data-dalayon-mobile-view] > :is(#tina-iframe, [data-dalayon-link-preview]) {
  inline-size: 100% !important;
  zoom: 1 !important;
  box-shadow: none !important;
}
[data-dalayon-mobile-view]:not([data-dalayon-mobile-view="preview"]) > :is(#tina-iframe, [data-dalayon-link-preview]) {
  visibility: hidden;
}

${mobileToolbar} {
  position: fixed;
  z-index: 9001;
  inset: 0 var(--dalayon-mobile-save-width) auto 0;
  block-size: var(--dalayon-mobile-actions-height);
  justify-content: flex-start;
  padding: 4px 8px !important;
  border: 0;
}
${mobileToolbar} > :is([data-dalayon-preview-inspector], [data-dalayon-preview-modes], [data-dalayon-preview-link]),
[data-dalayon-mobile-view="preview"] > [data-dalayon-preview-toolbar] > [data-dalayon-preview-history] { display: none; }
[data-dalayon-mobile-view="preview"] > [data-dalayon-preview-toolbar] > [data-dalayon-preview-link] {
  display: inline-flex;
  gap: 4px;
  padding-inline: 6px;
}

[data-dalayon-mobile-view] > [data-dalayon-mobile-views] {
  position: fixed;
  z-index: 9001;
  inset: auto 0 0;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  block-size: var(--dalayon-mobile-dock-height);
  padding: 1px 4px calc(2px + env(safe-area-inset-bottom, 0px));
  border-block-start: 1px solid #d8dce5;
  background: #fff;
}
[data-dalayon-mobile-views] button {
  min-block-size: 44px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: #545d71;
  font: 600 13px/1.35 system-ui, sans-serif;
}
[data-dalayon-mobile-views] button[aria-pressed="true"] { background: #e4effe; color: #244f8f; }
[data-dalayon-mobile-views] button:focus-visible { outline: 2px solid #244f8f; outline-offset: -2px; }

${edit}:not(:has([data-section-settings-header], .dalayon-page-settings)) [data-dalayon-mobile-edit-empty] {
  position: fixed;
  z-index: 9001;
  inset: 150px 16px auto;
  display: block;
  color: #545d71;
  font: 14px/1.5 system-ui, sans-serif;
}
`;
