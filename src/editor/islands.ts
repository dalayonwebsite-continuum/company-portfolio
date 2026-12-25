import type { QueryResult } from '@tinacms/astro/data';
import type { IslandRegistry } from '@tinacms/astro/experimental';
import type { SiteSettingsQuery } from '../../tina/__generated__/types';
import HomeSections from '../components/HomeSections.astro';
import SiteHeader from '../components/SiteHeader.astro';
import SiteFooter from '../components/SiteFooter.astro';
import EditorArticle from './EditorArticle.astro';
import SettingsBody from './SettingsBody.astro';
import { getPagePreview, getSiteSettings, type PagePreviewData } from './data';

function getScopedPage(_request: Request, params: URLSearchParams) {
  const document = params.get('document');
  const relativePath = params.get('relativePath');
  const group = params.get('group');
  if ((document !== 'page' && document !== 'sitePage' && document !== 'project' && document !== 'blog') ||
    !relativePath || (group !== 'template' && group !== 'header' && group !== 'footer')) {
    throw new Error('Invalid editor page scope');
  }
  return getPagePreview({ document, relativePath, group });
}

const pageResult = (result: unknown) => result as Awaited<ReturnType<typeof getPagePreview>>;
const pageData = (result: unknown): PagePreviewData => pageResult(result).data;
const pageSettings = (result: unknown) => pageResult(result).settings;

export const islands = {
  home: {
    fetch: getScopedPage,
    component: HomeSections,
    wrapper: { tag: 'main' },
    propsFromData: (result) => ({ data: pageData(result).page, settings: pageSettings(result), breadcrumbLabel: 'Homepage', preview: true }),
  },
  'header-group': {
    fetch: getScopedPage,
    component: SiteHeader,
    wrapper: { tag: 'div' },
    propsFromData: (result) => ({
      group: pageData(result).headerGroup,
      settings: pageSettings(result),
      preview: true,
    }),
  },
  'footer-group': {
    fetch: getScopedPage,
    component: SiteFooter,
    wrapper: { tag: 'div' },
    propsFromData: (result) => ({
      group: pageData(result).footerGroup,
      settings: pageSettings(result),
      preview: true,
    }),
  },
  'site-settings': {
    fetch: () => getSiteSettings(),
    component: SettingsBody,
    wrapper: { tag: 'div' },
    propsFromData: (result) => ({ settings: (result as QueryResult<SiteSettingsQuery>).data.siteSettings }),
  },
  'site-page': {
    fetch: getScopedPage,
    component: HomeSections,
    wrapper: { tag: 'main' },
    propsFromData: (result) => ({ data: pageData(result).sitePage, settings: pageSettings(result), showTitle: true, preview: true,
      showServiceFinder: pageData(result).sitePage._sys?.relativePath === 'services.json' }),
  },
  project: {
    fetch: getScopedPage,
    component: EditorArticle,
    wrapper: { tag: 'main' },
    propsFromData: (result) => ({
      entry: pageData(result).project,
      settings: pageSettings(result),
      kind: 'project' as const,
    }),
  },
  blog: {
    fetch: getScopedPage,
    component: EditorArticle,
    wrapper: { tag: 'main' },
    propsFromData: (result) => ({
      entry: pageData(result).blog,
      settings: pageSettings(result),
      kind: 'blog' as const,
    }),
  },
} satisfies IslandRegistry;
