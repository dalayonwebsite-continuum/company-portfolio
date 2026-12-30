import { isHexColor, resolvePaletteColor, sitePalette, siteStyleOptions } from './site-theme';

export const eyebrowFontSizeRange = { min: 8, max: 48 } as const;

export type EyebrowStyle = {
  fontSize?: number | null;
  color?: string | null;
  customColor?: string | null;
};

export function getEyebrowStyles(style?: EyebrowStyle | null) {
  if (!style) return undefined;

  const { fontSize, color, customColor } = style;
  const { min, max } = eyebrowFontSizeRange;
  const styles: Record<string, string> = {};
  if (typeof fontSize === 'number' && Number.isInteger(fontSize) && fontSize >= min && fontSize <= max) {
    styles['font-size'] = fontSize + 'px';
  }
  if (isHexColor(customColor) || (typeof color === 'string' && Object.hasOwn(sitePalette, color))) {
    styles.color = resolvePaletteColor(customColor, color, 'text');
  }
  return styles;
}

export const sectionPaddingPresets = [
  ['none', 'None', '0'],
  ['compact', 'Compact', 'clamp(1rem, 3vw, 2rem)'],
  ['roomy', 'Roomy', 'clamp(3rem, 8vw, 6rem)'],
] as const;

export const sectionPaddingMax = 100;

export function normalizeSectionPadding(value?: number | null) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(sectionPaddingMax, Math.max(0, Math.round(value)))
    : 0;
}

export const sectionPaddingControls = {
  topSpacing: { label: 'Top', property: '--section-padding-top', desktop: 'topSpacing' },
  bottomSpacing: { label: 'Bottom', property: '--section-padding-bottom', desktop: 'bottomSpacing' },
  mobileTopSpacing: { label: 'Mobile top', property: '--section-padding-top-mobile', desktop: 'topSpacing' },
  mobileBottomSpacing: { label: 'Mobile bottom', property: '--section-padding-bottom-mobile', desktop: 'bottomSpacing' },
} as const;
type PaddingControl = keyof typeof sectionPaddingControls;
export const sectionPaddingNames = Object.keys(sectionPaddingControls) as PaddingControl[];

export const sectionMarginMax = 100;
export const sectionMarginControls = {
  marginTop: { label: 'Desktop top', property: '--section-margin-top' },
  marginBottom: { label: 'Desktop bottom', property: '--section-margin-bottom' },
  mobileMarginTop: { label: 'Mobile top', property: '--section-margin-top-mobile' },
  mobileMarginBottom: { label: 'Mobile bottom', property: '--section-margin-bottom-mobile' },
} as const;
type MarginControl = keyof typeof sectionMarginControls;
export const sectionMarginNames = Object.keys(sectionMarginControls) as MarginControl[];

export const sectionLayoutControls = {
  sectionWidth: {
    label: 'Section width',
    property: '--section-width',
    choices: [
      ['narrow', 'Narrow', siteStyleOptions.contentWidth.narrow.css],
      ['wide', 'Wide', siteStyleOptions.contentWidth.wide.css],
      ['full', 'Full width with gutters', '100%'],
    ],
  },
  articleContentWidth: {
    label: 'Content width',
    defaultLabel: 'Reading width',
    property: '--article-content-width',
    articleOnly: true,
    choices: [
      ['wide', 'Wide', '60rem'],
      ['threeQuarters', '75% of section', '75%'],
      ['full', 'Full section', '100%'],
    ],
  },
  articleContentAlignment: {
    label: 'Content alignment',
    desktopLabel: 'Desktop content alignment',
    defaultLabel: 'Left (default)',
    property: '--article-content-alignment',
    mobile: 'mobileArticleContentAlignment',
    articleOnly: true,
    layoutOnly: true,
    choices: [
      ['left', 'Left', '0 auto'],
      ['center', 'Center', 'auto'],
      ['right', 'Right', 'auto 0'],
    ],
  },
  headingSize: {
    label: 'Heading size',
    property: '--section-heading-size',
    mobile: 'mobileHeadingSize',
    choices: [
      ['small', 'Small', 'clamp(1.5rem, 4vw, 2rem)'],
      ['medium', 'Medium', 'clamp(1.875rem, 5vw, 3rem)'],
      ['large', 'Large', 'clamp(2.25rem, 8vw, 4.5rem)'],
      ['extraLarge', 'Extra large', 'clamp(2.75rem, 10vw, 7rem)'],
    ],
  },
  textSize: {
    label: 'Text size',
    property: '--section-text-size',
    mobile: 'mobileTextSize',
    choices: [
      ['extraSmall', 'Extra small (12 px)', '0.75rem'],
      ['small', 'Small', '0.875rem'],
      ['compact', 'Compact (15 px)', '0.9375rem'],
      ['regular', 'Regular', '1rem'],
      ['large', 'Large', '1.25rem'],
    ],
  },
  textAlignment: {
    label: 'Text alignment',
    desktopLabel: 'Desktop text alignment',
    property: '--section-text-alignment',
    mobile: 'mobileTextAlignment',
    articleOnly: true,
    choices: [
      ['left', 'Left', 'left'],
      ['center', 'Center', 'center'],
      ['right', 'Right', 'right'],
    ],
  },
  buttonTextSize: {
    label: 'Button text size',
    property: '--section-button-text-size',
    mobile: 'mobileButtonTextSize',
    choices: [
      ['small', 'Small', '0.875rem'],
      ['large', 'Large', '1.25rem'],
    ],
  },
  contentGap: {
    label: 'Gap',
    property: '--section-gap',
    choices: [
      ['compact', 'Compact', '0.5rem'],
      ['regular', 'Regular', '1rem'],
      ['roomy', 'Roomy', '2rem'],
    ],
  },
  mediaWidth: {
    label: 'Image width',
    property: '--section-media-width',
    choices: [
      ['half', 'Half width', '50%'],
      ['threeQuarters', 'Three-quarter width', '75%'],
      ['full', 'Full section width', '100%'],
    ],
  },
} as const;

type ControlName = keyof typeof sectionLayoutControls;
type ResponsiveControl = Extract<(typeof sectionLayoutControls)[ControlName], { mobile: string }>;
export const sectionTypographyNames = Object.entries(sectionLayoutControls).flatMap(([name, control]) =>
  'mobile' in control && !('layoutOnly' in control) ? [name, control.mobile] : []);

export type SectionLayout = Partial<Record<ControlName | ResponsiveControl['mobile'] | PaddingControl, string | null>> &
  Partial<Record<`${PaddingControl}Pixels` | MarginControl, number | null>>;

export function getSectionStyles(layout?: SectionLayout | null) {
  const styles: Record<string, string> = {};
  if (!layout) return styles;

  for (const name of Object.keys(sectionLayoutControls) as ControlName[]) {
    const control = sectionLayoutControls[name];
    const { property, choices } = control;
    const desktop = choices.find(([value]) => value === layout[name]);
    if ('mobile' in control) {
      const mobile = choices.find(([value]) => value === layout[control.mobile]) ?? desktop;
      if (desktop) styles[property + '-desktop'] = desktop[2];
      if (mobile) styles[property + '-mobile'] = mobile[2];
    } else if (desktop) {
      styles[property] = desktop[2];
    }
  }

  for (const name of sectionPaddingNames) {
    const { property } = sectionPaddingControls[name];
    if (layout[name] === 'custom') {
      styles[property] = normalizeSectionPadding(layout[`${name}Pixels`]) + 'px';
    } else {
      const preset = sectionPaddingPresets.find(([value]) => value === layout[name]);
      if (preset) styles[property] = preset[2];
    }
  }

  for (const name of sectionMarginNames) {
    const value = layout[name];
    if (typeof value === 'number' && Number.isFinite(value)) {
      const { property } = sectionMarginControls[name];
      styles[property] = Math.min(sectionMarginMax, Math.max(0, Math.round(value))) + 'px';
    }
  }

  return styles;
}
