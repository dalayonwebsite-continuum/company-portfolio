import { isExternalSiteLink, type SiteLink, type SiteLinkList } from './site-links';

export type SocialProfileEntry = SiteLink | { label: string; href: null };

const platforms = [
  ['behance.net', 'Behance'],
  ['dribbble.com', 'Dribbble'],
  ['facebook.com', 'Facebook'],
  ['instagram.com', 'Instagram'],
  ['linkedin.com', 'LinkedIn'],
  ['pinterest.com', 'Pinterest'],
  ['threads.com', 'Threads'],
  ['threads.net', 'Threads'],
  ['tiktok.com', 'TikTok'],
  ['twitter.com', 'X'],
  ['x.com', 'X'],
  ['youtube.com', 'YouTube'],
] as const;

export function getSocialProfileUrl(value: unknown) {
  const href = typeof value === 'string' ? value.trim() : '';
  if (!isExternalSiteLink(href) || !/^https:\/\/[^/]/i.test(href)) return undefined;
  const url = new URL(href);
  return url.username || url.password ? undefined : url;
}

export function getSocialProfileLabel(profile: { label?: unknown; href?: unknown }, url = getSocialProfileUrl(profile.href)) {
  const label = typeof profile.label === 'string' ? profile.label.trim() : '';
  if (label || !url) return label;
  const host = url.hostname;
  return platforms.find(([domain]) => host === domain || host.endsWith('.' + domain))?.[1] ?? '';
}

export function isSocialProfilePlaceholder(value: unknown) {
  return typeof value === 'string' && value.trim() === '#';
}

export function getSocialProfileEntries(profiles: SiteLinkList, preview: boolean): SocialProfileEntry[] {
  return (profiles ?? []).flatMap((profile): SocialProfileEntry[] => {
    if (!profile || profile.hidden) return [];
    if (preview && isSocialProfilePlaceholder(profile.href)) {
      return [{ ...profile, href: null, label: profile.label?.trim() || 'Social profile' }];
    }
    const url = getSocialProfileUrl(profile.href);
    if (!url) return [];
    const label = getSocialProfileLabel(profile, url);
    return label ? [{ ...profile, label, href: url.href }] : [];
  });
}

export function isSocialProfileList(field: string, template: unknown) {
  return field === 'socialLinks' || (field === 'links' && template === 'social');
}
