export const headerDocument = 'src/content/header/header.json';
export const footerDocument = 'src/content/footer/footer.json';
export const homeDocument = 'src/content/pages/home.json';
export const settingsDocument = 'src/content/settings/site.json';
export const policiesEditorRoute = '/_cms/policies';
export const privacyRetentionEditorRoute = '/_cms/privacy-retention';
export const klaviyoEditorRoute = '/_cms/apps/klaviyo';
export const netlifyFormsEditorRoute = '/_cms/apps/netlify-forms';
export const bookingsEditorRoute = '/_cms/apps/bookings';
export const systemUpdatesEditorRoute = '/_cms/system-updates';
export const legacySystemUpdatesEditorRoute = '/_cms/apps/system-updates';
export const websiteActivityEditorRoute = '/_cms/apps/website-activity';
export const gmailEditorApp = { id: 'websiteActivityApp', label: 'Inquiries', url: websiteActivityEditorRoute } as const;
export const klaviyoEditorApp = { id: 'klaviyoApp', label: 'Klaviyo', url: klaviyoEditorRoute } as const;
export const gmailUnreadMessage = 'dalayon:gmail-unread';
export const klaviyoNewSubscribersMessage = 'dalayon:klaviyo-new-subscribers';
export const privacyReviewAttentionMessage = 'dalayon:privacy-review-attention';
export const systemUpdateAttentionMessage = 'dalayon:system-update-attention';
export const gmailSessionRequest = 'dalayon:gmail-session-request';
export const gmailSessionResult = 'dalayon:gmail-session-result';
export type PreviewSessionStatus = 'ready' | 'sign-in' | 'unavailable';
export const editorApps = [
  gmailEditorApp,
  klaviyoEditorApp,
  { id: 'netlifyFormsApp', label: 'Netlify Forms', url: netlifyFormsEditorRoute },
  { id: 'bookingsApp', label: 'Bookings', url: bookingsEditorRoute },
] as const;
export const systemUpdatesEditor = { id: 'systemUpdates', label: 'System Updates', url: systemUpdatesEditorRoute } as const;
export const policiesEditor = { id: 'policies', label: 'Policies', url: policiesEditorRoute } as const;
export const privacyRetentionEditor = { id: 'privacyRetention', label: 'Privacy & retention', url: privacyRetentionEditorRoute } as const;
export const editorTools = [policiesEditor, privacyRetentionEditor, systemUpdatesEditor, ...editorApps] as const;

export function activeEditorApp(hash: string) {
  const route = hash.slice(1).split(/[?#]/, 1)[0].replace(/\/$/, '');
  return editorApps.find(({ url }) => route === '/~' + url);
}

export function activeEditorTool(hash: string) {
  const route = hash.slice(1).split(/[?#]/, 1)[0].replace(/\/$/, '');
  if (route === '/~' + legacySystemUpdatesEditorRoute) return systemUpdatesEditor;
  return editorTools.find(({ url }) => route === '/~' + url);
}
export const articleDirectories = { blog: 'src/content/blogs/', project: 'src/content/projects/' } as const;
export type ArticleCollection = keyof typeof articleDirectories;
export type EditorialCollection = 'sitePage' | ArticleCollection;
export type ProjectFolderUrl = { path: string; published: boolean };

export function validProjectFolderName(name: unknown): name is string {
  return typeof name === 'string' && name.length <= 255 && /^[a-z\d_.-]+$/i.test(name) &&
    !name.endsWith('.') && !/^(?:\.git$|(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$))/i.test(name);
}

export function isProjectFolderMarker(path: string) {
  return path.split('/').at(-1) === '.gitkeep.md';
}

// Astro's default content loader lowercases folder segments and strips periods.
export function projectFolderSlug(path: string) {
  return path.toLowerCase().replaceAll('.', '');
}

export function publishedPath(kind: EditorialCollection, path: string) {
  const slug = path.replace(/\.(json|md)$/, '');
  if (kind === 'sitePage') return `/${encodeURIComponent(slug)}/`;
  const prefix = kind === 'project' ? '/work/' : '/blog/';
  return prefix + projectFolderSlug(slug).replace(/\/index$/, '').split('/').map(encodeURIComponent).join('/') + '/';
}
const editorCollections = { 'site-pages': 'pages', projects: 'work', blogs: 'blog' } as const;

export function contentPath(path: string) {
  return path.replaceAll('\\', '/').match(/(?:^|\/)(src\/content\/.*)$/)?.[1];
}

export function templatePreviewPath(document: string) {
  if (document === homeDocument) return '/_cms/home';
  const entry = document.match(/^src\/content\/(site-pages|projects|blogs)\/(.+)\.(?:json|md)$/);
  if (!entry) return undefined;
  const [, collection, slug] = entry;
  return '/_cms/' + editorCollections[collection as keyof typeof editorCollections] + '/' + slug.split('/').map(encodeURIComponent).join('/');
}

export type EditorPage = {
  name: string;
  path: string;
  url: string;
  publishedUrl?: string;
  showInNavigation?: boolean;
  hasContent?: boolean;
  anchors?: string[];
  featured?: boolean;
  category?: string | null;
  author?: string | null;
  date?: string;
  hideTitle?: boolean | null;
  policyLegalIssues?: string[];
  policyReviewIssues?: string[];
};
