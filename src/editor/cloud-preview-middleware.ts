import { defineMiddleware } from 'astro:middleware';
import { canPreview, previewCookie } from './cloud-preview-auth';
import { legacySystemUpdatesEditorRoute, systemUpdatesEditorRoute } from '../lib/editor-pages';
import { isUpdatePreview } from '../lib/update-preview';

export const onRequest = defineMiddleware(async ({ url, cookies }, next) => {
  if (!/^\/(?:_cms|tina-island)(?:\/|$)/.test(url.pathname) || url.pathname === '/_cms/session') return next();
  const headers = new Headers({ 'Cache-Control': 'private, no-store, no-transform', 'X-Robots-Tag': 'noindex, nofollow' });
  const token = cookies.get(previewCookie)?.value;
  if (!token || !await canPreview(`Bearer ${token}`)) {
    headers.set('Content-Type', 'text/html; charset=utf-8');
    return new Response('<p data-dalayon-preview-sign-in>Sign in to TinaCMS to view this preview.</p><a href="/admin/index.html" target="_top">Open TinaCMS</a>', { status: 401, headers });
  }
  // Staging validates the editor and site while production integration actions stay isolated.
  const appPath = url.pathname.replace(/\/$/, '');
  const integrationRoute = appPath.startsWith('/_cms/apps/') && appPath !== legacySystemUpdatesEditorRoute;
  if (isUpdatePreview && (integrationRoute || appPath === '/_cms/project-folders')) {
    headers.set('Content-Security-Policy', "frame-ancestors 'self'");
    if (!/^\/_cms\/apps\/[^/]+$/.test(appPath)) return new Response(null, { status: 403, headers });
    headers.set('Content-Type', 'text/html; charset=utf-8');
    return new Response(`<!doctype html><html lang="en"><meta charset="utf-8">
      <meta name="viewport" content="width=device-width,initial-scale=1"><title>Update QA | DALAYON</title>
      <style>body{font:14px/1.6 system-ui,sans-serif;background:#f8f9fc;color:#16243b;padding:2rem}a{color:#244f8f}</style>
      <main><h1>Update QA</h1><p>Live integration operations are disabled in the update environment. Compatibility tests use controlled fixtures.</p>
      <a href="/admin/index.html#/~${systemUpdatesEditorRoute}" target="_top">View System Updates</a></main></html>`, { headers });
  }
  const response = await next();
  const privateHeaders = new Headers(response.headers);
  headers.forEach((value, key) => privateHeaders.set(key, value));
  privateHeaders.set('Content-Security-Policy', "frame-ancestors 'self'");
  let body: BodyInit | null = response.body;
  if (body && response.ok && privateHeaders.get('Content-Type')?.startsWith('text/html')) {
    // Keep Tina's large form payloads in the body, where HTML permits them. Send a
    // complete document to Netlify's HTML rewriter, including the injected forms.
    const html = await response.text();
    const headEnd = html.indexOf('</head>');
    const completion = html.lastIndexOf('<span hidden data-dalayon-preview-complete');
    const forms = /<div data-tina-form="[^"]*"(?: data-tina-primary)? hidden><\/div>/g;
    let document = html;
    if (headEnd !== -1 && completion > headEnd) {
      const head = html.slice(0, headEnd);
      const formMarkup = head.match(forms)?.join('') ?? '';
      document = head.replace(forms, '') + html.slice(headEnd, completion) + formMarkup + html.slice(completion);
    }
    body = new TextEncoder().encode(document);
    privateHeaders.set('Content-Length', String(body.byteLength));
  }
  return new Response(body, { status: response.status, statusText: response.statusText, headers: privateHeaders });
});
