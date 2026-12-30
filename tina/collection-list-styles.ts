const collections = '#root[data-dalayon-collection-search]';
const rows = `${collections} table tr:has(> [data-dalayon-collection-column="Status"])`;
const search = `${collections} form:has(input[name="search"])`;
const filters = `${collections} [data-dalayon-collection-filters]`;
const dialog = '[data-dalayon-collection-action-dialog]';

const styles = `
${collections} [data-dalayon-title-category] { display: none; }

${filters} li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto 44px;
  align-items: center;
  gap: 4px;
  padding: 4px 0 4px 12px;
  overflow-wrap: anywhere;
}

${filters} [data-dalayon-filter-action] { color: #555a6b; }

${collections} tr:has(> [data-dalayon-folder-path]) {
  position: relative;
}

${collections} [data-dalayon-folder-path] {
  padding-inline-end: 48px;
}

${collections} [data-dalayon-folder-action] {
  inline-size: 44px;
  min-block-size: 44px;
  margin-inline-start: auto;
  color: #555a6b;
}

${collections} [data-dalayon-folder-path] > [data-dalayon-folder-action] {
  position: absolute;
  inset-inline-end: 2px;
  inset-block-start: 50%;
  translate: 0 -50%;
}

${dialog} {
  inline-size: min(420px, calc(100% - 32px));
  max-block-size: calc(100dvh - 32px);
  margin: auto;
  padding: 20px;
  border: 1px solid #d8dce5;
  border-radius: 12px;
  background: white;
  color: #262837;
  box-shadow: 0 12px 32px #12132626;
  overflow-wrap: anywhere;
}

${dialog}::backdrop { background: #12132666; }
${dialog} form label { display: grid; gap: 4px; }
${dialog} button:focus-visible, ${dialog} a:focus-visible { outline: 2px solid #2563eb; }
${dialog} button[aria-busy="true"]::before {
  content: '';
  display: inline-block;
  width: .9em;
  height: .9em;
  margin-inline-end: .45em;
  vertical-align: -.1em;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: dalayon-collection-action-spin .8s linear infinite;
}
@keyframes dalayon-collection-action-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  ${dialog} button[aria-busy="true"]::before { animation: none; }
}

@media (max-width: 739px) {
  /* Tina's search input wrapper otherwise reserves 200px beside the submit button. */
  ${search} div:has(> input[name="search"]) {
    min-inline-size: 0;
  }

  ${search} button[type="submit"] {
    padding-inline: 16px;
  }

  ${collections} [data-dalayon-folder-path] > span { display: none; }
  ${collections} tr:has(> [data-dalayon-folder-path]) > :first-child a,
  ${collections} tr:has(> [data-dalayon-folder-path]) > :first-child a span {
    white-space: normal;
    overflow-wrap: anywhere;
  }

  ${rows} > :not(:first-child, :last-child, [data-dalayon-collection-column="Status"]) {
    display: none;
  }

  ${rows} > :first-child {
    padding-inline: 12px 4px;
  }

  ${rows} > :first-child a {
    gap: 8px;
  }

  ${rows} > :first-child a > svg {
    inline-size: 16px;
    block-size: 16px;
  }

  ${rows} > :first-child a > span > span:first-child {
    margin-block-end: 0;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  ${rows} > :first-child a > span > span + span,
  ${filters} [data-dalayon-filter-path] {
    display: none;
  }

  ${rows} [data-dalayon-title-category]:not(:empty) {
    display: block;
    margin-inline-start: 24px;
    color: #51596b;
    font-size: 12px;
    overflow-wrap: anywhere;
  }

  ${filters} label {
    grid-template-columns: minmax(0, 1fr);
    min-inline-size: 0;
    max-inline-size: 100%;
  }

  ${filters} select {
    min-inline-size: 0;
    max-inline-size: 100%;
  }

  ${rows} > [data-dalayon-collection-column="Status"] {
    inline-size: 1%;
    white-space: nowrap;
    padding-inline: 4px;
  }

  ${rows} > :last-child {
    inline-size: 48px;
  }

  ${rows} > :last-child button[aria-haspopup] {
    inline-size: 100%;
    min-block-size: 44px;
    color: #555a6b;
  }

  ${dialog} {
    inline-size: 100%;
    max-inline-size: 100%;
    margin-block-end: 0;
    border-radius: 12px 12px 0 0;
  }
}
`;

export function installCollectionListStyles() {
  if (document.head.querySelector('[data-dalayon-collection-list-styles]')) return;
  const style = document.createElement('style');
  style.dataset.dalayonCollectionListStyles = '';
  style.textContent = styles;
  document.head.append(style);
}
