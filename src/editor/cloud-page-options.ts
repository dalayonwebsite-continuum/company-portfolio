import client from '../../tina/__generated__/client';
import { visibleArticleCategory } from '../lib/article-categories';
import { homeDocument, publishedPath, templatePreviewPath, type EditorialCollection, type EditorPage } from '../lib/editor-pages';
import { hasTemplateContent } from '../lib/publish-readiness';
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

async function readDocuments(collection: EditorialCollection) {
  const connection = `${collection}Connection`;
  const query = `query EditorDocuments($cursor: String) {
    ${connection}(first: 100, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      edges { node { title draft hideTitle ${fields[collection]} _sys { path relativePath } } }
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
  const [groups, { data: { siteSettings } }] = await Promise.all([
    Promise.all(names.map(async (name) => ({ name, documents: await readDocuments(name) }))), getSiteSettings(),
  ]);
  if (categoryOptions) return {
    categories: Object.fromEntries(groups.map(({ name, documents }) => [name, documents.map(({ category }) => category)])),
    removed: siteSettings.removedArticleCategories,
  };

  const documents = groups.flatMap(({ name, documents }): EditorPage[] => documents.flatMap((entry) => {
    const path = entry._sys.path;
    const url = templatePreviewPath(path);
    return url ? [{ name: entry.title, path, url, hideTitle: entry.hideTitle,
      publishedUrl: entry.draft === false ? publishedPath(name, entry._sys.relativePath) : undefined,
      showInNavigation: entry.showInNavigation ?? undefined,
      hasContent: name === 'sitePage' ? hasTemplateContent(entry._values) : undefined,
      author: entry.author, date: entry.date ?? undefined,
      featured: entry.featured === true,
      category: name === 'sitePage' ? undefined : visibleArticleCategory(entry.category, siteSettings.removedArticleCategories?.[name]),
    }] : [];
  }));
  return collection ? documents : [{ name: 'Home', path: homeDocument, url: '/_cms/home', publishedUrl: '/' }, ...documents];
}
