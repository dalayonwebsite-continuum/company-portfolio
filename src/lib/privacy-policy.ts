import { getEntry } from 'astro:content';
import { isPolicyReady, policyDefinitions } from './policies';
import { siteSettings } from './site-settings';

export const privacyPolicyPath = '/privacy-policy/';

export async function getPolicyLinks(review = false) {
  const links = await Promise.all(policyDefinitions.map(async (policy) => {
    const page = await getEntry('sitePages', policy.id);
    if (!page) return undefined;
    if (isPolicyReady(page.data, siteSettings.legal, policy.id)) {
      return { id: policy.id, href: policy.path, label: policy.label, draft: false };
    }
    if (review) return { id: policy.id, href: policy.previewPath + '?standalone', label: policy.label + ' (draft)', draft: true };
    return undefined;
  }));
  return links.filter((link) => link !== undefined);
}

export async function getPrivacyPolicyLink(review = false) {
  return (await getPolicyLinks(review)).find((link) => link.id === 'privacy-policy');
}
