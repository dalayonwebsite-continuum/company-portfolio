import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { buttonStyles } from './lib/button-style';
import { galleryImageRatios, galleryLayouts } from './lib/gallery-layout';
import { multicolumnCardAppearanceMax, processIconOptions, type ProcessIcon } from './lib/page-sections';
import { eyebrowFontSizeRange } from './lib/section-layout';
import { isSitePageSlug } from './lib/site-page-slug';

const buttonStyle = z.enum(buttonStyles).nullish();

const photo = z.object({
  image: z.string().nullish(),
  alt: z.string().nullish(),
  caption: z.string().nullish(),
  hidden: z.boolean().nullish(),
});

const mediaOverlay = z.object({
  mode: z.enum(['off', 'solid', 'gradient']).nullish(),
  color: z.string().nullish(),
  opacity: z.number().nullish(),
  direction: z.enum(['up', 'down']).nullish(),
});

const sectionColors = z.object({
  background: z.string().nullish(),
  text: z.string().nullish(),
  customBackground: z.string().nullish(),
  customText: z.string().nullish(),
  emphasis: z.string().nullish(),
  customGradientColor: z.string().nullish(),
  primaryButton: z.string().nullish(),
  overlay: mediaOverlay.nullish(),
});

const horizontalAlignment = z.enum(['default', 'left', 'center', 'right']).nullish();

const sectionTypography = z.object({
  headingSize: z.string().nullish(),
  mobileHeadingSize: z.string().nullish(),
  textSize: z.string().nullish(),
  mobileTextSize: z.string().nullish(),
  buttonTextSize: z.string().nullish(),
  mobileButtonTextSize: z.string().nullish(),
});

const sectionLayout = sectionTypography.extend({
  textAlignment: horizontalAlignment,
  mobileTextAlignment: horizontalAlignment,
  sectionWidth: z.string().nullish(),
  topSpacing: z.string().nullish(),
  bottomSpacing: z.string().nullish(),
  topSpacingPixels: z.number().nullish(),
  bottomSpacingPixels: z.number().nullish(),
  mobileTopSpacing: z.string().nullish(),
  mobileBottomSpacing: z.string().nullish(),
  mobileTopSpacingPixels: z.number().nullish(),
  mobileBottomSpacingPixels: z.number().nullish(),
  marginTop: z.number().nullish(),
  marginBottom: z.number().nullish(),
  mobileMarginTop: z.number().nullish(),
  mobileMarginBottom: z.number().nullish(),
  contentGap: z.string().nullish(),
  mediaWidth: z.string().nullish(),
  italicHeadingFont: z.string().nullish(),
  frame: z.enum(['default', 'inset', 'panel']).nullish(),
  imagePosition: z.enum(['stacked', 'left', 'right', 'banner', 'editorial']).nullish(),
  alignment: z.enum(['left', 'center']).nullish(),
  minimumHeight: z.enum(['auto', 'adapt', 'short', 'medium', 'tall', 'full']).nullish(),
  horizontalPosition: z.enum(['left', 'center', 'right']).nullish(),
  verticalPosition: z.enum(['top', 'center', 'bottom']).nullish(),
  galleryLayout: z.enum(Object.keys(galleryLayouts) as (keyof typeof galleryLayouts)[]).nullish(),
  galleryDesktopColumns: z.number().int().min(1).max(8).nullish(),
  galleryMobileColumns: z.enum(['1', '2']).nullish(),
  galleryColumnGap: z.number().min(0).max(100).nullish(),
  galleryImageRatio: z.enum(Object.keys(galleryImageRatios) as (keyof typeof galleryImageRatios)[]).nullish(),
  galleryIcon: z.enum(['arrows', 'chevrons', 'largeArrows', 'largeChevrons', 'none']).nullish(),
  galleryIconShape: z.enum(['none', 'circle', 'square']).nullish(),
  blogLayout: z.enum(['grid', 'editorial', 'carousel']).nullish(),
  blogMobileCarousel: z.boolean().nullish(),
  blogMobileCardSize: z.enum(['wide', 'compact']).nullish(),
  blogColumnGap: z.number().min(0).max(100).nullish(),
  blogRowGap: z.number().min(0).max(100).nullish(),
  blogCarouselIcon: z.enum(['arrows', 'chevrons', 'none']).nullish(),
  blogCarouselIconShape: z.enum(['none', 'circle', 'square']).nullish(),
  desktopColumns: z.enum(['auto', '1', '2', '3', '4', '5', '6']).nullish(),
  laptopColumns: z.enum(['auto', '1', '2', '3', '4', '5', '6']).nullish(),
  tabletColumns: z.enum(['auto', '1', '2', '3', '4', '5', '6']).nullish(),
  mobileColumns: z.enum(['auto', '1', '2']).nullish(),
  projectLimit: z.number().int().positive().nullish(),
  rowOrder: z.enum(['alternate', 'alternateRight', 'imageFirst', 'textFirst']).nullish(),
  rowMobileOrder: z.enum(['default', 'imageFirst', 'textFirst']).nullish(),
  rowImageWidth: z.enum(['third', 'half', 'threeQuarters', 'full']).nullish(),
  rowImageRatio: z.enum(['adapt', 'square', 'landscape', 'portrait']).nullish(),
  rowAlignment: horizontalAlignment,
  mobileRowAlignment: horizontalAlignment,
  rowVerticalAlignment: z.enum(['top', 'center', 'bottom']).nullish(),
  rowGap: z.number().min(0).max(100).nullish(),
  rowMediaGap: z.number().min(0).max(100).nullish(),
  showRowHeading: z.boolean().nullish(),
  newsletterLayout: z.enum(['stacked', 'split']).nullish(),
  newsletterAlignment: horizontalAlignment,
  mobileNewsletterAlignment: horizontalAlignment,
  newsletterGap: z.number().min(0).max(100).nullish(),
  marqueeDirection: z.enum(['left', 'right']).nullish(),
  marqueeSpeed: z.enum(['slow', 'standard', 'fast']).nullish(),
  marqueeGap: z.number().min(0).max(100).nullish(),
  showMarqueeHeading: z.boolean().nullish(),
  openFirstQuestion: z.boolean().nullish(),
  showQuestionBorders: z.boolean().nullish(),
  showColumnHeading: z.boolean().nullish(),
  columnAppearance: z.enum(['plain', 'bordered', 'service', 'editorialService', 'editorialWork', 'editorialGoals', 'editorialTechnical', 'editorialProcess', 'editorialTeam']).nullish(),
  columnAlignment: horizontalAlignment,
  mobileColumnAlignment: horizontalAlignment,
  columnVerticalAlignment: z.enum(['top', 'center', 'bottom', 'stretch']).nullish(),
  columnGap: z.number().min(0).max(100).nullish(),
  columnRowGap: z.number().min(0).max(100).nullish(),
});

const contentCard = photo.extend({
  mobileImage: z.string().nullish(),
  heading: z.string().nullish(),
  body: z.string().nullish(),
  buttonLabel: z.string().nullish(),
  primaryHref: z.string().nullish(),
  buttonStyle,
});

const cardAppearancePixels = z.number().int().min(0).max(multicolumnCardAppearanceMax).nullish();
const cardAppearance = z.object({
  padding: cardAppearancePixels,
  cornerRadius: cardAppearancePixels,
  background: z.string().nullish(),
  customBackground: z.string().nullish(),
  customText: z.string().nullish(),
  border: z.string().nullish(),
  customBorder: z.string().nullish(),
});

const multicolumnCard = contentCard.extend({
  eyebrow: z.string().nullish(),
  showIconPlaceholder: z.boolean().nullish(),
  iconImage: z.string().nullish(),
  iconAlt: z.string().nullish(),
  iconDecorative: z.boolean().nullish(),
  processIcon: z.enum(Object.keys(processIconOptions) as [ProcessIcon, ...ProcessIcon[]]).nullish(),
  highlights: z.array(z.object({ text: z.string().nullish(), icon: z.string().nullish(), hidden: z.boolean().nullish() }).nullable()).nullish(),
  appearance: cardAppearance.extend({
    buttonBackground: z.string().nullish(),
    buttonText: z.string().nullish(),
    buttonBorder: z.string().nullish(),
    accentColor: z.string().nullish(),
  }).nullish(),
  layout: sectionTypography.extend({
    alignment: horizontalAlignment,
    mobileAlignment: horizontalAlignment,
    imageRatio: z.enum(['adapt', 'square', 'landscape', 'portrait']).nullish(),
    columnContentGap: z.number().min(0).max(100).nullish(),
  }).nullish(),
});

const multirowCard = contentCard.extend({
  eyebrow: z.string().nullish(),
  supportingText: z.string().nullish(),
  imageRatio: z.enum(['default', 'adapt', 'square', 'landscape', 'portrait']).nullish(),
  layout: sectionTypography.extend({
    imagePosition: z.enum(['default', 'left', 'right']).nullish(),
    mobileImagePosition: z.enum(['default', 'imageFirst', 'textFirst']).nullish(),
    alignment: horizontalAlignment,
    mobileAlignment: horizontalAlignment,
    verticalPosition: z.enum(['default', 'top', 'center', 'bottom']).nullish(),
    mediaWidth: z.enum(['default', 'third', 'half', 'threeQuarters', 'full']).nullish(),
    contentGap: z.string().nullish(),
  }).nullish(),
});

const eyebrowStyle = z.object({
  fontSize: z.number().int().min(eyebrowFontSizeRange.min).max(eyebrowFontSizeRange.max).nullish(),
  color: z.string().nullish(),
  customColor: z.string().nullish(),
}).nullish();

const pageSection = z.object({
  _template: z.enum(['hero', 'gallery', 'marquee', 'newsletter', 'posts', 'video', 'faq', 'multirow']),
  heading: z.string().nullish(),
  body: z.string().nullish(),
  eyebrow: z.string().nullish(),
  supportingText: z.string().nullish(),
  reviewPreviewOnly: z.boolean().nullish(),
  layout: sectionLayout.nullish(),
  buttonLabel: z.string().nullish(),
  buttonStyle: z.enum([...buttonStyles, 'plain']).nullish(),
  signup: z.object({
    placeholder: z.string().nullish(),
    widthDesktop: z.number().min(25).max(100).nullish(),
    widthMobile: z.number().min(25).max(100).nullish(),
    borderStyle: z.enum(['outline', 'underline', 'none']).nullish(),
    borderWidth: z.number().min(0).max(4).nullish(),
    cornerRadius: z.number().min(0).max(100).nullish(),
    fieldBackground: z.string().nullish(),
    fieldText: z.string().nullish(),
    fieldBorder: z.string().nullish(),
    buttonDisplay: z.enum(['text', 'arrow']).nullish(),
    integratedButton: z.boolean().nullish(),
  }).nullish(),
  buttons: z.object({
    secondaryLabel: z.string().nullish(),
    secondaryHref: z.string().nullish(),
    secondaryStyle: buttonStyle,
  }).nullish(),
  media: z.object({
    image: z.string().nullish(),
    mobileImage: z.string().nullish(),
    alt: z.string().nullish(),
    ratio: z.enum(['landscape', 'wide', 'square', 'portrait']).nullish(),
  }).nullish(),
  secondaryMedia: z.object({
    image: z.string().nullish(),
    mobileImage: z.string().nullish(),
    alt: z.string().nullish(),
    showPlaceholder: z.boolean().nullish(),
  }).nullish(),
  partnerStrip: z.object({
    image: z.string().nullish(),
    mobileImage: z.string().nullish(),
    alt: z.string().nullish(),
    caption: z.string().nullish(),
  }).nullish(),
  colors: sectionColors.nullish(),
  email: z.string().nullish(),
  primaryHref: z.string().nullish(),
  ...photo.shape,
  photos: z.array(photo.extend({ mobileImage: z.string().nullish() }).nullable()).nullish(),
  blogCategoryFilter: z.string().nullish(),
  projectCategoryFilter: z.string().nullish(),
  blogCard: z.object({
    imageRatio: z.enum(['adapt', 'square', 'landscape', 'portrait']).nullish(),
    alignment: z.enum(['left', 'center', 'right']).nullish(),
    showImage: z.boolean().nullish(),
    showDate: z.boolean().nullish(),
    showAuthor: z.boolean().nullish(),
    showSummary: z.boolean().nullish(),
  }).nullish(),
  marqueeItems: z.array(photo.extend({ text: z.string().nullish() }).nullable()).nullish(),
  marqueeBlocks: z.array(photo.extend({
    _template: z.enum(['text', 'icon', 'logo', 'divider']),
    text: z.string().nullish(),
    icon: z.string().nullish(),
    primaryHref: z.string().nullish(),
    color: z.string().nullish(),
    size: z.number().nullish(),
    mobileSize: z.number().nullish(),
    length: z.number().nullish(),
    thickness: z.number().nullish(),
    rounded: z.boolean().nullish(),
    layout: sectionLayout.nullish(),
  }).nullable()).nullish(),
  questions: z.array(z.object({
    question: z.string().nullish(), answer: z.string().nullish(), hidden: z.boolean().nullish(),
  }).nullable()).nullish(),
  columns: z.array(multicolumnCard.nullable()).nullish(),
  rows: z.array(multirowCard.nullable()).nullish(),
  video: z.object({
    url: z.string().nullish(), poster: z.string().nullish(), captions: z.string().nullish(),
    title: z.string().nullish(), loop: z.boolean().nullish(), autoplay: z.boolean().nullish(),
    source: z.enum(['auto', 'file', 'embed']).nullish(), file: z.string().nullish(),
    aspectRatio: z.enum(['auto', 'landscape', 'square', 'portrait']).nullish(),
    widthDesktop: z.number().min(1).max(100).nullish(), widthMobile: z.number().min(1).max(100).nullish(),
    cornerRadius: z.number().min(0).max(100).nullish(),
  }).nullish(),
  videoCaption: z.object({
    text: z.string().nullish(), buttonLabel: z.string().nullish(), primaryHref: z.string().nullish(),
    buttonStyle,
  }).nullish(),
});

const multicolumnSection = pageSection.extend({
  _template: z.literal('multicolumn'),
  eyebrowStyle,
  reviewContent: z.object({
    enabled: z.boolean().nullish(),
    heading: z.string().nullish(),
    body: z.string().nullish(),
    columns: z.array(multicolumnCard.nullable()).nullish(),
  }).nullish(),
  cardAppearance: cardAppearance.nullish(),
});

const imageWithTextSection = pageSection.extend({
  _template: z.literal('image'),
  mobileImage: z.string().nullish(),
  imageRatio: z.enum(['adapt', 'square', 'landscape', 'portrait']).nullish(),
  layout: sectionLayout.extend({
    presentation: z.enum(['default', 'editorial']).nullish(),
    alignment: z.enum(['left', 'center', 'right']).nullish(),
  }).nullish(),
});

const principlesSection = pageSection.extend({
  _template: z.literal('principles'),
  mobileImage: z.string().nullish(),
  principles: z.array(z.object({
    heading: z.string().nullish(),
    body: z.string().nullish(),
    hidden: z.boolean().nullish(),
  }).nullable()).nullish(),
});

const impactSection = pageSection.extend({
  _template: z.literal('impact'),
  mobileImage: z.string().nullish(),
  eyebrowStyle,
  mapPreviewOnly: z.boolean().nullish(),
  mapDecorative: z.boolean().nullish(),
  metrics: z.array(z.object({
    value: z.string().nullish(),
    label: z.string().nullish(),
    previewOnly: z.boolean().nullish(),
    hidden: z.boolean().nullish(),
  }).nullable()).nullish(),
  layout: sectionLayout.extend({
    metricValueSize: z.number().int().min(16).max(100).nullish(),
    mobileMetricValueSize: z.number().int().min(16).max(100).nullish(),
  }).nullish(),
  colors: sectionColors.extend({ metricValueColor: z.string().nullish() }).nullish(),
});

const contactSection = pageSection.extend({
  _template: z.literal('contact'),
  form: z.object({
    showPhone: z.boolean().nullish(),
    width: z.enum(['narrow', 'standard', 'full']).nullish(),
    submitLabel: z.string().nullish(),
    submitStyle: buttonStyle,
  }).nullish(),
});

const bookingSection = pageSection.extend({
  _template: z.literal('booking'),
  bookingUrl: z.string().nullish(),
});

const featuredWorkSection = pageSection.extend({
  _template: z.literal('work'),
  layout: sectionLayout.extend({
    projectLayout: z.enum(['grid', 'list']).nullish(),
  }).nullish(),
});

const richTextBlock = z.object({
  _template: z.enum(['eyebrow', 'heading', 'text', 'button']),
  heading: z.string().nullish(),
  text: z.string().nullish(),
  eyebrowStyle,
  label: z.string().nullish(),
  href: z.string().nullish(),
  buttonStyle,
  layout: sectionLayout.nullish(),
  hidden: z.boolean().nullish(),
});

const richTextSection = pageSection.extend({
  _template: z.literal('text'),
  heading: z.string().nullish(),
  blocks: z.array(richTextBlock.nullable()).nullish(),
  layout: sectionLayout.extend({
    direction: z.enum(['vertical', 'horizontal', 'buttonRow']).nullish(),
    fullWidthButtonsMobile: z.boolean().nullish(),
    alignment: z.enum(['left', 'center', 'right']).nullish(),
  }).nullish(),
});

const slideshowSection = z.object({
  _template: z.literal('slideshow'),
  hidden: z.boolean().nullish(),
  layout: sectionLayout.extend({
    slideHeight: z.enum(['adapt', 'adapt-first', 'short', 'medium', 'tall']).nullish(),
    contentPosition: z.enum(['overlay', 'below']).nullish(),
  }).nullish(),
  slides: z.array(photo.extend({
    mobileImage: z.string().nullish(),
    heading: z.string().nullish(),
    text: z.string().nullish(),
    buttonLabel: z.string().nullish(),
    href: z.string().nullish(),
    buttonStyle,
    linkSlide: z.boolean().nullish(),
    typography: sectionTypography.nullish(),
    colors: z.object({
      heading: z.string().nullish(),
      text: z.string().nullish(),
      buttonBackground: z.string().nullish(),
      buttonText: z.string().nullish(),
      buttonBorder: z.string().nullish(),
      buttonHoverBackground: z.string().nullish(),
      buttonHoverText: z.string().nullish(),
      buttonHoverBorder: z.string().nullish(),
    }).nullish(),
    position: z.object({
      horizontal: z.enum(['left', 'center', 'right']).nullish(),
      vertical: z.enum(['top', 'middle', 'bottom']).nullish(),
    }).nullish(),
    overlay: mediaOverlay.extend({ mode: z.enum(['default', 'off', 'solid', 'gradient']).nullish() }).nullish(),
  }).nullable()).nullish(),
  playback: z.object({
    navigation: z.enum(['both', 'arrows', 'dots', 'arrows-counter', 'counter', 'none']).nullish(),
    controlsPosition: z.enum(['overlay', 'below']).nullish(),
    arrowVisibility: z.enum(['auto', 'always']).nullish(),
    draggable: z.boolean().nullish(),
    loop: z.boolean().nullish(),
    autoRotate: z.boolean().nullish(),
    hidePlayPause: z.boolean().nullish(),
    interval: z.string().nullish(),
  }).nullish(),
});

const jumpLinksSection = z.object({
  _template: z.literal('jumplinks'),
  hidden: z.boolean().nullish(),
  layout: sectionLayout.extend({
    alignment: z.enum(['left', 'center', 'right']).nullish(),
    mobileAlignment: horizontalAlignment,
  }).nullish(),
  colors: sectionColors.extend({
    pillBackground: z.string().nullish(),
    customPillBackground: z.string().nullish(),
    pillBorder: z.string().nullish(),
    customPillBorder: z.string().nullish(),
  }).nullish(),
});

const sitePageSection = z.union([
  pageSection, multicolumnSection, imageWithTextSection, principlesSection, impactSection, contactSection, bookingSection, featuredWorkSection, richTextSection, slideshowSection, jumpLinksSection,
  pageSection.extend({ _template: z.literal('listing') }),
]);

const storySection = z.union([
  pageSection, multicolumnSection, imageWithTextSection, principlesSection, impactSection, contactSection, featuredWorkSection, richTextSection, slideshowSection, jumpLinksSection,
  z.object({
    _template: z.literal('story'),
    layout: sectionLayout.extend({
      articleContentWidth: z.enum(['default', 'wide', 'threeQuarters', 'full']).nullish(),
      articleContentAlignment: horizontalAlignment,
      mobileArticleContentAlignment: horizontalAlignment,
    }).nullish(),
    hidden: z.boolean().nullish(),
  }),
]);

const seo = z.object({
  title: z.string().nullish(),
  description: z.string().nullish(),
  image: z.string().nullish(),
}).nullish();

const sitePages = defineCollection({
  loader: glob({
    base: './src/content/site-pages',
    pattern: '*.json',
    generateId: ({ entry }) => {
      const slug = entry.slice(0, -'.json'.length);
      if (!isSitePageSlug(slug)) {
        throw new Error('Invalid or reserved page filename: ' + entry);
      }
      return slug;
    },
  }),
  schema: z.object({
    title: z.string().min(1),
    hideTitle: z.boolean().nullish(),
    draft: z.boolean().default(true),
    showInNavigation: z.boolean().default(false),
    seo,
    policy: z.object({
      effectiveDate: z.string().nullish(),
      lastReviewedDate: z.string().nullish(),
    }).nullish(),
    sections: z.array(sitePageSection).default([]),
  }),
});

const story = z.object({
  title: z.string().min(1),
  hideTitle: z.boolean().nullish(),
  summary: z.string().min(1),
  cover: z.string().optional(),
  coverAlt: z.string().optional(),
  draft: z.boolean().default(true),
  date: z.coerce.date().nullish(),
  author: z.string().nullish(),
  category: z.string().nullish(),
  seo,
  sections: z.array(storySection).nullish(),
});

const projects = defineCollection({
  loader: glob({ base: './src/content/projects', pattern: '**/*.md' }),
  schema: story.extend({ featured: z.boolean().default(false) }),
});

const blogs = defineCollection({
  loader: glob({ base: './src/content/blogs', pattern: '**/*.md' }),
  schema: story,
});

export const collections = { blogs, projects, sitePages };
