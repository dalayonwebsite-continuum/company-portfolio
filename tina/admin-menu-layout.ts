import { createMenuIcon, menuIconName } from './admin-menu-icons';

const styles = `
#root {
  --dalayon-admin-text: #43516a;
  --dalayon-admin-muted: #596579;
  --dalayon-admin-accent: #244f8f;
  --dalayon-admin-text-size: 14px;
  --dalayon-admin-line-height: 20px;
}
#root [data-dalayon-menu-drawer] {
  width: min(288px, calc(100vw - 12px));
}
#root [data-dalayon-menu-drawer] > div:first-child { min-height: 56px; padding: 8px 12px; }
#root [data-dalayon-menu-drawer] > div:first-child > span > svg { height: 26px; }
#root [data-dalayon-menu-drawer] > div:first-child > button { display: grid; place-items: center; width: 36px; height: 36px; padding: 0; }
#root [data-dalayon-menu-drawer] > div:first-child > button > svg { height: 22px; }
#root :is([data-dalayon-menu-scroll], .dalayon-global-settings-list) {
  padding: 12px 12px 8px;
}
#root [data-dalayon-menu-list] {
  display: grid;
  gap: 2px;
  margin: 0;
  padding: 0;
}
#root [data-dalayon-menu-list] > li {
  min-width: 0;
  margin: 0;
  padding: 0;
}
#root [data-dalayon-menu-list] > [data-dalayon-menu-group] {
  margin-block: 10px 2px;
  padding-inline: 8px;
}
#root [data-dalayon-menu-list] > [data-dalayon-menu-group]:first-child { margin-block-start: 0; }
#root [data-dalayon-menu-list] > [data-dalayon-menu-group] > h4,
#root [data-dalayon-menu-heading],
#root :is([data-dalayon-global-tool-navigation], [data-dalayon-system-navigation], [data-dalayon-app-navigation]) > h4 {
  margin: 0;
  color: var(--dalayon-admin-muted);
  font-size: 11px;
  font-weight: 700;
  line-height: 16px;
  letter-spacing: .025em;
}
#root [data-dalayon-menu-heading] { margin-block: 10px 2px; padding-inline: 8px; }
#root [data-dalayon-menu-action] {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  min-width: 0;
  min-height: 34px;
  padding: 5px 8px;
  border-radius: 6px;
  color: var(--dalayon-admin-text);
  font-size: var(--dalayon-admin-text-size);
  font-weight: 500;
  line-height: var(--dalayon-admin-line-height);
  letter-spacing: normal;
  text-align: start;
  text-decoration: none;
  opacity: 1;
}
#root [data-dalayon-menu-action] > svg:not([data-dalayon-menu-icon]),
#root [data-dalayon-menu-cloud-row] > svg { display: none; }
#root [data-dalayon-menu-icon] {
  width: 18px;
  height: 18px;
  flex: 0 0 18px;
}
#root [data-dalayon-menu-action]:hover { background: #eef2f7; color: var(--dalayon-admin-accent); }
#root [data-dalayon-menu-action]:is([aria-current="page"], [aria-current="true"]) { background: #e4effe; color: var(--dalayon-admin-accent); font-weight: 650; }
#root [data-dalayon-menu-action][data-dalayon-review-attention]:not([aria-current="page"], [aria-current="true"]) { background: #fff5e2; color: #713b08; font-weight: 650; }
#root [data-dalayon-menu-action][data-dalayon-review-attention]:hover:not([aria-current="page"], [aria-current="true"]) { background: #ffebc7; }
#root [data-dalayon-menu-action]:focus-visible { outline: 2px solid var(--dalayon-admin-accent); outline-offset: -2px; }
#root [data-dalayon-menu-action]:has(> svg.text-red-400) > [data-dalayon-menu-icon] { color: #a32326; }
#root [data-dalayon-menu-cloud-row] { display: block; min-width: 0; opacity: 1; }
#root [data-dalayon-menu-scroll] > .grow.border-b { margin-block: 8px; }
#root [data-dalayon-menu-version] { margin-block: 4px 0; padding-inline: 8px; }
#root [data-dalayon-menu-version] [data-dalayon-menu-action] { min-height: 28px; padding: 3px 0; font-size: 12px; }
#root [data-dalayon-menu-version] [data-dalayon-menu-icon] { width: 15px; height: 15px; flex-basis: 15px; }
#root [data-dalayon-app-empty] { padding: 12px; }
#root :is([data-dalayon-global-tool-navigation], [data-dalayon-system-navigation], [data-dalayon-app-navigation]) { gap: 2px; }
#root :is([data-dalayon-global-tool-navigation], [data-dalayon-system-navigation], [data-dalayon-app-navigation]) > h4 { padding-inline: 8px; margin-block-end: 3px; }
#root :is([data-dalayon-global-tool-navigation], [data-dalayon-system-navigation]) { margin-block-end: 12px; }
#root :is(.dalayon-outline-slot, .dalayon-outline-handoff-content):has(.dalayon-global-settings-list) { background: #f4f4f6; }
@media (max-width: 739px), (pointer: coarse) {
  #root [data-dalayon-menu-action] { min-height: 38px; }
}
`;

export function installAdminMenuLayoutStyles() {
  if (document.head.querySelector('[data-dalayon-menu-layout-styles]')) return;
  const style = document.createElement('style');
  style.dataset.dalayonMenuLayoutStyles = '';
  style.textContent = styles;
  document.head.append(style);
}

export function decorateMenuAction(action: HTMLElement, collection?: string) {
  action.dataset.dalayonMenuAction = '';
  if (!action.querySelector(':scope > [data-dalayon-menu-icon]')) {
    action.prepend(createMenuIcon(menuIconName(collection, action.textContent?.trim())));
  }
}

export function compactMenuDrawer(collections: HTMLUListElement) {
  const scroll = collections.parentElement;
  const drawer = scroll?.closest<HTMLElement>('div.w-96');
  if (!scroll || !drawer) return;

  drawer.dataset.dalayonMenuDrawer = '';
  scroll.dataset.dalayonMenuScroll = '';
  const lists = [collections, ...scroll.querySelectorAll<HTMLUListElement>('h4 + ul')];
  for (const list of new Set(lists)) {
    list.dataset.dalayonMenuList = '';
    if (list !== collections && list.previousElementSibling instanceof HTMLElement) {
      list.previousElementSibling.dataset.dalayonMenuHeading = '';
    }
    for (const action of list.querySelectorAll<HTMLElement>(':scope > li > :is(a, button), :scope > li > span > a')) {
      const collection = action.dataset.dalayonEditorCollection ?? action.getAttribute('href')?.match(/\/collections\/([^/]+)\/~/)?.[1];
      if (action.parentElement?.tagName === 'SPAN') action.parentElement.dataset.dalayonMenuCloudRow = '';
      decorateMenuAction(action, collection);
    }
  }

  // Tina's account controls and release link sit outside the collection lists.
  for (const action of scroll.querySelectorAll<HTMLElement>(':scope > button')) decorateMenuAction(action);
  const releases = scroll.querySelector<HTMLAnchorElement>('a[href="https://tina.io/whats-new/tinacms/"]');
  if (releases?.parentElement) {
    releases.parentElement.dataset.dalayonMenuVersion = '';
    decorateMenuAction(releases);
  }
}
