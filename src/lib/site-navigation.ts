import { getProjects, projectPath } from './projects';
import { blogPostPath, getBlogPosts } from './blogs';
import { getSitePages, isPublishedSitePage } from './site-pages';
import { getAutomaticHeaderLinks, internalLinkPath, isExternalSiteLink, isSiteAnchor, type SiteLink, type SiteLinkList } from './site-links';

export async function getPublishedNavigation() {
  const [pages, projects, posts] = await Promise.all([getSitePages(), getProjects(), getBlogPosts()]);
  const publishedPages = pages.filter(({ id, data }) => isPublishedSitePage(id, data));
  const publishedPaths = new Set([
    '/',
    ...publishedPages.map(({ id }) => '/' + id + '/'),
    ...projects.filter(({ data }) => !data.draft).map(projectPath),
    ...posts.map(blogPostPath),
  ]);

  return { publishedPages, publishedPaths };
}

export function getVisibleLinks(links: SiteLinkList, publishedPaths?: ReadonlySet<string>) {
  return (links ?? []).filter((link): link is SiteLink => {
    if (link?.hidden || !link?.label?.trim() || !link.href?.trim()) return false;
    const href = link.href.trim();
    const path = internalLinkPath(href);
    return isSiteAnchor(href) || isExternalSiteLink(href) || (path !== undefined && publishedPaths?.has(path) === true);
  });
}

export async function getHeaderLinks(links: SiteLinkList) {
  const { publishedPages, publishedPaths } = await getPublishedNavigation();
  const header = getVisibleLinks(links, publishedPaths);
  const candidates = publishedPages
    .filter(({ data }) => data.showInNavigation)
    .map(({ id, data }) => ({ label: data.title, href: '/' + id + '/' }));

  return [...header, ...getAutomaticHeaderLinks(links, candidates)];
}
