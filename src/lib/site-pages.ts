import { getCollection } from 'astro:content';
import { getPolicyDefinition, getPolicyReviewIssues, isPolicyReady, policyDefinitions } from './policies';
import { siteSettings } from './site-settings';

export function isPublishedSitePage(id: string, data: unknown) {
  if (getPolicyDefinition(id)) return isPolicyReady(data, siteSettings.legal, id);
  return (data as { draft?: boolean }).draft === false;
}

export async function getSitePages() {
  const pages = await getCollection('sitePages');
  if (import.meta.env.DEV) return pages;
  for (const policy of policyDefinitions) {
    const page = pages.find(({ id }) => id === policy.id);
    if (!page) throw new Error('Missing required policy document: ' + policy.documentPath);
    if (page.data.draft === false) {
      const issues = getPolicyReviewIssues(page.data, siteSettings.legal, policy.id);
      if (issues.length) throw new Error(policy.label + ' is marked ready but requires review: ' + issues.join(' '));
    }
  }
  return pages.filter(({ id, data }) => isPublishedSitePage(id, data));
}
