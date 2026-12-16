import { requestWithMetadata } from '@tinacms/astro/data';
import client from '../../tina/__generated__/client';
import { articleDirectories, type ArticleCollection } from '../lib/editor-pages';
import {
  BlogPartsFragmentDoc, FooterGroupPartsFragmentDoc, HeaderGroupPartsFragmentDoc, PagePartsFragmentDoc,
  ProjectPartsFragmentDoc, SitePagePartsFragmentDoc, SiteSettingsPartsFragmentDoc,
  type BlogQuery, type FooterGroupQuery, type HeaderGroupQuery, type PageQuery, type ProjectQuery, type SitePageQuery,
  type SiteSettingsQuery,
} from '../../tina/__generated__/types';
import { siteSettings, type SiteSettings } from '../lib/site-settings';

const primaryForm = { priority: 'primary' } as const;

type TemplateDocuments = PageQuery & SitePageQuery & ProjectQuery & BlogQuery;
type TemplateDocument = keyof TemplateDocuments;
export type PreviewGroup = 'template' | 'header' | 'footer';
export type PagePreviewScope<T extends TemplateDocument = TemplateDocument> = {
  document: T;
  relativePath: string;
  group: PreviewGroup;
};
export type PagePreviewData<T extends TemplateDocument = TemplateDocument> = Pick<TemplateDocuments, T> & HeaderGroupQuery & FooterGroupQuery;

const fragments = {
  page: { name: 'PageParts', source: PagePartsFragmentDoc },
  sitePage: { name: 'SitePageParts', source: SitePagePartsFragmentDoc },
  project: { name: 'ProjectParts', source: ProjectPartsFragmentDoc },
  blog: { name: 'BlogParts', source: BlogPartsFragmentDoc },
};

function documentField(field: string, path: string, fragment: string) {
  return `${field}(relativePath: ${path}) {
    ... on Document { id _sys { filename basename hasReferences breadcrumbs path relativePath extension } }
    ...${fragment}
  }`;
}

export async function getPagePreview<T extends TemplateDocument>({ document, relativePath, group }: PagePreviewScope<T>) {
  const fragment = fragments[document];
  const fields = {
    template: documentField(document, '$relativePath', fragment.name),
    header: documentField('headerGroup', '"header.json"', 'HeaderGroupParts'),
    footer: documentField('footerGroup', '"footer.json"', 'FooterGroupParts'),
  };
  // Tina opens the first document in a query. A single payload registers all three forms together.
  const order: PreviewGroup[] = [group, ...(['template', 'header', 'footer'] as const).filter((item) => item !== group)];
  const documents = order.map((item) => fields[item]).join('\n');
  const queryStart = 'query EditorPage($relativePath: String!) { ' + documents;
  const fragmentsSource = `\n${fragment.source}\n${HeaderGroupPartsFragmentDoc}\n${FooterGroupPartsFragmentDoc}`;
  const query = queryStart + ' }' + fragmentsSource;
  const variables = { relativePath };
  let settings: SiteSettings = siteSettings;
  const result = await requestWithMetadata<PagePreviewData<T>>((async () => {
    if (!import.meta.env.PROD) {
      const { data } = await client.request<PagePreviewData<T>>({ query, variables }, {});
      return { data, query, variables };
    }
    // Fetch saved site settings alongside the three editable documents. Keep settings
    // out of the Tina form query so this screen still registers only those forms.
    const previewQuery = queryStart + ' siteSettings(relativePath: "site.json") { ...SiteSettingsParts } }' +
      fragmentsSource + `\n${SiteSettingsPartsFragmentDoc}`;
    const { data } = await client.request<PagePreviewData<T> & Partial<SiteSettingsQuery>>(
      { query: previewQuery, variables }, {},
    );
    settings = data.siteSettings ?? siteSettings;
    delete data.siteSettings;
    return { data, query, variables };
  })(), primaryForm);
  return { ...result, settings };
}

export const getSiteSettings = () =>
  requestWithMetadata(client.queries.siteSettings({ relativePath: 'site.json' }), primaryForm);

export async function getSavedArticle(kind: ArticleCollection, relativePath: string) {
  try {
    if (kind === 'project') return (await client.queries.project({ relativePath })).data.project;
    return (await client.queries.blog({ relativePath })).data.blog;
  } catch (error) {
    if (error instanceof Error && error.message.includes('Unable to find record ' + articleDirectories[kind] + relativePath)) {
      return undefined;
    }
    throw error;
  }
}

export type EditorProjectData = TemplateDocuments['project'];
export type EditorBlogData = TemplateDocuments['blog'];
