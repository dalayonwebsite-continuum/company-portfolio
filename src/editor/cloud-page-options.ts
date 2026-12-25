import client from '../../tina/__generated__/client';
import { visibleArticleCategory } from '../lib/article-categories';
import { homeDocument, publishedPath, templatePreviewPath, type EditorialCollection, type EditorPage } from '../lib/editor-pages';
import { getPublishedAnchors, hasTemplateContent } from '../lib/publish-readiness';
import { getPolicyDefinition, getPolicyLegalIssues, getPolicyReviewIssues, isPolicyReady } from '../lib/policies';
import { getSiteSettings } from './data';

type CloudDocument = {
  title: string;
  draft?: boolean | null;
  hideTitle?: boolean | null;
  showInNavigation?: boolean | null;
  author?: string | null;
  category?: string | null;
  date?: string | null;
  featured?: boolean | null;
  _values?: unknown;
  _sys: { path: string; relativePath: string };
};

type Connection = { edges: { node: CloudDocument | null }[]; pageInfo: { hasNextPage: boolean; endCursor: string } };
const fields = { sitePage: 'showInNavigation _values', project: 'category author date featured', blog: 'category author date' };

async function readDocuments(collection: EditorialCollection, anchors: boolean) {
  const connection = `${collection}Connection`;
  const query = `query EditorDocuments($cursor: String) {
    ${connection}(first: 100, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      edges { node { title draft hideTitle ${fields[collection]} ${anchors && collection !== 'sitePage' ? '_values' : ''} _sys { path relativePath } } }
    }
  }`;
  const documents: CloudDocument[] = [];
  let cursor: string | undefined;
  do {
    const { data } = await client.request<Record<string, Connection>>({ query, variables: { cursor } }, {});
    const { edges, pageInfo } = data[connection];
    for (const { node } of edges) if (node) documents.push(node);
    cursor = pageInfo.hasNextPage && pageInfo.endCursor !== cursor ? pageInfo.endCursor : undefined;
  } while (cursor);
  return documents;
}

export async function getCloudPageOptions(collection: EditorialCollection | null, categoryOptions: boolean) {
  const names: EditorialCollection[] = categoryOptions ? ['project', 'blog'] : collection ? [collection] : ['sitePage', 'project', 'blog'];
  const anchors = !categoryOptions && !collection;
  const [groups, { data: { siteSettings } }, homepage] = await Promise.all([
    Promise.all(names.map(async (name) => ({ name, documents: await readDocuments(name, anchors) }))), getSiteSettings(),
    anchors ? client.request<{ page: { _values: unknown } }>({ query: 'query HomeAnchors { page(relativePath: "home.json") { _values } }' }, {}) : undefined,
  ]);
  if (categoryOptions) return {
    categories: Object.fromEntries(groups.map(({ name, documents }) => [name, documents.map(({ category }) => category)])),
    removed: siteSettings.removedArticleCategories,
  };

  const policyDocument = (entry: CloudDocument) => ({
    ...(entry._values && typeof entry._values === 'object' ? entry._values : {}),
    draft: entry.draft,
  });
  const isPublished = (entry: CloudDocument) => getPolicyDefinition(entry._sys.path)
    ? isPolicyReady(policyDocument(entry), siteSettings.legal, entry._sys.path)
    : entry.draft === false;
  const publishedPaths = new Set(['/', ...groups.flatMap(({ name, documents }) => documents
    .filter(isPublished).map((entry) => publishedPath(name, entry._sys.relativePath)))]);
  const documents = groups.flatMap(({ name, documents }): EditorPage[] => documents.flatMap((entry) => {
    const path = entry._sys.path;
    const url = templatePreviewPath(path);
    return url ? [{ name: entry.title, path, url, hideTitle: entry.hideTitle,
      publishedUrl: isPublished(entry) ? publishedPath(name, entry._sys.relativePath) : undefined,
      ...(getPolicyDefinition(path) && {
        policyLegalIssues: getPolicyLegalIssues(siteSettings.legal, path),
        policyReviewIssues: getPolicyReviewIssues(policyDocument(entry), siteSettings.legal, path),
      }),
      showInNavigation: entry.showInNavigation ?? undefined,
      hasContent: name === 'sitePage' ? hasTemplateContent(entry._values) : undefined,
      anchors: anchors && entry._values ? getPublishedAnchors(entry._values, publishedPath(name, entry._sys.relativePath), publishedPaths) : undefined,
      author: entry.author, date: entry.date ?? undefined,
      featured: entry.featured === true,
      category: name === 'sitePage' ? undefined : visibleArticleCategory(entry.category, siteSettings.removedArticleCategories?.[name]),
    }] : [];
  }));
  return collection ? documents : [{ name: 'Home', path: homeDocument, url: '/_cms/home', publishedUrl: '/',
    anchors: homepage?.data.page._values ? getPublishedAnchors(homepage.data.page._values, '/', publishedPaths) : undefined }, ...documents];
}
