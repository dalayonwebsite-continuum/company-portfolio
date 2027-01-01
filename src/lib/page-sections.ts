import type { EyebrowStyle, SectionLayout } from './section-layout';
import type { SectionPhotoData } from './section-media';
import type { SectionVideo } from './video-media';
import { copyText, type RichCopy } from './rich-copy';

export type SectionType = {
  _template?: string | null;
  __typename?: string | null;
  hidden?: boolean | null;
};

type MediaOverlay = {
  mode?: string | null;
  color?: string | null;
  opacity?: number | null;
  direction?: string | null;
};

export type SlideshowSlide = SectionPhotoData & {
  heading?: RichCopy;
  text?: RichCopy;
  buttonLabel?: string | null;
  buttonStyle?: string | null;
  href?: string | null;
  linkSlide?: boolean | null;
  typography?: Pick<SectionLayout, 'headingSize' | 'mobileHeadingSize' | 'textSize' | 'mobileTextSize'
    | 'buttonTextSize' | 'mobileButtonTextSize'> | null;
  colors?: {
    heading?: string | null;
    text?: string | null;
    buttonBackground?: string | null;
    buttonText?: string | null;
    buttonBorder?: string | null;
    buttonHoverBackground?: string | null;
    buttonHoverText?: string | null;
    buttonHoverBorder?: string | null;
  } | null;
  position?: { horizontal?: string | null; vertical?: string | null } | null;
  overlay?: MediaOverlay | null;
};

export type RichTextBlock = SectionType & {
  heading?: RichCopy;
  text?: RichCopy;
  eyebrowStyle?: EyebrowStyle | null;
  label?: string | null;
  href?: string | null;
  buttonStyle?: string | null;
  layout?: SectionLayout | null;
};

export type ContentCard = SectionPhotoData & {
  heading?: RichCopy;
  body?: RichCopy;
  buttonLabel?: string | null;
  primaryHref?: string | null;
  buttonStyle?: string | null;
};

export const processIconOptions = {
  none: 'None', discover: 'Discover (lightbulb)', plan: 'Plan (checklist)', design: 'Design (browser)',
  test: 'Test (checkmark)', launch: 'Launch (rocket)', continue: 'Continue (growth)',
} as const;
export type ProcessIcon = keyof typeof processIconOptions;

export type MulticolumnCard = ContentCard & {
  eyebrow?: RichCopy;
  showIconPlaceholder?: boolean | null;
  iconImage?: string | null;
  iconAlt?: string | null;
  iconDecorative?: boolean | null;
  processIcon?: string | null;
  highlights?: ReadonlyArray<{ text?: string | null; icon?: string | null; hidden?: boolean | null } | null> | null;
  appearance?: (MulticolumnCardAppearance & {
    buttonBackground?: string | null;
    buttonText?: string | null;
    buttonBorder?: string | null;
    accentColor?: string | null;
  }) | null;
  layout?: (SectionLayout & {
    alignment?: string | null;
    mobileAlignment?: string | null;
    imageRatio?: string | null;
    columnContentGap?: number | null;
  }) | null;
};

export const multicolumnCardAppearanceMax = 100;

export type MulticolumnCardAppearance = {
  padding?: number | null;
  cornerRadius?: number | null;
  background?: string | null;
  customBackground?: string | null;
  customText?: string | null;
  border?: string | null;
  customBorder?: string | null;
};

export type MultirowCard = ContentCard & {
  eyebrow?: RichCopy;
  supportingText?: RichCopy;
  imageRatio?: string | null;
  layout?: (SectionLayout & {
    imagePosition?: string | null;
    mobileImagePosition?: string | null;
    alignment?: string | null;
    mobileAlignment?: string | null;
    verticalPosition?: string | null;
  }) | null;
};

export type Principle = {
  heading?: RichCopy;
  body?: RichCopy;
  hidden?: boolean | null;
};

export type ImpactMetric = {
  value?: string | null;
  label?: string | null;
  previewOnly?: boolean | null;
  hidden?: boolean | null;
};

export function isImpactMetricValueReady(value: unknown) {
  const text = copyText(value);
  return /\d/.test(text) && !/\b(?:xx+|tbd|tbc|placeholder|pending)\b/i.test(text);
}

export type MarqueeBlock = SectionType & SectionPhotoData & {
  text?: RichCopy;
  icon?: string | null;
  primaryHref?: string | null;
  color?: string | null;
  size?: number | null;
  mobileSize?: number | null;
  length?: number | null;
  thickness?: number | null;
  rounded?: boolean | null;
  layout?: SectionLayout | null;
};

export type PageSection = SectionType & SectionPhotoData & {
  bookingUrl?: string | null;
  marqueeBlocks?: ReadonlyArray<MarqueeBlock | null> | null;
  marqueeItems?: ReadonlyArray<(SectionPhotoData & { text?: RichCopy }) | null> | null;
  questions?: ReadonlyArray<{ question?: string | null; answer?: RichCopy; hidden?: boolean | null } | null> | null;
  columns?: ReadonlyArray<MulticolumnCard | null> | null;
  reviewContent?: {
    enabled?: boolean | null;
    heading?: RichCopy;
    body?: RichCopy;
    columns?: ReadonlyArray<MulticolumnCard | null> | null;
  } | null;
  cardAppearance?: MulticolumnCardAppearance | null;
  rows?: ReadonlyArray<MultirowCard | null> | null;
  principles?: ReadonlyArray<Principle | null> | null;
  metrics?: ReadonlyArray<ImpactMetric | null> | null;
  mapPreviewOnly?: boolean | null;
  mapDecorative?: boolean | null;
  video?: SectionVideo | null;
  videoCaption?: { text?: RichCopy; buttonLabel?: string | null; primaryHref?: string | null; buttonStyle?: string | null } | null;
  signup?: {
    placeholder?: string | null;
    widthDesktop?: number | null;
    widthMobile?: number | null;
    borderStyle?: string | null;
    borderWidth?: number | null;
    cornerRadius?: number | null;
    fieldBackground?: string | null;
    fieldText?: string | null;
    fieldBorder?: string | null;
    buttonDisplay?: string | null;
    integratedButton?: boolean | null;
  } | null;
  imageRatio?: string | null;
  blocks?: ReadonlyArray<RichTextBlock | null> | null;
  blogCategoryFilter?: string | null;
  projectCategoryFilter?: string | null;
  blogCard?: {
    imageRatio?: string | null;
    alignment?: string | null;
    showImage?: boolean | null;
    showDate?: boolean | null;
    showAuthor?: boolean | null;
    showSummary?: boolean | null;
  } | null;
  heading?: RichCopy;
  body?: RichCopy;
  eyebrow?: RichCopy;
  eyebrowStyle?: EyebrowStyle | null;
  supportingText?: RichCopy;
  reviewPreviewOnly?: boolean | null;
  layout?: (SectionLayout & {
    presentation?: string | null;
    italicHeadingFont?: string | null;
    frame?: string | null;
    imagePosition?: string | null;
    mobileImagePosition?: string | null;
    direction?: string | null;
    fullWidthButtonsMobile?: boolean | null;
    alignment?: string | null;
    mobileAlignment?: string | null;
    minimumHeight?: string | null;
    horizontalPosition?: string | null;
    verticalPosition?: string | null;
    slideHeight?: string | null;
    contentPosition?: string | null;
    projectLayout?: string | null;
    desktopColumns?: string | null;
    laptopColumns?: string | null;
    tabletColumns?: string | null;
    mobileColumns?: string | null;
    projectLimit?: number | null;
    galleryLayout?: string | null;
    galleryDesktopColumns?: number | null;
    galleryMobileColumns?: string | null;
    galleryColumnGap?: number | null;
    galleryImageRatio?: string | null;
    galleryIcon?: string | null;
    galleryIconShape?: string | null;
    blogLayout?: string | null;
    blogMobileCarousel?: boolean | null;
    blogMobileCardSize?: string | null;
    blogColumnGap?: number | null;
    blogRowGap?: number | null;
    blogCarouselIcon?: string | null;
    blogCarouselIconShape?: string | null;
    rowOrder?: string | null;
    rowMobileOrder?: string | null;
    rowImageWidth?: string | null;
    rowImageRatio?: string | null;
    rowAlignment?: string | null;
    mobileRowAlignment?: string | null;
    rowVerticalAlignment?: string | null;
    rowGap?: number | null;
    rowMediaGap?: number | null;
    showRowHeading?: boolean | null;
    newsletterLayout?: string | null;
    newsletterAlignment?: string | null;
    mobileNewsletterAlignment?: string | null;
    newsletterGap?: number | null;
    marqueeDirection?: string | null;
    marqueeSpeed?: string | null;
    marqueeGap?: number | null;
    showMarqueeHeading?: boolean | null;
    openFirstQuestion?: boolean | null;
    showQuestionBorders?: boolean | null;
    showColumnHeading?: boolean | null;
    columnAppearance?: string | null;
    columnAlignment?: string | null;
    mobileColumnAlignment?: string | null;
    columnVerticalAlignment?: string | null;
    columnGap?: number | null;
    columnRowGap?: number | null;
    metricValueSize?: number | null;
    mobileMetricValueSize?: number | null;
  }) | null;
  buttonLabel?: string | null;
  primaryHref?: string | null;
  buttonStyle?: string | null;
  buttons?: { secondaryLabel?: string | null; secondaryHref?: string | null; secondaryStyle?: string | null } | null;
  media?: (SectionPhotoData & { ratio?: string | null }) | null;
  secondaryMedia?: (SectionPhotoData & { showPlaceholder?: boolean | null }) | null;
  partnerStrip?: SectionPhotoData | null;
  colors?: {
    background?: string | null;
    text?: string | null;
    customBackground?: string | null;
    customText?: string | null;
    emphasis?: string | null;
    metricValueColor?: string | null;
    customGradientColor?: string | null;
    primaryButton?: string | null;
    pillBackground?: string | null;
    customPillBackground?: string | null;
    pillBorder?: string | null;
    customPillBorder?: string | null;
    overlay?: MediaOverlay | null;
  } | null;
  photos?: ReadonlyArray<SectionPhotoData | null> | null;
  slides?: ReadonlyArray<SlideshowSlide | null> | null;
  playback?: {
    navigation?: string | null;
    controlsPosition?: string | null;
    arrowVisibility?: string | null;
    draggable?: boolean | null;
    loop?: boolean | null;
    autoRotate?: boolean | null;
    hidePlayPause?: boolean | null;
    interval?: string | null;
  } | null;
  email?: string | null;
  form?: {
    showPhone?: boolean | null;
    width?: string | null;
    submitLabel?: string | null;
    submitStyle?: string | null;
  } | null;
};

export type PageTemplate = {
  title?: string;
  hideTitle?: boolean | null;
  sections?: ReadonlyArray<PageSection | null> | null;
};

export const defaultStorySections = [{ _template: 'story' }];

export function isFeaturedProjectLimit(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function getHeroImagePosition(value?: string | null) {
  return value || 'banner';
}

export function legacyTextBlocks(section: PageSection): RichTextBlock[] {
  const blocks: RichTextBlock[] = [
    { _template: 'eyebrow', text: section.eyebrow },
    { _template: 'heading', heading: section.heading },
    { _template: 'text', text: section.body },
    { _template: 'text', text: section.supportingText },
  ];
  return blocks.filter((block) => copyText(block.heading ?? block.text));
}

export function legacyMarqueeBlocks(section: PageSection): MarqueeBlock[] {
  const blocks: MarqueeBlock[] = [];
  for (const item of section.marqueeItems ?? []) {
    if (!item) continue;
    if (item.image) blocks.push({ _template: 'icon', image: item.image, alt: item.alt, hidden: item.hidden, size: 64 });
    if (copyText(item.text)) blocks.push({ _template: 'text', text: item.text, hidden: item.hidden });
  }
  return blocks;
}

export function getSectionType(section: SectionType) {
  return section._template ?? section.__typename?.match(/Sections([A-Z].*)$/)?.[1].toLowerCase();
}
