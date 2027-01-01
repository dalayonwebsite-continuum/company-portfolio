const contentWidth = {
  narrow: { label: 'Narrow', css: '42rem' },
  standard: { label: 'Standard', css: '68rem' },
  wide: { label: 'Wide', css: '84rem' },
};

const fonts = {
  system: { label: 'System sans-serif', css: 'system-ui, sans-serif' },
  sans: { label: 'Arial', css: 'Arial, sans-serif' },
  serif: { label: 'Georgia', css: 'Georgia, serif' },
  mono: { label: 'System monospace', css: 'ui-monospace, monospace' },
  'dm-sans': { label: 'DM Sans', css: '"DM Sans Variable", system-ui, sans-serif' },
  'instrument-sans': { label: 'Instrument Sans', css: '"Instrument Sans Variable", system-ui, sans-serif' },
  inter: { label: 'Inter', css: '"Inter Variable", system-ui, sans-serif' },
  'jetbrains-mono': { label: 'JetBrains Mono', css: '"JetBrains Mono Variable", ui-monospace, monospace' },
  lora: { label: 'Lora', css: '"Lora Variable", Georgia, serif' },
  manrope: { label: 'Manrope', css: '"Manrope Variable", system-ui, sans-serif' },
  montserrat: { label: 'Montserrat', css: '"Montserrat Variable", system-ui, sans-serif' },
  'playfair-display': { label: 'Playfair Display', css: '"Playfair Display Variable", Georgia, serif' },
  poppins: { label: 'Poppins', css: '"Poppins", system-ui, sans-serif' },
  roboto: { label: 'Roboto', css: '"Roboto Variable", system-ui, sans-serif' },
  'source-serif-4': { label: 'Source Serif 4', css: '"Source Serif 4 Variable", Georgia, serif' },
  'space-grotesk': { label: 'Space Grotesk', css: '"Space Grotesk Variable", system-ui, sans-serif' },
  'work-sans': { label: 'Work Sans', css: '"Work Sans Variable", system-ui, sans-serif' },
};

export const heroItalicFonts: Record<string, { label: string; css: string }> = {
  heading: { label: 'Use heading font', css: 'var(--site-heading-font)' },
  'instrument-serif': { label: 'Instrument Serif', css: '"Instrument Serif", Georgia, serif' },
  ...fonts,
};

export const siteStyleOptions = {
  contentWidth,
  bodyFont: fonts,
  headingFont: {
    body: { label: 'Use body font', css: 'var(--site-body-font)' },
    ...fonts,
  },
  bodySize: {
    compact: { label: 'Compact', css: '0.9375rem' },
    standard: { label: 'Standard', css: '1rem' },
    large: { label: 'Large', css: '1.125rem' },
  },
  headingScale: {
    compact: { label: 'Compact', css: '0.9' },
    standard: { label: 'Standard', css: '1' },
    large: { label: 'Large', css: '1.15' },
  },
  buttonBorder: {
    '0': { label: 'None', css: '0px' },
    '1': { label: '1 px', css: '1px' },
    '2': { label: '2 px', css: '2px' },
    '3': { label: '3 px', css: '3px' },
  },
  buttonRadius: {
    square: { label: 'Square', css: '0' },
    subtle: { label: 'Slightly rounded', css: '0.35rem' },
    rounded: { label: 'Rounded', css: '0.75rem' },
    pill: { label: 'Pill', css: '999px' },
  },
};

export const sitePalette = {
  background: { label: 'Page background', css: '#f8f8f4' },
  text: { label: 'Text', css: '#142820' },
  link: { label: 'Links', css: '#1e654e' },
  muted: { label: 'Muted text', css: '#536056' },
  border: { label: 'Borders', css: '#cbd6cd' },
  surface: { label: 'Accent surface', css: '#e8eee8' },
  brand: { label: 'Brand', css: '#17513e' },
  onBrand: { label: 'On brand', css: '#ffffff' },
};

type PaletteRole = keyof typeof sitePalette;
type SiteColors = Partial<Record<PaletteRole, string | null>>;
type SiteButton = {
  background?: string | null;
  customBackground?: string | null;
  text?: string | null;
  customText?: string | null;
  border?: string | null;
  customBorder?: string | null;
  borderWidth?: string | null;
  radius?: string | null;
};

const buttonDefaults = {
  primary: { background: 'brand', text: 'onBrand', border: 'brand', borderWidth: '0', radius: 'subtle' },
  secondary: { background: 'transparent', text: 'text', border: 'text', borderWidth: '1', radius: 'subtle' },
} satisfies Record<string, SiteButton>;

export type SiteAppearance = {
  layout?: { contentWidth?: string | null } | null;
  typography?: {
    bodyFont?: string | null;
    headingFont?: string | null;
    bodySize?: string | null;
    headingScale?: string | null;
  } | null;
  colors?: SiteColors | null;
  buttons?: { primary?: SiteButton | null; secondary?: SiteButton | null } | null;
};

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value);
}

function cssValue(options: Record<string, { css: string }>, value: string | null | undefined, fallback: string) {
  return options[value ?? '']?.css ?? options[fallback].css;
}

function paletteVariable(role: string) {
  return '--site-color-' + role;
}

export function resolvePaletteColor(custom: string | null | undefined, value: string | null | undefined, fallback: string, allowTransparent = false) {
  if (isHexColor(custom)) return custom;

  const isPaletteColor = typeof value === 'string' && Object.hasOwn(sitePalette, value);
  const selected = isPaletteColor || (allowTransparent && value === 'transparent') ? value : fallback;
  return selected === 'transparent' ? selected : `var(${paletteVariable(selected)})`;
}

export function getSiteStyles({ layout, typography, colors, buttons }: SiteAppearance) {
  const options = siteStyleOptions;
  const styles: Record<string, string> = {
    '--site-content-width': cssValue(options.contentWidth, layout?.contentWidth, 'standard'),
    '--site-body-font': cssValue(options.bodyFont, typography?.bodyFont, 'system'),
    '--site-heading-font': cssValue(options.headingFont, typography?.headingFont, 'body'),
    '--site-body-size': cssValue(options.bodySize, typography?.bodySize, 'standard'),
    '--site-heading-scale': cssValue(options.headingScale, typography?.headingScale, 'standard'),
  };

  for (const role of Object.keys(sitePalette) as PaletteRole[]) {
    const color = colors?.[role];
    const lightColor = isHexColor(color) ? color : sitePalette[role].css;
    styles[paletteVariable(role)] = `var(--site-dark-color-${role}, ${lightColor})`;
  }

  for (const variant of ['primary', 'secondary'] as const) {
    const defaults = buttonDefaults[variant];
    const button = buttons?.[variant];
    const prefix = '--site-button-' + variant;
    const background = resolvePaletteColor(button?.customBackground, button?.background, defaults.background, true);
    const text = resolvePaletteColor(button?.customText, button?.text, defaults.text);
    styles[prefix + '-background'] = variant === 'primary' ? `var(--site-dark-primary-background, ${background})` : background;
    styles[prefix + '-text'] = variant === 'primary' ? `var(--site-dark-primary-text, ${text})` : text;
    styles[prefix + '-border'] = resolvePaletteColor(button?.customBorder, button?.border, defaults.border);
    styles[prefix + '-border-width'] = cssValue(options.buttonBorder, button?.borderWidth, defaults.borderWidth);
    styles[prefix + '-radius'] = cssValue(options.buttonRadius, button?.radius, defaults.radius);
  }

  return styles;
}
