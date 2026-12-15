(() => {
  const storageKey = 'dalayon-site-theme';
  const root = document.documentElement;
  const selector = '[data-site-theme-toggle]';
  const preview = root.hasAttribute('data-theme-preview');
  const siteSelector = '.site[data-theme-default][data-theme-switch]';
  let defaultMode = root.dataset.themeDefault;
  let showToggle = root.dataset.themeSwitch === 'true';
  let previewMode;

  function getVisitorMode() {
    if (!showToggle) return defaultMode;
    try {
      const stored = localStorage.getItem(storageKey);
      return stored === 'dark' || stored === 'light' ? stored : defaultMode;
    } catch {
      return defaultMode;
    }
  }

  function applyTheme(theme) {
    if (root.dataset.siteTheme !== theme) root.dataset.siteTheme = theme;
    document.querySelectorAll(selector).forEach((button) => {
      button.setAttribute('aria-pressed', String(theme === 'dark'));
    });
  }

  function syncPreview() {
    const site = document.querySelector(siteSelector);
    if (site) {
      const nextDefault = site.dataset.themeDefault;
      const nextShowToggle = site.dataset.themeSwitch === 'true';
      if (nextDefault !== defaultMode || nextShowToggle !== showToggle) {
        defaultMode = nextDefault;
        showToggle = nextShowToggle;
        root.dataset.themeDefault = defaultMode;
        root.dataset.themeSwitch = String(showToggle);
        previewMode = undefined;
      }
    }
    applyTheme(previewMode ?? defaultMode);
  }

  function isThemeElement(node) {
    const relevant = siteSelector + ', ' + selector;
    return node instanceof Element && (node.matches(relevant) || node.querySelector(relevant));
  }

  applyTheme(preview ? defaultMode : getVisitorMode());
  root.setAttribute('data-theme-ready', '');
  document.addEventListener('DOMContentLoaded', () => {
    if (!preview) {
      applyTheme(root.dataset.siteTheme);
      return;
    }
    syncPreview();
    const observer = new MutationObserver((records) => {
      if (records.some((record) => record.type === 'attributes'
        ? record.target.matches(siteSelector)
        : Array.from(record.addedNodes).some(isThemeElement))) syncPreview();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributeFilter: ['data-theme-default', 'data-theme-switch'],
    });
  }, { once: true });

  window.addEventListener('click', (event) => {
    const { target } = event;
    if (!showToggle || !(target instanceof Element) || !target.closest(selector)) return;
    if (root.hasAttribute('data-editor-preview')) event.stopPropagation();
    const nextTheme = root.dataset.siteTheme === 'dark' ? 'light' : 'dark';
    applyTheme(nextTheme);
    if (preview) {
      previewMode = nextTheme;
      return;
    }
    try {
      localStorage.setItem(storageKey, nextTheme);
    } catch {
      // A blocked storage policy still allows a change for the current page.
    }
  }, { capture: true });
  if (!preview && showToggle) {
    window.addEventListener('storage', ({ key }) => {
      if (key === storageKey || key === null) applyTheme(getVisitorMode());
    });
  }
})();
