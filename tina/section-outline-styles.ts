// The visual editor is bundled separately from Astro's site styles.
export const outlineStyles = `
.py-5.px-4:has(.dalayon-page-controls) { padding: 0; background: #fff; }

:is(.dalayon-outline-slot, .dalayon-outline-handoff-content) { flex: 1; min-block-size: 0; overflow-y: auto; container-type: inline-size; background: #fff; }
/* The custom outline owns its transition when Tina replaces the active form. */
div:has(> .dalayon-outline-slot) { opacity: 1 !important; transition: none !important; }
.dalayon-outline-handoff {
  position: absolute;
  z-index: 1;
  inset: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #fff;
  pointer-events: none;
}
:has(> .dalayon-outline-handoff) > :has(> p > a[href$="/visual-editing-setup"]) { visibility: hidden; }

.dalayon-breadcrumb-slot { flex: 1; min-inline-size: 0; }
.dalayon-breadcrumb-slot:has(> nav) + nav[data-slot="breadcrumb"] { display: none; }
.dalayon-breadcrumbs { color: #222638; font: 500 .8125rem/1.4 system-ui, sans-serif; }
.dalayon-breadcrumbs ol {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 3px 7px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.dalayon-breadcrumbs li { display: flex; align-items: baseline; gap: 7px; min-inline-size: 0; max-inline-size: 100%; }
.dalayon-breadcrumbs button, .dalayon-breadcrumb-current span { min-inline-size: 0; overflow-wrap: anywhere; white-space: normal; }
.dalayon-breadcrumbs button { color: #244f8f; text-align: start; }
.dalayon-breadcrumbs button:hover { text-decoration: underline; }
.dalayon-breadcrumbs :is(button, [aria-current]):focus-visible { outline: 2px solid #244f8f; outline-offset: 2px; border-radius: 2px; }
.dalayon-breadcrumb-separator { color: #545d71; }
.dalayon-breadcrumbs .dalayon-breadcrumb-current { flex-basis: 100%; font-size: .875rem; font-weight: 650; }

.dalayon-editor-form:not(:has([data-section-settings-header])) { flex: none; overflow: visible; }
.dalayon-editor-form:not(:has([data-section-settings-header])) > [data-test^="form:"] { height: auto; }
.dalayon-editor-form:not(:has([data-section-settings-header])) .py-5.px-4 { padding: 0; }

.dalayon-editor-form:has([data-section-settings-header]) {
  position: fixed;
  z-index: 2;
  inset: 46px 4px 4px auto;
  inline-size: min(296px, calc(100vw - 8px));
  border: 1px solid #d8dce5;
  border-radius: 8px;
  background: #fff;
  box-shadow: 0 1px 3px #18223114;
  --settings-gutter: 12px;
  --settings-line: #e4e8ee;
  --settings-text: #222638;
  --settings-muted: #555e70;
  --settings-header-height: 37px;
}
.dalayon-editor-form:has([data-section-settings-header]) > [data-test^="form:"] {
  background: #fff;
  scroll-padding-block-start: calc(var(--settings-header-height) + 8px);
}
.dalayon-editor-form:has([data-section-settings-header]) .py-5.px-4 { padding: 0 var(--settings-gutter) 12px; }

/* FieldsBuilder emits one group directly after the status while it initializes. */
.dalayon-settings-loading + div { display: none !important; }
.dalayon-settings-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-block: 8px;
  color: var(--settings-muted, #555e70);
  font: 500 .75rem/1.4 system-ui, sans-serif;
}
.dalayon-settings-loading::before {
  content: "";
  flex: none;
  inline-size: 12px;
  block-size: 12px;
  border: 2px solid #dce8ff;
  border-inline-start-color: #244f8f;
  border-radius: 50%;
  animation: dalayon-settings-spin 700ms linear infinite;
}
@keyframes dalayon-settings-spin { to { transform: rotate(1turn); } }
@media (prefers-reduced-motion: reduce) {
  .dalayon-settings-loading::before { animation: none; }
}

.dalayon-editor-form :is(.py-5.px-4, .dalayon-settings-panel, .dalayon-panel-group-fields) > div {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  height: auto;
}
.dalayon-editor-form .dalayon-panel-group-fields > div { gap: 11px; }
.dalayon-editor-form :is(.py-5.px-4, .dalayon-settings-panel, .dalayon-panel-group-fields) > div > .relative.w-full.px-2 {
  min-inline-size: 0;
  margin: 0;
  padding-inline: 0;
}
.dalayon-editor-form :is(.py-5.px-4, .dalayon-settings-panel) > div > .relative.w-full.px-2 { padding-block: 12px; }

.dalayon-settings-accordion.dalayon-settings-accordion--panel {
  margin: 0;
  border: 0;
  border-block-end: 1px solid var(--settings-line);
  border-radius: 0;
}
.dalayon-settings-accordion--panel > .dalayon-settings-accordion-toggle {
  gap: 8px;
  padding-inline: 0;
  color: var(--settings-text);
  font-size: 13px;
  line-height: 20px;
  white-space: normal;
}
.dalayon-settings-accordion--panel > .dalayon-settings-accordion-toggle > strong { font-weight: 500; }
.dalayon-settings-accordion--panel > .dalayon-settings-accordion-toggle > .dalayon-outline-chevron { order: 1; margin-inline-start: auto; }
.dalayon-settings-accordion--panel .dalayon-panel-group-fields {
  padding: 3px 0 12px;
  border-block-start: 0;
}

.dalayon-editor-form :is(.dalayon-setting-help, label[for] > span) {
  margin: 0;
  color: var(--settings-muted, #555e70);
  font-size: 11px;
  font-style: normal;
  font-weight: 400;
  line-height: 16px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.dalayon-editor-form .dalayon-setting-row--stacked p { font-size: 11px; line-height: 16px; }
.dalayon-editor-form .dalayon-panel-group-fields > .dalayon-setting-help { margin-block-end: 9px; }
.dalayon-editor-form :is(.py-5.px-4, .dalayon-settings-panel, .dalayon-panel-group-fields) > div > div > label[for] {
  margin-block-end: 5px;
}
.dalayon-editor-form :is(.py-5.px-4, .dalayon-settings-panel, .dalayon-panel-group-fields) > div > div > label[for],
.dalayon-editor-form :is(.dalayon-setting-label, .dalayon-setting-row label[for]) {
  color: var(--settings-text);
  font-size: 12px;
  font-weight: 400;
  line-height: 18px;
}
.dalayon-editor-form :is(.py-5.px-4, .dalayon-settings-panel, .dalayon-panel-group-fields) > div > div > input:is([type="text"], [type="number"], [type="url"], [type="email"]),
.dalayon-editor-form :is(.py-5.px-4, .dalayon-settings-panel, .dalayon-panel-group-fields) > div > div > div > select,
.dalayon-editor-form .dalayon-margin-value > input,
.dalayon-editor-form .dalayon-setting-row--stacked :is(select, input[type="text"]) {
  min-block-size: 32px;
  border-radius: 7px;
  font-size: 12px;
}
.dalayon-editor-form .dalayon-setting-row--stacked { padding-inline: 0; white-space: normal; }
.dalayon-editor-form .dalayon-setting-row--stacked:last-child { margin-block-end: 0; }
.dalayon-editor-form .slate-editor { font-size: 13px; }
.dalayon-editor-form [data-dalayon-rich-text] { min-block-size: 0; padding-block-end: 4px; }
.dalayon-editor-form [data-dalayon-rich-text] [data-slate-editor="true"] {
  min-block-size: 40px;
  block-size: auto;
  padding-block: 4px;
}
.dalayon-editor-form div:has(> input[type="file"]) > button.w-full > div.text-center {
  padding: 14px 8px;
  border: 1px dashed #aeb8c6;
  border-radius: 8px;
  background: #f8fafc;
  color: var(--settings-muted);
  font-size: 11px;
}

.dalayon-settings-header {
  position: sticky;
  /* Tina's fields, including the rich-text toolbar, start at z-index 1000. */
  z-index: 1100;
  inset-block-start: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  inline-size: calc(100% + 2 * var(--settings-gutter, 10px));
  min-block-size: var(--settings-header-height, 37px);
  margin-inline: calc(-1 * var(--settings-gutter, 10px));
  padding: 4px var(--settings-gutter, 10px);
  border-block-end: 1px solid #d8dce5;
  background: #fff;
  color: #222638;
  font-size: 15px;
  line-height: 22px;
}
.dalayon-settings-header h2 { flex: 1; min-inline-size: 0; overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
.dalayon-settings-header button { display: grid; place-items: center; flex: none; width: 28px; height: 28px; border-radius: 5px; }
.dalayon-settings-header button:hover { background: #eef3fa; }
.dalayon-settings-header button:focus-visible { outline: 2px solid #244f8f; outline-offset: -2px; }

#root [data-dalayon-global-settings-breadcrumbs] {
  color: var(--dalayon-admin-text);
  font-family: inherit;
  font-size: var(--dalayon-admin-text-size);
  line-height: var(--dalayon-admin-line-height);
}
#root [data-dalayon-global-settings-breadcrumbs] .dalayon-breadcrumb-current { font-size: inherit; }
#root .dalayon-editor-form:has([data-dalayon-global-settings-header]) {
  --settings-text: var(--dalayon-admin-text);
  --settings-muted: var(--dalayon-admin-muted);
  --settings-header-height: 40px;
}
#root .dalayon-editor-form [data-dalayon-global-settings-header] {
  color: var(--dalayon-admin-text);
  font-size: var(--dalayon-admin-text-size);
  line-height: var(--dalayon-admin-line-height);
}
#root .dalayon-editor-form [data-dalayon-global-settings-header] h2 { font-weight: 650; }
#root .dalayon-editor-form:has([data-dalayon-global-settings-header]) :is(.dalayon-setting-label, label[for], .dalayon-settings-accordion--panel > .dalayon-settings-accordion-toggle) {
  color: var(--dalayon-admin-text);
  font-size: var(--dalayon-admin-text-size);
  font-weight: 500;
  line-height: var(--dalayon-admin-line-height);
}
#root .dalayon-editor-form:has([data-dalayon-global-settings-header]) :is(input[type="text"], input[type="number"], input[type="url"], input[type="email"], select, textarea) {
  font-size: var(--dalayon-admin-text-size);
  line-height: var(--dalayon-admin-line-height);
}
#root .dalayon-editor-form:has([data-dalayon-global-settings-header]) :is(.dalayon-setting-help, label[for] > span, .dalayon-setting-row--stacked p) {
  color: var(--dalayon-admin-muted);
  font-size: 12px;
  line-height: 17px;
}

.dalayon-outline-page {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  color: var(--outline-text);
  font-size: .8125rem;
  font-weight: 600;
}

.dalayon-outline-page > select { min-block-size: 32px; padding: 4px 8px; }

.dalayon-page-controls, .dalayon-settings-accordion, .dalayon-outline-section-menu {
  --outline-line: #d8dce5;
  --outline-text: #222638;
  --outline-muted: #545d71;
  --outline-accent: #244f8f;
  --outline-hover: #eef3fa;
  --outline-ease: 180ms ease;
  color: var(--outline-text);
  font-size: .875rem;
}

.dalayon-outline { display: grid; font-size: .8125rem; }

.dalayon-outline-search { padding: 7px 10px; }
.dalayon-outline-search input {
  inline-size: 100%;
  min-block-size: 36px;
  padding: 6px 8px;
  border: 1px solid #d8dce5;
  border-radius: 4px;
  color: inherit;
  background: #fff;
}
.dalayon-outline-search input:focus-visible { outline: 2px solid #244f8f; outline-offset: 1px; }
.dalayon-outline-search-group { padding: 6px 10px; border-block-start: 1px solid #e4e8ee; }
.dalayon-outline-search-group h3 { margin-block-end: 3px; font-size: .75rem; font-weight: 600; }
.dalayon-outline-search-group ul { padding: 0; margin: 0; list-style: none; }
.dalayon-outline-search-group button {
  display: flex;
  align-items: center;
  gap: 8px;
  inline-size: 100%;
  min-block-size: 44px;
  padding: 4px 6px;
  border-radius: 4px;
  text-align: start;
  overflow-wrap: anywhere;
}
.dalayon-outline-search-group button:hover { background: #f5f7fb; }
.dalayon-outline-search-group svg { flex: none; }
.dalayon-outline-search-group small { display: block; }
.dalayon-outline-search-results:not(:empty) + .dalayon-outline-no-matches { display: none; }

.dalayon-page-settings, .dalayon-outline-group {
  min-inline-size: 0;
  border-block-start: 1px solid var(--outline-line);
  background-color: #fff;
}
.dalayon-settings-accordion {
  min-inline-size: 0;
  border: 1px solid var(--outline-line);
  border-radius: 6px;
  background-color: #fff;
}
.dalayon-settings-accordion { inline-size: 100%; margin-block-end: 8px; }

.dalayon-settings-accordion-toggle { inline-size: 100%; min-block-size: 36px; padding-inline: 10px; }
.dalayon-settings-accordion-fields { padding: 8px 10px 12px; border-block-start: 1px solid var(--outline-line); }
.dalayon-settings-accordion-fields > p { margin-block: 0 8px; white-space: normal; color: var(--outline-muted); }

.dalayon-padding-field {
  width: 100%;
  margin-block-end: 16px;
  padding-inline: 8px;
}

.dalayon-padding-range {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 3.7rem;
  align-items: center;
  gap: 8px;
  color: var(--outline-muted);
}
.dalayon-padding-range input[type="range"] { width: 100%; accent-color: var(--outline-accent, #244f8f); }
.dalayon-padding-value { position: relative; }
.dalayon-padding-value input { height: 32px; padding-inline: 7px 20px; font-size: 12px; }
.dalayon-padding-value input::-webkit-inner-spin-button { appearance: none; }
.dalayon-padding-value > span { position: absolute; inset-inline-end: 7px; inset-block-start: 50%; translate: 0 -50%; }
:is(.dalayon-padding-value, .dalayon-margin-value) > span { font-size: .6875rem; pointer-events: none; }
.dalayon-editor-form .dalayon-padding-field { margin: 0; padding-inline: 0; }

.dalayon-margin-value {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 6px;
  color: var(--settings-muted, #555e70);
}

.dalayon-setting-row { display: grid; gap: 5px; }
.dalayon-setting-row--stacked { grid-template-columns: minmax(0, 1fr); }
.dalayon-setting-label { color: var(--settings-text, #222638); font-size: .75rem; font-weight: 550; white-space: normal; }
.dalayon-setting-segments {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  min-block-size: 32px;
  padding: 2px;
  border-radius: 7px;
  background: #edf0f5;
}
.dalayon-setting-segments label { position: relative; display: grid; min-inline-size: 0; cursor: pointer; }
.dalayon-setting-segments input { position: absolute; opacity: 0; inset: 0; inline-size: 100%; cursor: pointer; }
.dalayon-setting-segments label > span {
  display: grid;
  place-items: center;
  padding: 3px;
  border: 1px solid transparent;
  border-radius: 5px;
  font-size: .71875rem;
  line-height: 1.2;
  text-align: center;
  white-space: normal;
  overflow-wrap: anywhere;
}
.dalayon-setting-segments input:checked + span { border-color: #cbd5e1; background: #fff; color: #244f8f; }
.dalayon-setting-segments input:focus-visible + span { outline: 2px solid #244f8f; outline-offset: -2px; }

:where(div:has(> [data-section-settings-header]), .dalayon-section-settings-fields) {
  container: dalayon-section-settings / inline-size;
  --dalayon-setting-columns: minmax(0, 2fr) minmax(0, 3fr);
  --dalayon-setting-column-gap: 8px;
}

@container dalayon-section-settings (min-width: 15rem) {
  /* Tina's compact fields place their widget immediately after the label. */
  :where(div:has(> [data-section-settings-header]), .dalayon-section-settings-fields > div) > div:not(:has(> label > span)):has(
    > label[for] + input:is([type="text"], [type="number"], [type="url"], [type="email"]),
    > label[for] + .dalayon-margin-value,
    > label[for] + div > select,
    > label[for] + div > div > [role="switch"],
    > label[for] + div > button > .swatch-inner
  ), .dalayon-setting-row:not(.dalayon-setting-row--stacked) {
    display: grid;
    grid-template-columns: var(--dalayon-setting-columns);
    align-items: center;
    gap: 5px var(--dalayon-setting-column-gap);

    & > :first-child {
      grid-column: 1;
      margin-block: 0;
      white-space: normal;
      overflow-wrap: anywhere;
    }

    & > :not(:first-child) { grid-column: 2; min-inline-size: 0; }
    & > .dalayon-setting-help, & > span:not(:first-child) { grid-column: 1 / -1; }
    & > div:has(> div > [role="switch"]) { justify-self: end; }
  }
}

.dalayon-outline button, .dalayon-outline-section-menu button, .dalayon-page-settings-toggle, .dalayon-settings-accordion-toggle {
  border-radius: 5px;
  transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}

.dalayon-outline button:focus-visible, .dalayon-outline-section-menu button:focus-visible,
.dalayon-page-settings-toggle:focus-visible, .dalayon-settings-accordion-toggle:focus-visible {
  outline: 2px solid var(--outline-accent);
  outline-offset: -2px;
}

.dalayon-outline button:disabled, .dalayon-outline-row-menu button:disabled, .dalayon-outline-section-menu button:disabled { opacity: 1; color: #43516a; background-color: #eef2f7; border-color: #77869d; cursor: not-allowed; }

.dalayon-outline-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 5px 12px 0;
}
.dalayon-outline-heading h3 { font: inherit; font-weight: 600; }

.dalayon-outline-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  min-inline-size: 0;
  min-block-size: 30px;
  padding: 2px 5px;
  text-align: start;
}

.dalayon-page-settings-heading { display: flex; align-items: center; gap: 6px; padding-inline-end: 8px; }
.dalayon-page-settings-toggle { flex: 1; min-block-size: 34px; padding-inline: 10px 4px; }
.dalayon-page-settings-info {
  display: grid;
  place-items: center;
  flex: none;
  inline-size: 28px;
  block-size: 28px;
  border: 1px solid var(--outline-line);
  border-radius: 50%;
  color: var(--outline-accent);
  font-size: 0.8rem;
  font-weight: 700;
}
.dalayon-page-settings-info:hover, .dalayon-page-settings-info[aria-expanded="true"] { background: var(--outline-hover); }
.dalayon-page-settings-info:focus-visible { outline: 2px solid var(--outline-accent); outline-offset: 2px; }
.dalayon-page-settings-help { margin: 0; padding: 4px 12px 12px; color: var(--outline-muted); white-space: normal; }
.dalayon-outline small { color: var(--outline-muted); font-size: .75rem; }
.dalayon-outline-chevron { flex: none; transition: transform var(--outline-ease); }
[aria-expanded="true"] > .dalayon-outline-chevron { transform: rotate(90deg); }

.dalayon-outline-select {
  flex: none;
  min-block-size: 26px;
  padding: 4px 7px;
  color: var(--outline-accent);
  font-size: .75rem;
}

.dalayon-outline-select[aria-current="true"] {
  background-color: #e6eefb;
  font-weight: 600;
}

.dalayon-outline-disclosure {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows var(--outline-ease), opacity 140ms ease;
}

.dalayon-outline-disclosure[data-open="true"] { grid-template-rows: 1fr; opacity: 1; }
.dalayon-outline-disclosure > div { min-block-size: 0; overflow: hidden; }
.dalayon-outline-body {
  padding: 1px 10px 8px;
}
.dalayon-settings-description { padding-block: 10px 6px; }
.dalayon-outline-empty { margin: 0 0 5px 6px; color: var(--outline-muted); font-size: .75rem; }
.dalayon-outline-list { display: grid; gap: 1px; margin: 0; padding: 0; list-style: none; }
.dalayon-outline-item { min-inline-size: 0; }

.dalayon-outline-row {
  display: flex;
  align-items: center;
  gap: 2px;
  min-inline-size: 0;
  padding-inline: 2px;
  border: 1px solid transparent;
  border-radius: 5px;
  transition: background-color 140ms ease, border-color 140ms ease;
}

.dalayon-outline-row:hover { background-color: #f5f7fb; }
.dalayon-outline-row[data-hidden="true"] { background-color: #f1f3f6; }
.dalayon-outline-row[data-hidden="true"] .dalayon-outline-edit { color: var(--outline-muted); }

.dalayon-outline-row[data-selected="true"] {
  background-color: #e4effe;
  box-shadow: inset 2px 0 var(--outline-accent);
}

.dalayon-outline-row[data-drop-target="true"] {
  border-color: var(--outline-accent);
  background-color: var(--outline-hover);
}

.dalayon-outline-expander {
  display: grid;
  place-items: center;
  flex: none;
  inline-size: 24px;
  block-size: 28px;
  color: var(--outline-muted);
}
.dalayon-outline-grip {
  order: 1;
  flex: none;
  inline-size: 13px;
  color: var(--outline-muted);
  text-align: center;
  cursor: grab;
  user-select: none;
}
.dalayon-outline-edit {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 5px;
  min-inline-size: 0;
  min-block-size: 28px;
  padding: 2px 1px;
  text-align: start;
  line-height: 1.25;
}
.dalayon-outline-edit > :is(span, small) { min-inline-size: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dalayon-outline-icon { display: block; flex: none; }
.dalayon-outline-body > .dalayon-outline-list > li > .dalayon-outline-row .dalayon-outline-edit > span { font-weight: 600; }
.dalayon-outline-subtitle { flex: 1 1 0; }
.dalayon-outline-subtitle::before { content: ''; display: inline-block; inline-size: 6px; margin-inline-end: 5px; vertical-align: middle; border-block-start: 1px solid currentColor; }
.dalayon-outline small.dalayon-outline-warning { color: #8a4a0f; }
.dalayon-outline-actions { flex: none; inline-size: 27px; block-size: 27px; color: var(--outline-muted); }
.dalayon-outline-visibility { display: grid; place-items: center; }

@media (hover: hover) and (pointer: fine) {
  .dalayon-outline-row:not(:hover):not(:focus-within) :is(.dalayon-outline-actions, .dalayon-outline-grip) { opacity: 0; }
  .dalayon-outline-row[data-hidden="true"] .dalayon-outline-visibility { opacity: 1 !important; }
}

.dalayon-outline-nested {
  margin-inline-start: 19px;
  padding-inline-start: 5px;
  border-inline-start: 1px solid #bdcde1;
}

.dalayon-outline-nested .dalayon-outline-toggle { min-block-size: 26px; font-size: .8125rem; }

.dalayon-outline-add {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-block-size: 26px;
  margin-block-start: 1px;
  margin-inline-start: 19px;
  padding: 2px 7px;
  color: var(--outline-accent);
  font-size: .75rem;
  font-weight: 600;
}

.dalayon-outline-nested .dalayon-outline-add { margin-inline-start: 24px; }

.dalayon-outline-row-menu,
.dalayon-outline-section-menu {
  position: fixed;
  inset: auto;
  display: none;
  visibility: hidden;
  box-sizing: border-box;
  inline-size: min(16rem, calc(100vw - 16px));
  margin: 0;
  padding: 5px;
  overflow-y: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--outline-line);
  border-radius: 8px;
  background-color: #fff;
  color: var(--outline-text);
  box-shadow: 0 8px 28px rgb(30 41 59 / 18%), 0 2px 8px rgb(30 41 59 / 8%);
}

.dalayon-outline-row-menu { inline-size: min(9.5rem, calc(100vw - 16px)); }
.dalayon-outline-row-menu:popover-open, .dalayon-outline-section-menu:popover-open { display: grid; gap: 2px; }
.dalayon-outline-row-menu button, .dalayon-outline-section-menu button { min-block-size: 31px; padding: 4px 8px; text-align: start; }
.dalayon-outline-row-menu button { font-size: .8125rem; }
.dalayon-outline-remove { color: #9c3030; }
.dalayon-outline button:hover:not(:disabled), .dalayon-outline-section-menu button:hover:not(:disabled),
.dalayon-outline-add[aria-expanded="true"],
.dalayon-outline-actions[aria-expanded="true"], .dalayon-page-settings-toggle:hover,
.dalayon-settings-accordion-toggle:hover { background-color: var(--outline-hover); }

.dalayon-outline-section-menu[data-kind="section"] {
  inline-size: min(37rem, calc(100vw - 16px));
  block-size: min(28rem, calc(100dvh - 16px));
  padding: 0;
  overflow: hidden;
}
.dalayon-outline-section-menu[data-kind="section"]:popover-open {
  grid-template: "search search" auto "list preview" minmax(0, 1fr) / minmax(10rem, 2fr) minmax(0, 3fr);
  gap: 0;
}
.dalayon-outline-section-menu > input {
  grid-area: search;
  inline-size: calc(100% - 24px);
  margin: 12px;
  border: 1px solid var(--outline-line);
  border-radius: 6px;
  padding: 8px 10px;
  background: white;
}
.dalayon-outline-section-menu > input:focus-visible { outline: 2px solid var(--outline-accent); outline-offset: 1px; }
.dalayon-section-picker-list {
  grid-area: list;
  min-block-size: 0;
  overflow-y: auto;
  padding: 5px 8px 12px;
  overscroll-behavior: contain;
  border-block-start: 1px solid var(--outline-line);
}
.dalayon-section-picker-list > p { margin: 8px; color: var(--outline-muted); }
.dalayon-section-picker-group + .dalayon-section-picker-group { margin-top: 6px; border-block-start: 1px solid var(--outline-line); padding-top: 6px; }
.dalayon-section-picker-category {
  display: flex;
  align-items: center;
  justify-content: space-between;
  inline-size: 100%;
  gap: 8px;
  font-size: .8rem;
  font-weight: 650;
  color: var(--outline-muted);
}
.dalayon-section-picker-option { display: flex; align-items: center; gap: 8px; inline-size: 100%; overflow-wrap: anywhere; }
.dalayon-section-picker-option > span { min-inline-size: 0; }
.dalayon-section-picker-option[data-previewing] { background: #e6eefc; color: #204373; }
.dalayon-section-picker-preview {
  grid-area: preview;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 14px;
  min-inline-size: 0;
  padding: 18px;
  background: #f2f6fc;
  border-block-start: 1px solid var(--outline-line);
  border-inline-start: 1px solid var(--outline-line);
}
.dalayon-section-picker-preview strong { display: block; overflow-wrap: anywhere; }
.dalayon-section-picker-preview p { margin: 3px 0 0; color: var(--outline-muted); font-size: .8125rem; overflow-wrap: anywhere; }

.dalayon-section-sketch {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 6%;
  box-sizing: border-box;
  inline-size: 100%;
  aspect-ratio: 5 / 3;
  padding: 8%;
  border: 1px solid #c8d5e8;
  border-radius: 8px;
  background: #fff;
}
.dalayon-section-sketch__row { display: flex; align-items: center; justify-content: center; gap: 6%; min-block-size: 0; }
.dalayon-section-sketch__row:has([data-shape="media"], [data-shape="card"], [data-shape="banner"], [data-shape="play"]) { flex: 1; }
.dalayon-section-sketch [data-shape] { display: block; inline-size: 100%; min-inline-size: 0; border-radius: 3px; }
.dalayon-section-sketch [data-shape="heading"] { inline-size: 43%; block-size: 0.32em; background: #597598; }
.dalayon-section-sketch [data-shape="copy"], .dalayon-section-sketch [data-shape="links"] {
  block-size: 1.15em;
  background: repeating-linear-gradient(to bottom, #a6b9d2 0 18%, transparent 18% 38%);
}
.dalayon-section-sketch [data-shape="copy"]:only-child { inline-size: 72%; }
.dalayon-section-sketch [data-shape="media"], .dalayon-section-sketch [data-shape="banner"],
.dalayon-section-sketch [data-shape="play"] {
  position: relative;
  align-self: stretch;
  background: linear-gradient(145deg, #dce8f8 28%, #b6d1e4 29% 63%, #9cb9c9 64%);
}
.dalayon-section-sketch [data-shape="banner"]::after {
  content: "";
  position: absolute;
  inset: 40% 25%;
  border-block-start: 0.32em solid #fff;
  border-block-end: 0.2em solid #fff;
}
.dalayon-section-sketch [data-shape="play"] { display: grid; place-items: center; }
.dalayon-section-sketch [data-shape="play"]::after {
  content: "";
  inline-size: 0;
  block-size: 0;
  border-block: .65em solid transparent;
  border-inline-start: .9em solid #fff;
}
.dalayon-section-sketch [data-shape="card"] {
  align-self: stretch;
  border: 1px solid #d4e0f0;
  background: linear-gradient(#bed5e8 65%, transparent 65%);
}
.dalayon-section-sketch [data-shape="field"], .dalayon-section-sketch [data-shape="question"] {
  block-size: .65em;
  border: 1px solid #b7c9df;
}
.dalayon-section-sketch [data-shape="button"] { inline-size: 28%; block-size: .65em; background: #6586ad; }
.dalayon-section-sketch [data-shape="ticker"] { block-size: .4em; background: #a6b9d2; }
.dalayon-section-sketch [data-shape="dots"] {
  inline-size: 1.6em;
  block-size: .32em;
  background: radial-gradient(circle, #6586ad 27%, transparent 30%) left center / .53em 100% repeat-x;
}

@media (max-width: 42rem) {
  .dalayon-outline-section-menu[data-kind="section"] {
    inline-size: min(26rem, calc(100vw - 16px));
    block-size: auto;
  }
  .dalayon-outline-section-menu[data-kind="section"]:popover-open {
    grid-template: "search" auto "preview" auto "list" minmax(0, 1fr) / minmax(0, 1fr);
  }
  .dalayon-section-picker-preview {
    display: grid;
    grid-template-columns: minmax(0, 5.25rem) minmax(0, 1fr);
    align-items: center;
    gap: 10px;
    padding: 8px 12px;
    border-inline-start: 0;
  }
  .dalayon-section-picker-preview:empty { display: none; }
  .dalayon-section-picker-preview > p { grid-column: 1 / -1; }
  .dalayon-section-sketch { font-size: 0.52em; }
}

.dalayon-starting-layout { margin-block: 0 8px; padding: 8px; border: 1px solid var(--outline-line); border-radius: 5px; }
.dalayon-starting-layout p { margin: 3px 0; color: var(--outline-muted); font-size: .8rem; white-space: normal; }
.dalayon-publish-panel {
  margin-bottom: 6px;
  border: 1px solid #d8dce5;
  border-radius: 6px;
  background: white;
  color: #222638;
  font-size: .875rem;
  white-space: normal;
}
.dalayon-publish-panel > summary { cursor: pointer; padding: 5px 8px; font-weight: 600; }
.dalayon-publish-panel > summary span { float: right; font-size: .75rem; color: #545d71; }
.dalayon-publish-panel__body { padding: 8px 10px; border-top: 1px solid #d8dce5; }
.dalayon-publish-panel-slot { flex: none; padding: 4px 10px 0; background: #fff; }
.dalayon-publish-panel-slot .dalayon-publish-panel__body {
  max-block-size: min(32vh, 20rem);
  overflow-y: auto;
  overscroll-behavior: contain;
}
.dalayon-publish-panel dl { display: grid; gap: 6px; margin-bottom: 8px; }
.dalayon-publish-panel dl dt { font-weight: 600; }
.dalayon-publish-panel__issues { margin-block: 8px; border: 1px solid #d8dce5; border-radius: 6px; }
.dalayon-publish-panel__issues > summary {
  padding: 6px 8px;
  background: #f1f5fb;
  color: #344862;
  font-weight: 600;
  cursor: pointer;
  border-radius: 5px;
}
.dalayon-publish-panel__issues[data-priority="fix"] > summary { background: #fff2ee; color: #862f22; }
.dalayon-publish-panel__issues > summary span { float: right; font-variant-numeric: tabular-nums; }
.dalayon-publish-panel__section { padding: 4px 0; }
.dalayon-publish-panel__section + .dalayon-publish-panel__section { border-top: 1px solid #d8dce5; }
.dalayon-publish-panel__section h4 { margin: 2px 8px 0; font-size: .75rem; font-weight: 650; color: #444f64; }
.dalayon-publish-panel__issues ul { padding: 2px 8px; }
.dalayon-publish-panel__issues li + li { border-top: 1px solid #edf0f5; }
.dalayon-publish-panel__issues button {
  display: grid;
  gap: 2px;
  inline-size: 100%;
  padding-block: 6px;
  color: #244f8f;
  text-align: left;
  overflow-wrap: anywhere;
}
.dalayon-publish-panel__issues button > span { text-decoration: underline; }
.dalayon-publish-panel__issues button > small { font-size: .75rem; color: #545d71; }

@media (prefers-reduced-motion: reduce) {
  .dalayon-outline *, .dalayon-outline *::before, .dalayon-outline *::after,
  .dalayon-page-settings *, .dalayon-settings-accordion *, .dalayon-outline-section-menu * { transition: none; }
}
`;
