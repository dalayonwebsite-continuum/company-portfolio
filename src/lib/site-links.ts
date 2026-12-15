export type SiteLink = { label: string; href: string };

export type SiteLinkInput = { label?: string | null; href?: string | null; hidden?: boolean | null };
export type SiteLinkList = ReadonlyArray<SiteLinkInput | null> | null | undefined;

export function isExternalSiteLink(href: string) {
  return /^https:\/\//i.test(href) && !/[\s\\]/.test(href) && URL.canParse(href);
}

export function isInternalSiteLink(href: string) {
  return href.startsWith('/') && !href.startsWith('//') && !/[\s\\]/.test(href);
}

export function isSiteAnchor(href: string) {
  return href.startsWith('#') && !/[\s\\]/.test(href);
}

export function isSiteLink(href: string) {
  return isSiteAnchor(href) || isInternalSiteLink(href) || isExternalSiteLink(href);
}

export function internalLinkPath(href: string) {
  if (!isInternalSiteLink(href)) return undefined;
  const path = new URL(href, 'https://example.invalid').pathname;
  return path.endsWith('/') ? path : path + '/';
}

export function getAutomaticHeaderLinks(links: SiteLinkList, candidates: readonly SiteLink[]) {
  const savedPaths = new Set((links ?? []).map((link) => {
    if (!link?.label?.trim() || !link.href?.trim()) return undefined;
    return internalLinkPath(link.href.trim());
  }));

  return candidates.filter(({ href }) => !savedPaths.has(href))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function isInquiryEmail(value: string) {
  return /^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(value);
}
