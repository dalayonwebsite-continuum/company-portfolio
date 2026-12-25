import { getEntry } from 'astro:content';

export const privacyPolicyPath = '/privacy-policy/';

export async function getPrivacyPolicyLink(review = false) {
  const privacy = await getEntry('sitePages', 'privacy-policy');
  if (!privacy) return undefined;
  if (!privacy.data.draft) return { href: privacyPolicyPath, label: 'Privacy Policy', draft: false };
  if (review) return { href: '/_cms/pages/privacy-policy?standalone', label: 'Privacy Policy (draft)', draft: true };
  return undefined;
}
