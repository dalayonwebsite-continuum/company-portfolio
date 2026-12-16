import header from '../content/header/header.json';
import footer from '../content/footer/footer.json';
import type { SectionType } from './page-sections';
import type { RichCopy } from './rich-copy';
import type { SectionLayout } from './section-layout';
import type { SiteLinkInput } from './site-links';

export type HeaderRowColors = {
  background?: string | null;
  customBackground?: string | null;
  text?: string | null;
  customText?: string | null;
};

export type AnnouncementMessage = Pick<SiteLinkInput, 'href' | 'hidden'> & { text?: RichCopy };

export type FooterBlock = SectionType & {
  heading?: RichCopy;
  text?: RichCopy;
  hideLogo?: boolean | null;
  links?: ReadonlyArray<SiteLinkInput | null> | null;
  email?: string | null;
  label?: string | null;
  href?: string | null;
};

export type LayoutSection = SectionType & {
  heading?: RichCopy;
  text?: RichCopy;
  links?: ReadonlyArray<SiteLinkInput | null> | null;
  socialLinks?: ReadonlyArray<SiteLinkInput | null> | null;
  messages?: ReadonlyArray<AnnouncementMessage | null> | null;
  previewOnly?: boolean | null;
  blocks?: ReadonlyArray<FooterBlock | null> | null;
  spacing?: SectionLayout | null;
  rotation?: {
    display?: string | null;
    columns?: string | null;
    autoRotate?: boolean | null;
    interval?: string | null;
    hideArrows?: boolean | null;
  } | null;
  logo?: { position?: string | null } | null;
  menu?: { position?: string | null; row?: string | null; mobile?: string | null } | null;
  layout?: (SectionLayout & {
    headerWidth?: string | null;
    height?: string | null;
    sticky?: boolean | null;
    border?: string | null;
    rowDivider?: boolean | null;
    divider?: boolean | null;
    columns?: string | null;
    dividerStyle?: string | null;
  }) | null;
  colors?: (HeaderRowColors & { secondRow?: HeaderRowColors | null }) | null;
};

export type LayoutGroup = {
  sections?: ReadonlyArray<LayoutSection | null> | null;
};

export const headerGroup: LayoutGroup = header;
export const footerGroup: LayoutGroup = footer;
