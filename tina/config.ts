import { defineConfig, type Collection, type TinaField } from 'tinacms';
import { contentPath, settingsDocument } from '../src/lib/editor-pages';
import type { LayoutSection } from '../src/lib/layout-groups';
import { copyText } from '../src/lib/rich-copy';
import { getPolicyDefinition } from '../src/lib/policies';
import { makeSitePageSlug } from '../src/lib/site-page-slug';
import { defaultStorySections, legacyMarqueeBlocks, legacyTextBlocks, type PageSection } from '../src/lib/page-sections';
import { settingsCollection } from './site-settings';
import { footerCollection, headerCollection } from './layout-groups';
import { keepGroupDraft, pageGroupLabel, withGlobalSettingsControls, withPageControls } from './page-groups';
import { sectionsField, sitePageSectionsField, storySectionsField } from './page-sections';
import { pageSeoField } from './seo';
import { policyMetadataField } from './policy-metadata';
import { articleSeoField } from './article-seo';
import { articleCategoryField } from './article-category';
import { organizeAdminMenu } from './admin-menu';
import { trackPreviewEdits } from './preview-history';
import { copyDefault, richCopyField } from './rich-copy';
import { installPreviewToolbar } from './preview-toolbar';
import { publishingStatusField } from './publishing-status';
import { refreshCloudPreview } from './cloud-preview';

const hideTitleField: TinaField = {
  type: 'boolean', name: 'hideTitle', label: 'Hide page title',
  description: 'Hide the visible title while keeping the page name in the browser tab and navigation.',
};

const homepage: Collection = {
  name: 'page',
  label: 'Homepage',
  path: 'src/content/pages',
  format: 'json',
  ui: {
    router: () => '/_cms/home',
    allowedActions: { create: false, delete: false },
  },
  fields: [
    { type: 'string', name: 'title', label: 'Browser tab title', isTitle: true, required: true },
    pageSeoField,
    sectionsField,
  ],
};

const pages: Collection = {
  name: 'sitePage',
  label: 'Pages',
  path: 'src/content/site-pages',
  format: 'json',
  ui: {
    router: ({ document }) => '/_cms/pages/' + document._sys.filename,
    allowedActions: { createFolder: false, createNestedFolder: false },
    filename: {
      description: 'The URL path. For example, about opens at /about/.',
      slugify: ({ title }) => makeSitePageSlug(typeof title === 'string' ? title : ''),
      parse: makeSitePageSlug,
    },
  },
  defaultItem: () => ({ draft: true, showInNavigation: false, filename: '' }),
  fields: [
    { type: 'string', name: 'title', label: 'Page title', isTitle: true, required: true },
    hideTitleField,
    publishingStatusField,
    { type: 'boolean', name: 'showInNavigation', label: 'Show in main navigation' },
    pageSeoField,
    policyMetadataField,
    sitePageSectionsField,
  ],
};

function articleTitleField(label: string): TinaField {
  return { type: 'string', name: 'title', label, isTitle: true, required: true };
}

const articleDetails: TinaField[] = [
  hideTitleField,
  {
    ...richCopyField('summary', 'Summary', 'inline'), required: true,
    ui: { validate: (value: unknown) => copyText(value) ? undefined : 'Enter a summary.' },
  },
  { type: 'image', name: 'cover', label: 'Cover image' },
  { type: 'string', name: 'coverAlt', label: 'Cover image description' },
];

const articleAuthor: TinaField = { type: 'string', name: 'author', label: 'Author' };
const newArticle = () => ({
  draft: true, date: new Date().toISOString(), sections: defaultStorySections,
  filename: '', body: copyDefault(''), summary: copyDefault(''),
});

const projects: Collection = {
  name: 'project',
  label: 'Case studies',
  path: 'src/content/projects',
  format: 'md',
  ui: {
    router: ({ document }) => '/_cms/work/' + document._sys.relativePath.replace(/\.md$/, ''),
    filename: {
      description: 'The case study URL. For example, studio-project opens at /work/studio-project/.',
      slugify: ({ title }) => makeSitePageSlug(typeof title === 'string' ? title : ''),
      parse: makeSitePageSlug,
    },
  },
  defaultItem: newArticle,
  fields: [
    articleTitleField('Case study title'),
    { type: 'rich-text', name: 'body', label: 'Story content', isBody: true },
    publishingStatusField,
    articleAuthor,
    articleCategoryField('project'),
    { type: 'datetime', name: 'date', label: 'Case study date' },
    ...articleDetails,
    { type: 'boolean', name: 'featured', label: 'Show under Featured work' },
    articleSeoField('project'),
    storySectionsField('Case study story'),
  ],
};

const blogs: Collection = {
  name: 'blog',
  label: 'Blogs',
  path: 'src/content/blogs',
  format: 'md',
  ui: {
    router: ({ document }) => '/_cms/blog/' + document._sys.relativePath.replace(/\.md$/, ''),
    allowedActions: { createFolder: false, createNestedFolder: false },
    filename: {
      description: 'The post URL. For example, studio-notes opens at /blog/studio-notes/.',
      slugify: ({ title }) => makeSitePageSlug(typeof title === 'string' ? title : ''),
      parse: makeSitePageSlug,
    },
  },
  defaultItem: newArticle,
  fields: [
    articleTitleField('Blog title'),
    { type: 'rich-text', name: 'body', label: 'Content', isBody: true },
    publishingStatusField,
    articleAuthor,
    articleCategoryField('blog'),
    { type: 'datetime', name: 'date', label: 'Post date' },
    ...articleDetails,
    articleSeoField('blog'),
    storySectionsField('Blog post'),
  ],
};

export default defineConfig({
  branch: process.env.NEXT_PUBLIC_TINA_BRANCH || process.env.HEAD || 'main',
  clientId: process.env.NEXT_PUBLIC_TINA_CLIENT_ID,
  token: process.env.TINA_TOKEN,
  build: { publicFolder: '.tina-local', outputFolder: 'admin' },
  media: { tina: { publicFolder: 'public', mediaRoot: 'uploads' } },
  search: { tina: { indexerToken: process.env.TINA_SEARCH_TOKEN, stopwordLanguages: ['eng'] } },
  cmsCallback: (cms) => {
    refreshCloudPreview(cms);
    organizeAdminMenu(cms);
    installPreviewToolbar(cms);
    return cms;
  },
  formifyCallback: ({ formConfig, createForm }) => {
    if (typeof formConfig.id === 'string' && contentPath(formConfig.id) === settingsDocument) {
      const buttons = { reset: 'Reset', ...formConfig.buttons, save: 'Save settings' };
      return trackPreviewEdits(keepGroupDraft(withGlobalSettingsControls(createForm({ ...formConfig, buttons }))));
    }
    const label = pageGroupLabel(formConfig.id);
    if (!label) return trackPreviewEdits(createForm(formConfig));

    const storyPath = typeof formConfig.id === 'string' && /src\/content\/(?:projects|blogs)\//.test(formConfig.id.replaceAll('\\', '/'));
    let initialValues = storyPath && formConfig.initialValues?.sections == null
      ? { ...formConfig.initialValues, sections: defaultStorySections }
      : formConfig.initialValues;
    if (label === 'Header' && Array.isArray(initialValues?.sections)) {
      const sections = initialValues.sections.map((section: LayoutSection | null) =>
        section?._template === 'announcement' && section.messages == null && typeof section.text === 'string' && section.text.trim()
          ? { ...section, messages: [{ text: copyDefault(section.text) }], text: null }
          : section);
      initialValues = { ...initialValues, sections };
    }
    if (label === 'Template' && Array.isArray(initialValues?.sections)) {
      const sections = initialValues.sections.map((section: PageSection | null) => {
        if (section?._template === 'text' && section.blocks == null) {
          return { ...section, blocks: legacyTextBlocks(section), body: null, eyebrow: null, supportingText: null };
        }
        if (section?._template === 'marquee' && section.marqueeBlocks == null && section.marqueeItems != null) {
          return { ...section, marqueeBlocks: legacyMarqueeBlocks(section), marqueeItems: null };
        }
        return section;
      });
      initialValues = { ...initialValues, sections };
    }
    const save = label === 'Template' ? 'Save page' : `Save ${label.toLowerCase()}`;
    const buttons = { reset: 'Reset', ...formConfig.buttons, save };
    const documentPath = typeof formConfig.id === 'string' ? contentPath(formConfig.id) : undefined;
    const fields = documentPath?.startsWith('src/content/site-pages/') && !getPolicyDefinition(documentPath)
      ? formConfig.fields?.filter(({ name }: { name: string }) => name !== 'policy') : formConfig.fields;
    return trackPreviewEdits(keepGroupDraft(withPageControls(createForm({ ...formConfig, fields, label, initialValues, buttons }))));
  },
  schema: { collections: [homepage, pages, projects, blogs, headerCollection, footerCollection, settingsCollection] },
});
