import type { TinaCMS } from 'tinacms';
import { editorTemplateUrl } from './editor-pages';
import { createMobileEditorViews, getMobileEditorView, mobileEditorStyles } from './mobile-editor-views';
import { canReplayPreviewEdit, isPreviewSaving, replayPreviewEdit, watchPreviewHistory } from './preview-history';
import { installPreviewSaveFeedback, previewSaveStyles } from './preview-save';
import { attachPreviewInspector } from './preview-inspector';
import { labelRichTextFields } from './rich-copy';
import { labelNativeFields } from './native-field-labels';
import { outlineItemLabel } from './section-outline';
import { outlineStyles } from './section-outline-styles';
import { activeEditorTool } from '../src/lib/editor-pages';

const previewModes = [
  { value: 'desktop', label: 'Desktop', width: undefined },
  { value: 'laptop', label: 'Laptop', width: 1280 },
  { value: 'tablet', label: 'Tablet', width: 768 },
  { value: 'mobile', label: 'Mobile', width: 390 },
] as const;

type PreviewMode = typeof previewModes[number];

const historyActions = [
  { value: 'undo', label: 'Undo', shortcut: 'Z', icon: 'M8 5 4 9l4 4M4 9h10a4 4 0 0 1 0 8h-2' },
  { value: 'redo', label: 'Redo', shortcut: 'Y', icon: 'm16 5 4 4-4 4m4-4H10a4 4 0 0 0 0 8h2' },
] as const;

const textControls = [
  'input:not([type])', 'input:is([type="text"], [type="search"], [type="email"], [type="url"], [type="tel"], [type="password"], [type="number"])',
  'textarea', '[contenteditable]:not([contenteditable="false"])', '[role="textbox"]',
].join(', ');

const viewportStyles = `
/* The preview and Tina's fixed panel must reserve the same desktop width. */
body:has([data-dalayon-preview-viewport]) {
  --dalayon-sidebar-width: min(300px, calc(100vw - 8px));
  --dalayon-panel-duration: 260ms;
  --dalayon-panel-motion: var(--dalayon-panel-duration) cubic-bezier(.25, .1, .25, 1);
  padding-left: 0 !important;
  padding-right: 0;
  transition: padding-left var(--dalayon-panel-motion), padding-right var(--dalayon-panel-motion) !important;
}
@media (prefers-reduced-motion: reduce) {
  body:has([data-dalayon-preview-viewport]) { --dalayon-panel-duration: 0ms; }
}

/* Move the rail without transforming the ancestor of the fixed right panel and form actions. */
body:has([data-dalayon-preview-viewport]) :has(> [data-testid="resize-handle"]) {
  width: var(--dalayon-sidebar-width) !important;
  min-width: 0 !important;
  transform: none;
  translate: none;
  transition: none;

  & > div:has([aria-label="Hide editing panel"]) {
    left: 0;
    visibility: visible;
    transition: left var(--dalayon-panel-motion), visibility 0ms;
  }

  &:has(> [data-testid="resize-handle"].opacity-0) > div:has([aria-label="Hide editing panel"]) {
    left: calc(-1 * var(--dalayon-sidebar-width));
    visibility: hidden;
    pointer-events: none;
    transition-delay: 0ms, var(--dalayon-panel-duration);
  }

  & > button[aria-label="Show editing panel"] {
    inset: 5px auto auto 0;
    block-size: 32px;
    transform: none;
    translate: none;
    transition: opacity var(--dalayon-panel-motion), visibility 0ms;
  }

  &:has(> [data-testid="resize-handle"]:not(.opacity-0)) > button[aria-label="Show editing panel"] {
    visibility: hidden;
    transition-delay: 0ms, var(--dalayon-panel-duration);
  }
}
body:has([data-dalayon-preview-viewport]) [data-testid="resize-handle"] { display: none; }
@media (min-width: 740px) {
  body:has([data-dalayon-preview-viewport]):has([data-testid="resize-handle"]:not(.opacity-0)) {
    padding-left: var(--dalayon-sidebar-width) !important;
  }
}

body:has([data-dalayon-preview-viewport]) :is(.dalayon-editor-form:has([data-section-settings-header]), .dalayon-editor-form ~ .h-16) {
  transition: translate var(--dalayon-panel-motion), opacity var(--dalayon-panel-motion), visibility 0ms;
}
body:has([data-dalayon-preview-viewport]):has([data-testid="resize-handle"].opacity-0)
  :is(.dalayon-editor-form:has([data-section-settings-header]), .dalayon-editor-form ~ .h-16) {
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transition-delay: 0ms, 0ms, var(--dalayon-panel-duration);
}
body:has([data-dalayon-preview-viewport]):has([data-testid="resize-handle"].opacity-0)
  .dalayon-editor-form:has([data-section-settings-header]) {
  translate: calc(100% + 4px) 0;
}
body:has([data-dalayon-preview-viewport]) .dalayon-editor-form:has([data-dalayon-settings-panel="opening"], [data-dalayon-settings-panel="closing"]) {
  opacity: 0;
  pointer-events: none;
}
body:has([data-dalayon-preview-viewport]) .dalayon-editor-form:has([data-dalayon-settings-panel="closing"]) {
  translate: calc(100% + 4px) 0;
}
body:has([data-dalayon-preview-viewport]) .dalayon-editor-form:has([data-dalayon-settings-panel="opening"]) { transition: none; }

/* Position Tina's native form actions without moving them out of their form. */
body:has([data-dalayon-preview-viewport]) .dalayon-editor-form ~ .h-16 {
  position: fixed;
  z-index: 3;
  inset: 0 0 auto auto;
  inline-size: auto;
  block-size: 42px;
  padding-inline: 8px;
  border: 0;
  background: transparent;
}
.dalayon-editor-form ~ .h-16 > div { gap: 6px; }
.dalayon-editor-form ~ .h-16 > div > button {
  min-inline-size: 54px;
  block-size: 32px;
  padding: 4px 10px;
  border-radius: 7px;
  font-size: .8125rem;
}
@media (min-width: 960px) {
  body:has([data-dalayon-preview-viewport]):has([data-dalayon-settings-panel="open"], [data-dalayon-keep-settings-width]):not(:has([data-testid="resize-handle"].opacity-0)) {
    padding-right: 304px;
  }
  body:has([data-dalayon-preview-viewport]) .dalayon-editor-form:has([data-section-settings-header]) ~ .h-16 {
    min-inline-size: 304px;
    border-block-end: 1px solid #d8dce5;
    background: #f8f9fc;
  }
}

@media (min-width: 740px) and (max-width: 959px) {
  body:has([data-testid="resize-handle"]:not(.opacity-0)):has(.dalayon-editor-form ~ .h-16)
    [data-dalayon-preview-viewport] > [data-dalayon-preview-toolbar] { padding-inline-end: 156px; }
}

body:has([data-dalayon-preview-viewport]) :has(> button[aria-label="Open navigation menu"]) > svg {
  height: 26px;
  min-width: 26px;
  margin-inline-end: 4px;
}
body:has([data-dalayon-preview-viewport]) button:is([aria-label="Open navigation menu"], [aria-label="Hide editing panel"]) {
  padding: 5px;
}
body:has([data-dalayon-preview-viewport]) button[aria-label="Open navigation menu"] > svg { height: 22px; }
body:has([data-dalayon-preview-viewport]) :has(> a[href^="https://tina.io/docs/r/what-is-tinacloud/"]) {
  padding: 3px 6px;
  font-size: .75rem;
  white-space: nowrap;
}
body:has([data-dalayon-preview-viewport]) :has(> a[href^="https://tina.io/docs/r/what-is-tinacloud/"]) > svg { width: 14px; }

[data-dalayon-preview-viewport] {
  display: flex;
  flex-direction: column;
  background: #f8f9fc;
}

[data-dalayon-preview-viewport] > :is(#tina-iframe, [data-dalayon-link-preview]) {
  flex: 1 1 0;
  min-block-size: 0;
  block-size: auto;
  inline-size: 100%;
}

[data-dalayon-preview-viewport] > #tina-iframe[data-dalayon-preview-loading] {
  opacity: .25;
  pointer-events: none;
  transition: opacity 130ms ease-out;
}

@media (prefers-reduced-motion: reduce) {
  [data-dalayon-preview-viewport] > #tina-iframe[data-dalayon-preview-loading] {
    opacity: 1;
    transition: none;
  }
}

[data-dalayon-preview-viewport]:not([data-dalayon-preview-viewport="desktop"]) { background: #ebeff5; }
[data-dalayon-preview-viewport]:not([data-dalayon-preview-viewport="desktop"]) > :is(#tina-iframe, [data-dalayon-link-preview]) {
  align-self: center;
  inline-size: min(100%, var(--dalayon-preview-width));
  box-shadow: 0 0 0 1px #d8dce5;
}

@supports (zoom: 1) {
  [data-dalayon-preview-viewport]:is([data-dalayon-preview-viewport="laptop"], [data-dalayon-preview-viewport="tablet"]) > :is(#tina-iframe, [data-dalayon-link-preview]) {
    inline-size: var(--dalayon-preview-width);
    zoom: var(--dalayon-preview-scale, 1);
  }
}

[data-dalayon-preview-viewport][data-dalayon-link-open] > #tina-iframe { display: none; }

[data-dalayon-link-preview] {
  display: flex;
  flex-direction: column;
  background: #fff;
}

[data-dalayon-link-preview] > iframe {
  flex: 1 1 0;
  min-block-size: 0;
  width: 100%;
  border: 0;
}

[data-dalayon-link-address] {
  flex: 0 1 32rem;
  min-width: 0;
  padding: 4px 8px;
  border: 1px solid #d8dce5;
  border-radius: 4px;
  color: #30394d;
  font: 12px/1.5 system-ui, sans-serif;
}

[data-dalayon-link-preview] > p {
  margin: 0;
  padding: 5px 10px;
  color: #545d71;
  font: 12px/1.5 system-ui, sans-serif;
}

[data-dalayon-preview-toolbar] {
  flex: none;
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  border-bottom: 1px solid #d8dce5;
  background: #f8f9fc;
}

[data-dalayon-preview-modes],
[data-dalayon-preview-history] {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border: 1px solid #d8dce5;
  border-radius: 6px;
  background: #fff;
}

[data-dalayon-preview-viewport] > [data-dalayon-preview-toolbar] {
  flex-wrap: wrap;
  transition: padding-inline-start var(--dalayon-panel-motion), padding-inline-end var(--dalayon-panel-motion);
}
[data-dalayon-preview-modes] { flex-wrap: wrap; }
[data-dalayon-preview-modes] { min-inline-size: 0; justify-content: center; }

[data-dalayon-preview-toolbar] :is(button, [data-dalayon-preview-link]) {
  min-block-size: 27px;
  padding: 2px 10px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: #545d71;
  cursor: pointer;
  font: 600 12px/1.35 system-ui, sans-serif;
}

[data-dalayon-preview-history] button,
[data-dalayon-preview-toolbar] [data-dalayon-preview-inspector] {
  display: inline-grid;
  place-items: center;
  inline-size: 30px;
  padding-inline: 0;
}

[data-dalayon-preview-toolbar] [data-dalayon-preview-inspector] {
  inline-size: 33px;
  min-block-size: 33px;
  border: 1px solid #d8dce5;
  border-radius: 6px;
  background: #fff;
}

[data-dalayon-preview-toolbar] :is(button:enabled, [data-dalayon-preview-link]):hover { background: #eef3fa; }
[data-dalayon-preview-toolbar] button:disabled { opacity: 1; color: #43516a; background-color: #eef2f7; border-color: #77869d; cursor: not-allowed; }
[data-dalayon-preview-toolbar] button[aria-pressed="true"] { background: #e4effe; color: #244f8f; }
[data-dalayon-preview-toolbar] :is(button, [data-dalayon-preview-link]):focus-visible { outline: 2px solid #244f8f; outline-offset: 1px; }

[data-dalayon-preview-toolbar] [data-dalayon-preview-link] {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-block-size: 33px;
  border: 1px solid #d8dce5;
  border-radius: 6px;
  background: #fff;
  text-decoration: none;
  white-space: nowrap;
}

[data-dalayon-app-route] [data-dalayon-editor-collection][aria-current="page"] { background: #e4effe; color: #244f8f; }
:is([data-dalayon-global-tool-navigation], [data-dalayon-system-navigation], [data-dalayon-app-navigation]) { display: none; }
[data-dalayon-app-route] [data-dalayon-app-empty] { display: block; padding: 16px; text-align: start; }
[data-dalayon-app-route] [data-dalayon-app-empty] > p { display: none; }
[data-dalayon-app-route] :is([data-dalayon-system-navigation], [data-dalayon-app-navigation]) { display: grid; gap: 8px; }
[data-dalayon-policies-route] [data-dalayon-global-tool-navigation] { display: grid; gap: 8px; margin-block-end: 16px; }
[data-dalayon-app-route] [data-dalayon-system-navigation] { margin-block-end: 16px; }
[data-dalayon-app-route] [data-dalayon-preview-toolbar] { display: none; }
@media (max-width: 739px) {
  [data-dalayon-app-route] [data-dalayon-mobile-view] { padding-block: 0; }
  [data-dalayon-app-route] [data-dalayon-mobile-view] > [data-dalayon-mobile-views] { display: none; }
}
`;

let initialized = false;

export function installPreviewToolbar(cms: TinaCMS) {
  if (typeof document === 'undefined' || initialized) return;
  const root = document.getElementById('root');
  if (!root) return;
  initialized = true;

  const styles = document.createElement('style');
  styles.textContent = viewportStyles + previewSaveStyles + outlineStyles + mobileEditorStyles;
  document.head.append(styles);
  labelRichTextFields(root);
  labelNativeFields(root);

  const toolbar = document.createElement('div');
  toolbar.dataset.dalayonPreviewToolbar = '';
  const inspectorButton = iconButton('Preview inspector', 'M7 3H6a3 3 0 0 0-3 3v1m14-4h1a3 3 0 0 1 3 3v1M3 16v2a3 3 0 0 0 3 3h2m13-4v1a3 3 0 0 1-3 3h-1M8 8l3 10 2-4 4-2-9-4Z');
  inspectorButton.dataset.dalayonPreviewInspector = '';
  inspectorButton.setAttribute('aria-controls', 'tina-iframe');
  inspectorButton.setAttribute('aria-keyshortcuts', 'Control+Shift+I Meta+Shift+I');
  inspectorButton.addEventListener('click', toggleInspector);
  toolbar.append(inspectorButton);

  const group = document.createElement('div');
  group.dataset.dalayonPreviewModes = '';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Preview size');
  toolbar.append(group);

  let mode: PreviewMode = previewModes[0];
  let inspecting = true;
  let frame: HTMLIFrameElement | null = null;
  let host: HTMLElement | null = null;
  let inspector: ReturnType<typeof attachPreviewInspector>;
  let detachPreview: (() => void) | undefined;
  let stopPageTransition: (() => void) | undefined;
  let closeLinkPreview: (() => void) | undefined;
  const mobileViews = createMobileEditorViews(updateInspector);
  const buttons = previewModes.map((preset) => {
    const { value, label, width } = preset;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.title = width ? `Preview at ${width} px wide${value === 'mobile' ? ' or the available width' : ''}` : 'Fill the available preview width';
    button.setAttribute('aria-controls', 'tina-iframe');
    button.addEventListener('click', () => {
      mode = preset;
      updateMode();
    });
    group.append(button);
    return { value, button };
  });

  const history = document.createElement('div');
  history.dataset.dalayonPreviewHistory = '';
  history.setAttribute('role', 'group');
  history.setAttribute('aria-label', 'Edit history');
  toolbar.append(history);
  const historyButtons = historyActions.map(({ value, label, shortcut, icon }) => {
    const button = iconButton(label, icon);
    button.title = label + ' (Ctrl+' + shortcut + ')';
    button.setAttribute('aria-keyshortcuts', 'Control+' + shortcut + ' Meta+' + shortcut);
    button.addEventListener('click', () => replayEdit(value));
    history.append(button);
    return { value, button };
  });

  const previewLink = document.createElement('a');
  previewLink.dataset.dalayonPreviewLink = '';
  previewLink.target = '_blank';
  previewLink.rel = 'noopener';
  previewLink.setAttribute('aria-label', 'Open saved preview in a new tab');
  previewLink.innerHTML = iconSvg('M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Zm13 0a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z');
  previewLink.append('Open saved preview');
  toolbar.append(previewLink);

  const isAppPage = () => Boolean(activeEditorTool(window.location.hash));

  function updatePreviewLink() {
    previewLink.href = editorTemplateUrl(window.location.hash) + '?standalone';
    mobileViews.syncPage(isAppPage() ? 'preview' : 'outline');
    root?.toggleAttribute('data-dalayon-app-route', isAppPage());
    updateMode();
  }

  const saveFeedback = installPreviewSaveFeedback(cms, toolbar);
  watchPreviewHistory(() => {
    for (const { value, button } of historyButtons) button.disabled = !canReplayPreviewEdit(value);
    saveFeedback.update(isPreviewSaving());
  });

  function replayEdit(direction: typeof historyActions[number]['value']) {
    const form = replayPreviewEdit(direction);
    if (!form) return false;

    const { activeFormId, forms } = cms.state;
    const activeField = forms.find(({ tinaForm }) => tinaForm.id === activeFormId)?.activeFieldName;
    const itemPath = activeField?.match(/^sections\.\d+(?:\.[^.]+\.\d+)*/)?.[0];
    if (activeFormId !== form.id || (itemPath && !outlineItemLabel(form, itemPath))) {
      cms.dispatch({ type: 'forms:set-active-field-name', value: { formId: form.id, fieldName: '' } });
    }
    return true;
  }

  function updateInspector() {
    inspectorButton.setAttribute('aria-pressed', String(inspecting));
    inspectorButton.title = (inspecting ? 'Turn inspector off' : 'Turn inspector on') + ' (Ctrl+Shift+I)';
    frame?.contentDocument?.documentElement.toggleAttribute('data-dalayon-mobile-preview', getMobileEditorView() === 'preview');
    inspector?.update();
  }

  function toggleInspector() {
    inspecting = !inspecting;
    if (inspecting && cms.state.sidebarDisplayState === 'closed') {
      cms.dispatch({ type: 'sidebar:set-display-state', value: 'openOrFull' });
    }
    updateInspector();
  }

  function handleShortcut(event: KeyboardEvent) {
    if (!toolbar.isConnected || isAppPage() || !window.location.hash.startsWith('#/~/') ||
      !(event.ctrlKey || event.metaKey) || event.altKey || event.defaultPrevented || event.isComposing) return;

    const target = event.target as Element | null;
    if (target?.closest?.('[role="dialog"], #modal-root')) return;
    const key = event.key.toLowerCase();
    if (key === 'i' && event.shiftKey) {
      event.preventDefault();
      if (!event.repeat) toggleInspector();
      return;
    }

    if (target?.closest?.(textControls)) return;
    const direction = key === 'z' ? (event.shiftKey ? 'redo' : 'undo') : key === 'y' && !event.shiftKey ? 'redo' : undefined;
    if (direction && replayEdit(direction)) event.preventDefault();
  }

  function openLinkPreview(link: HTMLAnchorElement) {
    const viewport = host;
    if (!viewport) return;
    closeLinkPreview?.();

    const panel = document.createElement('section');
    panel.dataset.dalayonLinkPreview = '';
    panel.setAttribute('aria-label', 'Link preview');
    const bar = document.createElement('div');
    bar.dataset.dalayonPreviewToolbar = '';
    const back = document.createElement('button');
    back.type = 'button';
    back.textContent = getMobileEditorView() === 'preview' ? 'Back to preview' : 'Back to editing';
    const address = document.createElement('input');
    address.dataset.dalayonLinkAddress = '';
    address.readOnly = true;
    address.value = link.href;
    address.setAttribute('aria-label', 'Destination address');
    bar.append(back, address);
    panel.append(bar);

    const destination = document.createElement('iframe');
    destination.title = 'Link destination';
    if (link.origin !== window.location.origin) {
      destination.setAttribute('sandbox', 'allow-scripts allow-forms');
      destination.referrerPolicy = 'no-referrer';
      const message = document.createElement('p');
      message.textContent = 'If this site blocks embedded previews, copy its address above.';
      panel.append(message);
    }
    destination.src = link.href;
    panel.append(destination);

    closeLinkPreview = () => {
      panel.remove();
      viewport.removeAttribute('data-dalayon-link-open');
      closeLinkPreview = undefined;
    };
    back.addEventListener('click', () => {
      closeLinkPreview?.();
      if (link.isConnected) link.focus({ preventScroll: true });
      else (getMobileEditorView() === 'preview' ? previewLink : inspectorButton).focus();
    });

    // Keep the live Tina iframe mounted so the sidebar retains its forms and unsaved edits.
    viewport.append(panel);
    viewport.setAttribute('data-dalayon-link-open', '');
    back.focus();
  }

  function attachFrame() {
    updatePreviewLink();
    detachPreview?.();
    inspector = undefined;
    const doc = frame?.contentDocument;
    if (doc?.readyState === 'complete' && !cms.api.tina?.isLocalMode && previewPageUrl(doc.URL) &&
      doc.documentElement.hasAttribute('data-editor-preview') && !doc.querySelector('[data-dalayon-preview-complete]')) {
      const retry = new URL(doc.URL);
      if (!retry.searchParams.has('preview-retry')) {
        // Recover once if the host sends only part of the preview document.
        retry.searchParams.set('preview-retry', '1');
        retry.searchParams.set('tina-edit', '1');
        frame?.contentWindow?.location.replace(retry.href);
        return;
      }
    }
    if (doc && !isAppPage()) {
      const currentInspector = attachPreviewInspector(
        doc,
        () => inspecting && getMobileEditorView() !== 'preview',
        () => cms.state.sidebarDisplayState === 'open',
        openLinkPreview,
      );
      inspector = currentInspector;
      doc.addEventListener('keydown', handleShortcut);
      detachPreview = () => {
        doc.removeEventListener('keydown', handleShortcut);
        currentInspector?.dispose();
      };
    } else {
      detachPreview = undefined;
    }
    updateInspector();
  }

  function fitPreview() {
    if (!host || isAppPage() || (mode.value !== 'laptop' && mode.value !== 'tablet')) return;
    // Scale the frame's display while preserving the viewport used by its media queries.
    const scale = Math.min(1, host.clientWidth / mode.width);
    if (scale > 0) host.style.setProperty('--dalayon-preview-scale', String(scale));
  }

  const previewResize = new ResizeObserver(fitPreview);

  function updateMode() {
    if (host) {
      host.dataset.dalayonPreviewViewport = isAppPage() ? 'desktop' : mode.value;
      if (mode.width && !isAppPage()) host.style.setProperty('--dalayon-preview-width', `${mode.width}px`);
      else host.style.removeProperty('--dalayon-preview-width');
      fitPreview();
    }
    for (const { value, button } of buttons) button.setAttribute('aria-pressed', String(value === mode.value));
  }

  function mountToolbar() {
    const nextFrame = root?.querySelector<HTMLIFrameElement>('iframe#tina-iframe') ?? null;
    const nextHost = nextFrame?.parentElement ?? null;
    if (host && host !== nextHost) {
      closeLinkPreview?.();
      previewResize.unobserve(host);
      delete host.dataset.dalayonPreviewViewport;
      host.style.removeProperty('--dalayon-preview-width');
      host.style.removeProperty('--dalayon-preview-scale');
    }
    if (frame !== nextFrame) {
      closeLinkPreview?.();
      stopPageTransition?.();
      frame?.removeEventListener('load', attachFrame);
      frame = nextFrame;
      frame?.addEventListener('load', attachFrame);
      stopPageTransition = frame ? watchPageTransition(frame, updatePreviewLink) : undefined;
      attachFrame();
    }
    if (host !== nextHost) {
      host = nextHost;
      if (host) previewResize.observe(host);
    }

    // Leave Tina's iframe in place so changing its size preserves the live editing connection.
    if (!host) toolbar.remove();
    else if (toolbar.parentElement !== host) host.prepend(toolbar);
    mobileViews.mount(host);
    updateMode();
  }

  const observer = new MutationObserver(() => {
    if (frame?.isConnected && frame.parentElement === host && toolbar.parentElement === host) return;
    mountToolbar();
  });
  document.addEventListener('keydown', handleShortcut);
  window.addEventListener('hashchange', () => {
    closeLinkPreview?.();
    saveFeedback.reset();
    updatePreviewLink();
  });
  updatePreviewLink();
  updateInspector();
  observer.observe(root, { childList: true, subtree: true });
  mountToolbar();
}

function watchPageTransition(frame: HTMLIFrameElement, onSourceChange: () => void) {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let displayedPage = previewPageUrl(frame.contentDocument?.URL);
  let reveal: Animation | undefined;

  function setLoading(loading: boolean) {
    frame.toggleAttribute('data-dalayon-preview-loading', loading);
    if (loading) frame.setAttribute('aria-busy', 'true');
    else frame.removeAttribute('aria-busy');
  }

  const changes = new MutationObserver(() => {
    // Tina can change the editor URL through browser history without a hashchange event.
    onSourceChange();
    const nextPage = previewPageUrl(frame.src);
    const currentPage = previewPageUrl(frame.contentDocument?.URL) ?? displayedPage;
    // Start only for a page change. Saves and refreshes can load the same URL again.
    const switching = Boolean(currentPage && nextPage && currentPage !== nextPage);
    if (switching) reveal?.cancel();
    setLoading(switching);
  });

  function onLoad() {
    const nextPage = previewPageUrl(frame.contentDocument?.URL);
    const switched = displayedPage && nextPage && displayedPage !== nextPage;
    displayedPage = nextPage;
    if (!switched && !frame.hasAttribute('data-dalayon-preview-loading')) return;

    const opacity = motion.matches ? 1 : Math.min(.65, Number(getComputedStyle(frame).opacity));
    setLoading(false);
    if (motion.matches) return;
    reveal?.cancel();
    reveal = frame.animate([{ opacity }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
  }

  const onMotionChange = () => { if (motion.matches) reveal?.cancel(); };
  frame.addEventListener('load', onLoad);
  motion.addEventListener('change', onMotionChange);
  changes.observe(frame, { attributes: true, attributeFilter: ['src'] });

  return () => {
    changes.disconnect();
    frame.removeEventListener('load', onLoad);
    motion.removeEventListener('change', onMotionChange);
    reveal?.cancel();
    setLoading(false);
  };
}

function previewPageUrl(source: string | undefined) {
  if (!source) return;
  const url = new URL(source);
  if (url.origin === window.location.origin && url.pathname.startsWith('/_cms/')) {
    return url.pathname.replace(/\/$/, '') + url.search;
  }
}

function iconButton(label: string, icon: string) {
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.innerHTML = iconSvg(icon);
  return button;
}

function iconSvg(path: string) {
  return `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}" /></svg>`;
}
