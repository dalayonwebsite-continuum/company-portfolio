// @ts-check
import node from '@astrojs/node';
import netlify from '@astrojs/netlify';
import tina from '@tinacms/astro/integration';
import { tinaAdminDevRedirect } from '@tinacms/astro/vite';
import { defineConfig } from 'astro/config';
import sirv from 'sirv';
import { cp } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { editorContentUpdates } from './src/editor/content-updates.mjs';
import { bookingsEditorRoute, klaviyoEditorRoute, legacySystemUpdatesEditorRoute, netlifyFormsEditorRoute, policiesEditorRoute, privacyRetentionEditorRoute, systemUpdatesEditorRoute, websiteActivityEditorRoute } from './src/lib/editor-pages.ts';
import { systemUpdateBuildFromLock } from './src/lib/system-updates.ts';
import publicConfig from './astro.config.mjs';

const hosted = process.env.DALAYON_HOSTED_EDITOR === '1';
const appNotificationSampleOrigin = hosted && process.env.CONTEXT === 'production'
  && (process.env.HEAD || process.env.BRANCH) === 'main' ? process.env.DEPLOY_URL?.trim() || '' : '';
const systemUpdateBuild = systemUpdateBuildFromLock(
  JSON.parse(readFileSync(new URL('./package-lock.json', import.meta.url), 'utf8')),
  { branch: process.env.HEAD || process.env.BRANCH, commit: process.env.COMMIT_REF, context: process.env.CONTEXT },
);

export default defineConfig({
  site: hosted ? publicConfig.site : undefined,
  adapter: hosted ? netlify() : node({ mode: 'standalone' }),
  integrations: [
    ...(hosted ? publicConfig.integrations ?? [] : []),
    {
      name: 'dalayon-editor-routes',
      hooks: {
        'astro:config:setup': ({ injectRoute, addMiddleware }) => {
          injectRoute({ pattern: '/_cms/home', entrypoint: './src/editor/HomePreview.astro' });
          injectRoute({ pattern: '/_cms/header', entrypoint: './src/editor/HomePreview.astro' });
          injectRoute({ pattern: '/_cms/footer', entrypoint: './src/editor/HomePreview.astro' });
          injectRoute({ pattern: '/_cms/settings', entrypoint: './src/editor/SettingsPreview.astro' });
          injectRoute({ pattern: policiesEditorRoute, entrypoint: './src/editor/PoliciesSettings.astro' });
          injectRoute({ pattern: privacyRetentionEditorRoute, entrypoint: './src/editor/PrivacyRetention.astro' });
          injectRoute({ pattern: `${privacyRetentionEditorRoute}/inventory`, entrypoint: './src/editor/privacy-retention-api.ts' });
          injectRoute({ pattern: `${privacyRetentionEditorRoute}/review-attention`, entrypoint: './src/editor/privacy-review-attention-api.ts' });
          injectRoute({ pattern: `${privacyRetentionEditorRoute}/automation`, entrypoint: './src/editor/privacy-retention-automation-api.ts' });
          injectRoute({ pattern: `${privacyRetentionEditorRoute}/automation/sample`, entrypoint: './src/editor/privacy-retention-sample-api.ts' });
          injectRoute({ pattern: `${privacyRetentionEditorRoute}/automation/app-samples`, entrypoint: './src/editor/app-notification-sample-api.ts' });
          injectRoute({ pattern: `${privacyRetentionEditorRoute}/records`, entrypoint: './src/editor/privacy-records.ts' });
          injectRoute({ pattern: klaviyoEditorRoute, entrypoint: './src/editor/KlaviyoApp.astro' });
          injectRoute({ pattern: `${klaviyoEditorRoute}/status`, entrypoint: './src/editor/klaviyo-status.ts' });
          injectRoute({ pattern: `${klaviyoEditorRoute}/new-subscribers`, entrypoint: './src/editor/klaviyo-new-subscribers.ts' });
          injectRoute({ pattern: netlifyFormsEditorRoute, entrypoint: './src/editor/NetlifyFormsApp.astro' });
          injectRoute({ pattern: bookingsEditorRoute, entrypoint: './src/editor/BookingsApp.astro' });
          injectRoute({ pattern: systemUpdatesEditorRoute, entrypoint: './src/editor/SystemUpdatesApp.astro' });
          injectRoute({ pattern: `${systemUpdatesEditorRoute}/attention`, entrypoint: './src/editor/system-update-attention-api.ts' });
          injectRoute({ pattern: `${systemUpdatesEditorRoute}/action`, entrypoint: './src/editor/system-update-action-api.ts' });
          injectRoute({ pattern: `${systemUpdatesEditorRoute}/automations`, entrypoint: './src/editor/automation-settings-api.ts' });
          injectRoute({ pattern: legacySystemUpdatesEditorRoute, entrypoint: './src/editor/SystemUpdatesApp.astro' });
          injectRoute({ pattern: websiteActivityEditorRoute, entrypoint: './src/editor/WebsiteActivity.astro' });
          injectRoute({ pattern: `${websiteActivityEditorRoute}/reply`, entrypoint: './src/editor/contact-reply.ts' });
          injectRoute({ pattern: `${websiteActivityEditorRoute}/read`, entrypoint: './src/editor/contact-read-state.ts' });
          injectRoute({ pattern: `${websiteActivityEditorRoute}/actions`, entrypoint: './src/editor/contact-actions.ts' });
          injectRoute({ pattern: `${websiteActivityEditorRoute}/unread`, entrypoint: './src/editor/gmail-unread.ts' });
          injectRoute({ pattern: '/_cms/pages/[slug]', entrypoint: './src/editor/SitePagePreview.astro' });
          injectRoute({ pattern: '/_cms/work', entrypoint: './src/editor/WorkPreview.astro' });
          injectRoute({ pattern: '/_cms/page-options', entrypoint: './src/editor/page-options.ts' });
          if (hosted) {
            addMiddleware({ entrypoint: fileURLToPath(new URL('./src/editor/cloud-preview-middleware.ts', import.meta.url)), order: 'pre' });
            injectRoute({ pattern: '/_cms/session', entrypoint: './src/editor/cloud-preview-session.ts' });
            injectRoute({ pattern: '/_cms/project-folders', entrypoint: './src/editor/cloud-project-folders.ts' });
          } else {
            injectRoute({ pattern: '/_cms/project-folders', entrypoint: './src/editor/project-folders.ts' });
          }
          injectRoute({ pattern: '/_cms/work/[...slug]', entrypoint: './src/editor/ProjectPreview.astro' });
          injectRoute({ pattern: '/_cms/blog/[...slug]', entrypoint: './src/editor/BlogPreview.astro' });
          injectRoute({ pattern: '/tina-island/[name]', entrypoint: './src/editor/island-route.ts' });
        },
        'astro:build:done': async ({ dir }) => {
          if (hosted) await cp(new URL('./.tina-local/admin/', import.meta.url), new URL('admin/', dir), { recursive: true });
        },
      },
    },
    tina(),
  ],
  vite: {
    define: {
      __DALAYON_SYSTEM_UPDATE_BUILD__: JSON.stringify(systemUpdateBuild),
      __DALAYON_APP_NOTIFICATION_SAMPLE_ORIGIN__: JSON.stringify(appNotificationSampleOrigin),
    },
    server: {
      // Tina writes content files in place. Wait for the write to finish before Astro reads them.
      watch: { awaitWriteFinish: { stabilityThreshold: 160, pollInterval: 25 } },
    },
    plugins: [
      tinaAdminDevRedirect(),
      editorContentUpdates(),
      {
        name: 'dalayon-editor-assets',
        configureServer(server) {
          const admin = server.config.root + '/.tina-local/admin';
          const assets = sirv(admin, { dev: true });
          // Let the Tina integration handle its bridge at /admin/bridge.js.
          server.middlewares.use('/admin', assets);
        },
      },
    ],
  },
});
