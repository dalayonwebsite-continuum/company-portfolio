const site = document.querySelector('.site');

if (site) {
  const update = () => {
    const banner = site.querySelector('[data-hero-screen-height]');
    if (!banner) return;

    const offset = Math.max(0, banner.getBoundingClientRect().top + window.scrollY);
    const value = offset + 'px';
    if (banner.style.getPropertyValue('--hero-viewport-offset') !== value) {
      banner.style.setProperty('--hero-viewport-offset', value);
    }
  };

  const resize = new ResizeObserver(update);
  const watch = () => {
    resize.disconnect();
    if (!site.querySelector('[data-hero-screen-height]')) return;

    for (const section of site.querySelector('.header-group')?.children ?? []) resize.observe(section);
    update();
  };

  watch();
  window.addEventListener('resize', update);
  if (site.querySelector('[data-tina-island]')) {
    // Tina replaces the Hero or header island after an edit.
    new MutationObserver(watch).observe(site, { childList: true, subtree: true });
  }
}
