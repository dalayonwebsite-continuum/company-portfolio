// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

const context = process.env.CONTEXT;
const explicitUrl = process.env.SITE_URL?.trim();
const configuredUrl = explicitUrl || (context === 'production' ? process.env.URL?.trim() : undefined);
const configuredOrigin = (!context || context === 'production') && configuredUrl ? new URL(configuredUrl) : undefined;
if (configuredOrigin && (
  !['https:', 'http:'].includes(configuredOrigin.protocol) || configuredOrigin.pathname !== '/' ||
  configuredOrigin.username || configuredOrigin.password || configuredOrigin.search || configuredOrigin.hash
)) {
  throw new Error('SITE_URL must be a site origin such as https://example.com.');
}

// A default Netlify subdomain is still provisional unless explicitly chosen as SITE_URL.
const productionUrl = configuredOrigin && (explicitUrl || !configuredOrigin.hostname.endsWith('.netlify.app'))
  ? configuredOrigin : undefined;

export default defineConfig({
  site: productionUrl?.origin,
  integrations: productionUrl ? [sitemap({
    filter: (page) => !/^\/(?:_cms|admin|tina-island)(?:\/|$)/.test(new URL(page).pathname),
  })] : [],
});
