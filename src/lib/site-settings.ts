import settings from '../content/settings/site.json';
import type { RemovedArticleCategories } from './article-categories';
import type { SeoDefaults } from './seo';
import type { SiteAppearance } from './site-theme';

type SiteBrand = {
  siteName?: string | null;
  logo?: string | null;
  logoHeightDesktop?: number | null;
  logoHeightMobile?: number | null;
  favicon?: string | null;
};

export type PolicyLegalSettings = {
  companyName?: string | null;
  registeredAddress?: string | null;
  privacyContact?: string | null;
  legalContact?: string | null;
  jurisdiction?: string | null;
};

export type SiteSettings = SiteAppearance & {
  brand?: SiteBrand | null;
  seo?: SeoDefaults | null;
  legal?: PolicyLegalSettings | null;
  theme?: { defaultMode?: string | null; showToggle?: boolean | null } | null;
  breadcrumbs?: { show?: boolean | null; position?: string | null } | null;
  navigation?: { inquiryEmail?: string | null } | null;
  removedArticleCategories?: RemovedArticleCategories | null;
};

export const siteSettings: SiteSettings = settings;

export function getSiteName(settings: SiteSettings) {
  return settings.brand?.siteName?.trim() || 'DALAYON';
}

export function getThemeSettings(settings: SiteSettings): { defaultMode: 'light' | 'dark'; showToggle: boolean } {
  return {
    defaultMode: settings.theme?.defaultMode === 'dark' ? 'dark' : 'light',
    showToggle: settings.theme?.showToggle !== false,
  };
}

export function getBreadcrumbPosition(settings: SiteSettings): 'belowHeader' | 'aboveBanner' {
  return settings.breadcrumbs?.position === 'aboveBanner' ? 'aboveBanner' : 'belowHeader';
}
