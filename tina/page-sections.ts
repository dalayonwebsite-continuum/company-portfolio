import type { Collection, Template, TinaField } from 'tinacms';
import { buttonStyles, type ButtonStyle } from '../src/lib/button-style';
import { galleryImageRatios, galleryLayouts } from '../src/lib/gallery-layout';
import { getHeroImagePosition, isFeaturedProjectLimit, multicolumnCardAppearanceMax, processIconOptions } from '../src/lib/page-sections';
import { copyText } from '../src/lib/rich-copy';
import { eyebrowFontSizeRange, sectionLayoutControls, sectionMarginControls, sectionMarginMax, sectionMarginNames, sectionPaddingControls,
  sectionPaddingNames, sectionPaddingPresets, sectionTypographyNames } from '../src/lib/section-layout';
import { getVideoSource, videoAspectRatios, videoCaptionPath } from '../src/lib/video-media';
import { marqueeDefaultWidth, marqueeIcons } from '../src/lib/marquee';
import { heroItalicFonts } from '../src/lib/site-theme';
import { articleCategoryField } from './article-category';
import { LinkDestination, validateLinkDestination } from './link-destination';
import { copyDefault, richCopyField } from './rich-copy';
import { colorField, paletteOptions } from './site-settings';

export const hiddenField: TinaField = { type: 'boolean', name: 'hidden', label: 'Hide on site' };

const photoFields = [
  { type: 'image', name: 'image', label: 'Image' },
  { type: 'string', name: 'alt', label: 'Alt text', description: 'Describe meaningful images for people using screen readers.' },
  richCopyField('caption', 'Caption', 'inline'),
] satisfies TinaField[];

const sectionHeading = richCopyField('heading', 'Heading', 'heading');
const eyebrowField = richCopyField('eyebrow', 'Text above heading', 'heading');
const supportingTextField = richCopyField('supportingText', 'Supporting text');

function buttonStyleField(name = 'buttonStyle', label = 'Style', fallback: ButtonStyle = 'primary', plain = false): TinaField {
  const labels = { primary: 'Primary', secondary: 'Secondary', link: 'Link' };
  return {
    type: 'string', name, label,
    description: 'Set Primary and Secondary colors in Global Settings. Link uses underlined text.',
    options: [
      ...buttonStyles.map((value) => ({ value, label: labels[value] + (value === fallback ? ' (default)' : '') })),
      ...(plain ? [{ value: 'plain', label: 'Plain' }] : []),
    ],
    ui: { format: (value) => value || fallback },
  };
}

export function layoutField(include: (name: string) => boolean, paddingDefault: 'default' | 'none' = 'default', article = false) {
  const controls = Object.entries(sectionLayoutControls).filter(([name, control]) => 'articleOnly' in control ? article : include(name));
  return {
    type: 'object',
    name: 'layout',
    label: 'Layout',
    fields: [
      ...controls.flatMap(([name, control]): TinaField[] => {
        const choices = control.choices.map(([value, label]) => ({ value, label }));
        const desktop: TinaField = {
          type: 'string',
          name,
          label: name === 'sectionWidth' && !article ? 'Width' : 'desktopLabel' in control ? control.desktopLabel : control.label,
          options: [
            {
              value: 'default',
              label: 'defaultLabel' in control ? control.defaultLabel : name === 'sectionWidth' ? 'Page'
                : ['headingSize', 'textSize'].includes(name) ? 'Use global default' : 'Default',
            },
            ...choices,
          ],
          ui: { format: (value) => value || 'default' },
        };
        if (!('mobile' in control)) return [desktop];
        return [desktop, {
          type: 'string',
          name: control.mobile,
          label: 'Mobile ' + control.label.toLowerCase(),
          options: [{ value: 'default', label: 'Same as desktop' }, ...choices],
          ui: { format: (value) => value || 'default' },
        }];
      }),
      ...sectionPaddingNames.flatMap((name): TinaField[] => {
        const { label, desktop } = sectionPaddingControls[name];
        if (!include(desktop)) return [];
        const mobile = name !== desktop;
        const fallback = mobile ? 'default' : paddingDefault;
        return [
          {
            type: 'string', name, label,
            options: [
              ...(fallback === 'default' ? [{ value: 'default', label: mobile ? 'Same as desktop' : 'Default' }] : []),
              ...sectionPaddingPresets.map(([value, label]) => ({ value, label })),
              { value: 'custom', label: 'Custom' },
            ],
            ui: { format: (value) => !value || value === 'default' ? fallback : value },
          },
          { type: 'number', name: name + 'Pixels', label: label + ' padding' },
        ];
      }),
    ],
  } satisfies TinaField;
}

function buttonDestination(name: string, label: string, description: string): TinaField {
  return {
    type: 'string', name, label, description,
    ui: { component: LinkDestination, validate: validateLinkDestination },
  };
}

const mediaOverlayOpacity: TinaField = {
  type: 'number', name: 'opacity', label: 'Overlay opacity (%)',
  description: 'Use a value from 0 to 100. The default is 45%.',
  ui: {
    format: (value) => value ?? 45,
    validate: (value: unknown) => {
      if (value != null && (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100)) {
        return 'Enter a number from 0 to 100.';
      }
    },
  },
};

const mediaGradientDirection: TinaField = {
  type: 'string', name: 'direction', label: 'Gradient direction',
  options: [
    { value: 'up', label: 'Strongest at bottom' },
    { value: 'down', label: 'Strongest at top' },
  ],
  ui: { format: (value) => value || 'up' },
};

const marginFields = sectionMarginNames.map((name) =>
  numberInRange(name, sectionMarginControls[name].label, 0, sectionMarginMax, undefined, true));

export function withSectionMargins(template: Template, source: 'layout' | 'spacing' = 'layout'): Template {
  return {
    ...template,
    fields: template.fields.map((field) => field.name === source && field.type === 'object' && field.fields
      ? { ...field, fields: [...field.fields, ...marginFields] } : field),
  };
}

const heroItalicFontOptions = {
  default: 'Default for this Hero',
  ...Object.fromEntries(Object.entries(heroItalicFonts).map(([font, { label }]) => [font, label])),
};

const heroLayout = layoutField((name) => name !== 'mediaWidth');
const hero: Template = {
  name: 'hero',
  label: 'Hero',
  fields: [
    eyebrowField,
    sectionHeading,
    richCopyField('body', 'Text'),
    supportingTextField,
    {
      type: 'boolean', name: 'reviewPreviewOnly', label: 'Preview review text only',
      description: 'Keep the editorial review line off the public website until the claim is verified. Disable this setting only after verification.',
      ui: { format: (value) => value !== false },
    },
    { type: 'string', name: 'buttonLabel', label: 'Primary button label', description: 'Leave blank to hide the primary button.' },
    buttonDestination('primaryHref', 'Primary button link', 'Defaults to Work when left blank. Choose a published page or enter a site path or HTTPS address.'),
    buttonStyleField('buttonStyle', 'Primary button style'),
    {
      type: 'object', name: 'buttons', label: 'Buttons',
      fields: [
        { type: 'string', name: 'secondaryLabel', label: 'Secondary button label' },
        buttonDestination('secondaryHref', 'Secondary button link', 'The secondary button needs a label and a published page or HTTPS destination.'),
        buttonStyleField('secondaryStyle', 'Secondary button style', 'secondary'),
      ],
    },
    {
      type: 'object', name: 'media', label: 'Media 1',
      fields: [
        { type: 'image', name: 'image', label: 'Image' },
        { type: 'image', name: 'mobileImage', label: 'Image', description: 'Optional. Uses the desktop image when left blank.' },
        { type: 'string', name: 'alt', label: 'Alt text', description: 'Describe a meaningful image. Leave blank for a decorative image.' },
        {
          type: 'string', name: 'ratio', label: 'Aspect ratio',
          options: [
            { value: 'landscape', label: 'Landscape (4:3)' },
            { value: 'wide', label: 'Wide (16:9)' },
            { value: 'square', label: 'Square (1:1)' },
            { value: 'portrait', label: 'Portrait (4:5)' },
          ],
          ui: { format: (value) => value || 'landscape' },
        },
      ],
    },
    {
      type: 'object', name: 'secondaryMedia', label: 'Media 2',
      fields: [
        { type: 'image', name: 'image', label: 'Image' },
        { type: 'image', name: 'mobileImage', label: 'Mobile image', description: 'Optional. Uses the desktop image when left blank.' },
        { type: 'string', name: 'alt', label: 'Alt text', description: 'Describe the image unless it is decorative.' },
        { type: 'boolean', name: 'showPlaceholder', label: 'Show empty media area', description: 'Keep the second media area visible until an image is ready.' },
      ],
    },
    {
      type: 'object', name: 'partnerStrip', label: 'Partner strip',
      fields: [
        richCopyField('caption', 'Caption', 'inline'),
        { type: 'image', name: 'image', label: 'Logos' },
        { type: 'image', name: 'mobileImage', label: 'Mobile logos', description: 'Optional. Uses the desktop logos when left blank.' },
        { type: 'string', name: 'alt', label: 'Alt text', description: 'Identify the partner or platform logos.' },
      ],
    },
    {
      ...heroLayout,
      fields: [
        {
          type: 'string', name: 'italicHeadingFont', label: 'Italic heading font',
          description: 'Applies to italic text in the Hero heading.',
          options: Object.entries(heroItalicFontOptions).map(([value, label]) => ({ value, label })),
          ui: { format: (value: unknown) => typeof value === 'string' && Object.hasOwn(heroItalicFontOptions, value) ? value : 'default' },
        },
        {
          ...displayChoice('frame', 'Frame', { default: 'Default', inset: 'Inset panel' }, 'default'),
          description: 'Inset panel places the Hero background inside the page gutters.',
        },
        {
          type: 'string', name: 'imagePosition', label: 'Media position',
          description: 'Banner uses the image behind the text. Editorial places the centered title above two media areas.',
          options: [
            { value: 'banner', label: 'Banner (behind text)' },
            { value: 'stacked', label: 'Below text' },
            { value: 'right', label: 'Right of text on desktop' },
            { value: 'left', label: 'Left of text on desktop' },
            { value: 'editorial', label: 'Editorial (two media areas)' },
          ],
          ui: { format: getHeroImagePosition },
        },
        {
          type: 'string', name: 'alignment', label: 'Alignment',
          options: [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }],
          ui: { format: (value) => value || 'left' },
        },
        {
          type: 'string', name: 'minimumHeight', label: 'Height',
          description: 'Auto follows the content. Adapt to image uses the selected desktop or mobile image proportions. Longer content can expand the banner.',
          options: [
            { value: 'auto', label: 'Auto' },
            { value: 'adapt', label: 'Adapt to image' },
            { value: 'short', label: 'Short' },
            { value: 'medium', label: 'Medium' },
            { value: 'tall', label: 'Tall' },
            { value: 'full', label: 'Full screen' },
          ],
          ui: { format: (value) => value || 'auto' },
        },
        {
          type: 'string', name: 'horizontalPosition', label: 'Alignment',
          options: [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' }],
          ui: { format: (value) => value || 'left' },
        },
        {
          type: 'string', name: 'verticalPosition', label: 'Position',
          options: [{ value: 'top', label: 'Top' }, { value: 'center', label: 'Center' }, { value: 'bottom', label: 'Bottom' }],
          ui: { format: (value) => value || 'center' },
        },
        ...heroLayout.fields,
      ],
    },
    {
      type: 'object', name: 'colors', label: 'Appearance',
      fields: [
        { type: 'string', name: 'background', label: 'Background color', options: [{ value: 'default', label: 'Use global default' }, ...paletteOptions] },
        colorField('customBackground', 'Custom background color'),
        { type: 'string', name: 'text', label: 'Text color', options: [{ value: 'default', label: 'Use global default' }, ...paletteOptions] },
        colorField('customText', 'Custom text color'),
        colorField('emphasis', 'Editorial emphasis color'),
        colorField('customGradientColor', 'Editorial gradient color'),
        colorField('primaryButton', 'Editorial primary button color'),
        {
          type: 'object', name: 'overlay', label: 'Media overlay',
          description: 'Tint the banner image so the text and buttons are easier to read.',
          fields: [
            {
              type: 'string', name: 'mode', label: 'Overlay style',
              options: [{ value: 'off', label: 'Off' }, { value: 'solid', label: 'Solid' }, { value: 'gradient', label: 'Gradient' }],
              ui: { format: (value) => value || 'off' },
            },
            colorField('color', 'Overlay color'),
            mediaOverlayOpacity,
            mediaGradientDirection,
          ],
        },
      ],
    },
    hiddenField,
  ],
};

const slideshowLayout = layoutField((name) =>
  sectionTypographyNames.includes(name) || ['sectionWidth', 'topSpacing', 'bottomSpacing'].includes(name), 'none');
const slideTypography = layoutField((name) => sectionTypographyNames.includes(name));
const slideshow: Template = {
  name: 'slideshow',
  label: 'Slideshow',
  ui: { defaultItem: { slides: [{}] } },
  fields: [
    {
      type: 'object', name: 'slides', label: 'Slides', list: true,
      ui: { itemProps: (item) => ({ label: copyText(item?.heading) || item?.alt?.trim() || 'Slide' }) },
      fields: [
        { type: 'image', name: 'image', label: 'Image' },
        { type: 'image', name: 'mobileImage', label: 'Mobile image', description: 'Optional. Uses the desktop image when left blank.' },
        { type: 'string', name: 'alt', label: 'Alt text', description: 'Describe a meaningful image. Leave blank for a decorative image.' },
        richCopyField('heading', 'Heading', 'heading'),
        richCopyField('text', 'Text'),
        { type: 'string', name: 'buttonLabel', label: 'Label' },
        buttonDestination('href', 'Link', 'Choose a published page or enter a site path or HTTPS address.'),
        buttonStyleField(),
        {
          type: 'boolean', name: 'linkSlide', label: 'Make slide clickable',
          description: 'Use the button link for the whole slide. The button label can be left blank.',
        },
        { ...slideTypography, name: 'typography', label: 'Typography' },
        {
          type: 'object', name: 'colors', label: 'Appearance',
          description: 'Leave a color unset to use its default.',
          fields: [
            colorField('heading', 'Heading color'),
            colorField('text', 'Text color'),
            colorField('buttonBackground', 'Background'),
            colorField('buttonText', 'Text'),
            colorField('buttonBorder', 'Borders'),
            colorField('buttonHoverBackground', 'Hover background'),
            colorField('buttonHoverText', 'Hover text'),
            colorField('buttonHoverBorder', 'Hover border'),
          ],
        },
        {
          type: 'object', name: 'position', label: 'Layout',
          description: 'Positions the heading, text, and button when content is placed over the image.',
          fields: [
            {
              type: 'string', name: 'horizontal', label: 'Alignment',
              options: [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' }],
              ui: { format: (value) => value || 'left' },
            },
            {
              type: 'string', name: 'vertical', label: 'Position',
              options: [{ value: 'top', label: 'Top' }, { value: 'middle', label: 'Center' }, { value: 'bottom', label: 'Bottom' }],
              ui: { format: (value) => value || 'bottom' },
            },
          ],
        },
        {
          type: 'object', name: 'overlay', label: 'Media overlay',
          description: 'Tints the image when slide content is placed over it.',
          fields: [
            {
              type: 'string', name: 'mode', label: 'Overlay style',
              options: [
                { value: 'default', label: 'Default gradient' },
                { value: 'off', label: 'Off' },
                { value: 'solid', label: 'Solid' },
                { value: 'gradient', label: 'Gradient' },
              ],
              ui: { format: (value) => value || 'default' },
            },
            colorField('color', 'Overlay color'),
            mediaOverlayOpacity,
            mediaGradientDirection,
          ],
        },
        hiddenField,
      ],
    },
    {
      ...slideshowLayout, label: 'Layout',
      fields: [
        ...slideshowLayout.fields.map((field) => field.name === 'sectionWidth' && field.type === 'string'
          ? { ...field, options: [...(field.options ?? []), { value: 'edge', label: 'Full' }] } : field),
        {
          type: 'string', name: 'slideHeight', label: 'Media height',
          description: 'Size each slide to its own image or use the first visible image to set a shared height.',
          options: [
            { value: 'adapt', label: 'Adapt to image' },
            { value: 'adapt-first', label: 'Adapt to first slide image' },
            { value: 'short', label: 'Small' },
            { value: 'medium', label: 'Medium' },
            { value: 'tall', label: 'Large' },
          ],
          ui: { format: (value) => value || 'medium' },
        },
        {
          type: 'string', name: 'contentPosition', label: 'Content position',
          options: [{ value: 'overlay', label: 'On media' }, { value: 'below', label: 'Below media' }],
          ui: { format: (value) => value || 'overlay' },
        },
      ],
    },
    {
      type: 'object', name: 'playback', label: 'Navigation',
      fields: [
        {
          type: 'string', name: 'navigation', label: 'Navigation controls',
          options: [
            { value: 'both', label: 'Arrows and dots' },
            { value: 'arrows', label: 'Arrows' },
            { value: 'dots', label: 'Dots' },
            { value: 'arrows-counter', label: 'Arrows and counter' },
            { value: 'counter', label: 'Counter' },
            { value: 'none', label: 'None' },
          ],
          ui: { format: (value) => value || 'both' },
        },
        { type: 'boolean', name: 'autoRotate', label: 'Auto-rotate slides' },
        {
          type: 'string', name: 'interval', label: 'Speed',
          options: [3, 4, 5, 6, 8, 10].map((seconds) => ({ value: String(seconds), label: seconds + ' seconds' })),
          ui: { format: (value) => value || '5' },
        },
        {
          type: 'boolean', name: 'hidePlayPause', label: 'Hide Play/Pause for mouse',
          description: 'Keeps the playback button visible on touch screens.',
        },
        {
          type: 'string', name: 'controlsPosition', label: 'Controls placement',
          options: [{ value: 'overlay', label: 'Over the image' }, { value: 'below', label: 'Below the slide' }],
          ui: { format: (value) => value || 'overlay' },
        },
        {
          type: 'string', name: 'arrowVisibility', label: 'Arrow visibility',
          options: [{ value: 'auto', label: 'On hover or focus' }, { value: 'always', label: 'Always visible' }],
          description: 'On touch screens, arrows show when dots are off.',
          ui: { format: (value) => value || 'auto' },
        },
        {
          type: 'boolean', name: 'draggable', label: 'Allow drag and swipe',
          ui: { format: (value) => value !== false },
        },
        {
          type: 'boolean', name: 'loop', label: 'Loop slides',
          ui: { format: (value) => value !== false },
        },
      ],
    },
    hiddenField,
  ],
};

const panelFrame = displayChoice('frame', 'Frame', { default: 'Default', panel: 'Bordered panel' }, 'default');

const eyebrowStyle: TinaField = {
  type: 'object', name: 'eyebrowStyle', label: 'Label style',
  fields: [
    numberInRange('fontSize', 'Font size (px)', eyebrowFontSizeRange.min, eyebrowFontSizeRange.max,
      'Leave blank to use the default label size.', true),
    {
      type: 'string', name: 'color', label: 'Color',
      options: [{ value: 'default', label: 'Use section text color' }, ...paletteOptions],
      ui: { format: (value) => value || 'default' },
    },
    colorField('customColor', 'Custom color'),
  ],
};

const richTextLayout = layoutField((name) =>
  sectionTypographyNames.includes(name) || ['sectionWidth', 'contentGap', 'topSpacing', 'bottomSpacing'].includes(name));

const richText: Template = {
  name: 'text',
  label: 'Rich text',
  ui: {
    defaultItem: {
      blocks: [
        { _template: 'heading' },
        { _template: 'text' },
      ],
      layout: { direction: 'vertical', alignment: 'center', contentGap: 'regular' },
    },
  },
  fields: [
    {
      type: 'object', name: 'blocks', label: 'Blocks', list: true,
      templates: [
        {
          name: 'heading', label: 'Heading',
          fields: [sectionHeading, layoutField((name) => name === 'headingSize'), hiddenField],
        },
        {
          name: 'text', label: 'Text',
          fields: [richCopyField('text', 'Text'), layoutField((name) => name === 'textSize'), hiddenField],
        },
        {
          name: 'button', label: 'Button',
          fields: [
            { type: 'string', name: 'label', label: 'Label' },
            buttonDestination('href', 'Link', 'Choose a published page or enter a site path or HTTPS address.'),
            buttonStyleField(),
            layoutField((name) => name === 'buttonTextSize'),
            hiddenField,
          ],
        },
        {
          name: 'eyebrow', label: 'Eyebrow',
          fields: [richCopyField('text', 'Text', 'heading'), eyebrowStyle, hiddenField],
        },
      ],
    },
    {
      ...richTextLayout,
      fields: [
        displayChoice('frame', 'Frame', { default: 'Default', panel: 'Bordered panel', inset: 'Inset panel' }, 'default'),
        {
          type: 'string', name: 'direction', label: 'Direction',
          description: 'Buttons side by side groups adjacent Button blocks and wraps them when space is limited. Horizontal blocks stack on mobile.',
          options: [
            { value: 'vertical', label: 'Vertical' },
            { value: 'horizontal', label: 'Horizontal' },
            { value: 'buttonRow', label: 'Buttons side by side' },
          ],
          ui: { format: (value) => value || 'vertical' },
        },
        {
          type: 'boolean', name: 'fullWidthButtonsMobile', label: 'Full-width buttons on mobile',
          description: 'Stack the buttons and fill the section width inside its padding on mobile.',
        },
        {
          type: 'string', name: 'alignment', label: 'Alignment',
          options: [
            { value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' },
          ],
          ui: { format: (value) => value || 'left' },
        },
        ...richTextLayout.fields,
      ],
    },
    {
      type: 'object', name: 'colors', label: 'Appearance',
      fields: [
        { type: 'string', name: 'background', label: 'Background color', options: [{ value: 'default', label: 'Use global default' }, ...paletteOptions] },
        colorField('customBackground', 'Custom background color'),
        { type: 'string', name: 'text', label: 'Text color', options: [{ value: 'default', label: 'Use global default' }, ...paletteOptions] },
        colorField('customText', 'Custom text color'),
      ],
    },
    ...[sectionHeading, richCopyField('body', 'Text'), eyebrowField, supportingTextField].map((field): TinaField => ({
      ...field, ui: { component: 'hidden' },
    })),
    hiddenField,
  ],
};

const imageTextLayout = layoutField((name) => name !== 'mediaWidth');

const imageWithText: Template = {
  name: 'image',
  label: 'Image with text',
  ui: { defaultItem: { imageRatio: 'square' } },
  fields: [
    ...photoFields,
    { type: 'image', name: 'mobileImage', label: 'Mobile image', description: 'Optional. Uses the desktop image when left blank.' },
    {
      type: 'string', name: 'imageRatio', label: 'Aspect ratio',
      options: [
        { value: 'adapt', label: 'Adapt to image' },
        { value: 'square', label: 'Square' },
        { value: 'landscape', label: 'Landscape' },
        { value: 'portrait', label: 'Portrait' },
      ],
      ui: { format: (value) => value || 'adapt' },
    },
    sectionHeading,
    eyebrowField,
    richCopyField('body', 'Text'),
    supportingTextField,
    { type: 'string', name: 'buttonLabel', label: 'Label', description: 'Leave blank to hide the button.' },
    buttonDestination('primaryHref', 'Link', 'Choose a published page or enter a site path or HTTPS address.'),
    buttonStyleField(),
    {
      ...imageTextLayout,
      fields: [
        {
          ...displayChoice('presentation', 'Presentation', { default: 'Default', editorial: 'Editorial' }, 'default'),
          description: 'Editorial uses asymmetric rounded media, more prominent typography and a compact button.',
        },
        {
          type: 'string', name: 'imagePosition', label: 'Image placement',
          options: [{ value: 'left', label: 'Image first' }, { value: 'right', label: 'Text first' }],
          description: 'Sets the left-to-right order on desktop and the top-to-bottom order on mobile.',
          ui: { format: (value) => value === 'right' || value === 'stacked' ? 'right' : 'left' },
        },
        {
          type: 'string', name: 'mediaWidth', label: 'Image width',
          options: [
            { value: 'default', label: 'Presentation default' },
            { value: 'third', label: 'One third' },
            { value: 'half', label: 'Half' },
            { value: 'threeQuarters', label: 'Three quarters' },
            { value: 'full', label: 'Full width (stacked)' },
          ],
          ui: { format: (value) => value || 'default' },
        },
        {
          type: 'string', name: 'alignment', label: 'Text alignment',
          options: [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' }],
          ui: { format: (value) => value || 'left' },
        },
        {
          type: 'string', name: 'verticalPosition', label: 'Vertical alignment',
          options: [{ value: 'top', label: 'Top' }, { value: 'center', label: 'Center' }, { value: 'bottom', label: 'Bottom' }],
          ui: { format: (value) => value || 'center' },
        },
        {
          type: 'string', name: 'italicHeadingFont', label: 'Editorial italic heading font',
          options: Object.entries({ ...heroItalicFontOptions, default: 'Default for this section' }).map(([value, label]) => ({ value, label })),
          ui: { format: (value: unknown) => typeof value === 'string' && Object.hasOwn(heroItalicFontOptions, value) ? value : 'default' },
        },
        ...imageTextLayout.fields,
      ],
    },
    {
      type: 'object', name: 'colors', label: 'Appearance',
      fields: [
        { type: 'string', name: 'background', label: 'Background color', options: [{ value: 'default', label: 'Use global default' }, ...paletteOptions] },
        colorField('customBackground', 'Custom background color'),
        { type: 'string', name: 'text', label: 'Text color', options: [{ value: 'default', label: 'Use global default' }, ...paletteOptions] },
        colorField('customText', 'Custom text color'),
        colorField('emphasis', 'Editorial emphasis color'),
        colorField('primaryButton', 'Editorial primary button color'),
      ],
    },
    hiddenField,
  ],
};

const principles: Template = {
  name: 'principles',
  label: 'Principles with image',
  ui: { defaultItem: { heading: copyDefault('Our principles'), principles: [{}] } },
  fields: [
    ...photoFields,
    { type: 'image', name: 'mobileImage', label: 'Mobile image', description: 'Optional. Uses the desktop image when left blank.' },
    eyebrowField,
    sectionHeading,
    richCopyField('body', 'Introduction'),
    {
      type: 'object', name: 'principles', label: 'Principles', list: true,
      ui: { itemProps: (item) => ({ label: copyText(item?.heading) || 'Principle' }) },
      fields: [sectionHeading, richCopyField('body', 'Text'), hiddenField],
    },
    { type: 'string', name: 'buttonLabel', label: 'Label', description: 'Leave blank to hide the button.' },
    buttonDestination('primaryHref', 'Link', 'Choose a published page or enter a site path or HTTPS address.'),
    buttonStyleField(),
    layoutField((name) => name !== 'mediaWidth'),
    {
      type: 'object', name: 'colors', label: 'Appearance',
      fields: [
        { type: 'string', name: 'background', label: 'Background color', options: [{ value: 'default', label: 'Use global default' }, ...paletteOptions] },
        colorField('customBackground', 'Custom background color'),
        colorField('customGradientColor', 'Gradient end color'),
        { type: 'string', name: 'text', label: 'Text color', options: [{ value: 'default', label: 'Use global default' }, ...paletteOptions] },
        colorField('customText', 'Custom text color'),
        colorField('emphasis', 'Heading emphasis color'),
        colorField('primaryButton', 'Primary button color'),
      ],
    },
    hiddenField,
  ],
};

const featuredColumnOptions = [
  { value: 'auto', label: 'Automatic' },
  ...[1, 2, 3, 4].map((columns) => ({ value: String(columns), label: String(columns) })),
];

const featuredWorkLayoutFields: TinaField[] = [
  {
    type: 'string', name: 'projectLayout', label: 'Layout',
    options: [{ value: 'grid', label: 'Grid' }, { value: 'list', label: 'List' }],
    ui: { format: (value) => value || 'grid' },
  },
  {
    type: 'string', name: 'desktopColumns', label: 'Desktop columns',
    options: featuredColumnOptions,
    ui: { format: (value) => value || 'auto' },
  },
  {
    type: 'string', name: 'mobileColumns', label: 'Mobile columns',
    options: featuredColumnOptions.slice(0, 3),
    ui: { format: (value) => value || 'auto' },
  },
  {
    type: 'number', name: 'projectLimit', label: 'Projects to show',
    description: 'Leave blank to show all featured case studies.',
    ui: {
      validate: (value: unknown) => value == null || value === '' || isFeaturedProjectLimit(value)
        ? undefined : 'Enter a positive whole number.',
    },
  },
];

function displayChoice(name: string, label: string, choices: Record<string, string>, fallback: string): TinaField {
  return {
    type: 'string', name, label,
    options: Object.entries(choices).map(([value, label]) => ({ value, label })),
    ui: { format: (value) => value || fallback },
  };
}

const cardFields: TinaField[] = [
  { type: 'image', name: 'image', label: 'Image' },
  { type: 'image', name: 'mobileImage', label: 'Mobile image' },
  { type: 'string', name: 'alt', label: 'Alt text' },
  richCopyField('heading', 'Heading', 'heading'),
  richCopyField('body', 'Text'),
  { type: 'string', name: 'buttonLabel', label: 'Label' },
  buttonDestination('primaryHref', 'Link', 'Choose a published page or enter a site path or HTTPS address.'),
  buttonStyleField(),
  hiddenField,
];

const appearance = {
  type: 'object', name: 'colors', label: 'Appearance',
  fields: [
    { type: 'string', name: 'background', label: 'Background color', options: [{ value: 'default', label: 'Use global default' }, ...paletteOptions] },
    colorField('customBackground', 'Custom background color'),
    { type: 'string', name: 'text', label: 'Text color', options: [{ value: 'default', label: 'Use global default' }, ...paletteOptions] },
    colorField('customText', 'Custom text color'),
  ],
} satisfies TinaField;

const responsiveColumns = featuredWorkLayoutFields.filter(({ name }) => name === 'desktopColumns' || name === 'mobileColumns');
const intermediateColumnFields: TinaField[] = [
  { type: 'string', name: 'laptopColumns', label: 'Laptop columns', options: featuredColumnOptions,
    description: 'Applies at 1024–1535 px. Automatic uses the existing responsive layout.', ui: { format: (value) => value || 'auto' } },
  { type: 'string', name: 'tabletColumns', label: 'Tablet columns', options: featuredColumnOptions,
    description: 'Applies at 640–1023 px. Automatic uses the existing responsive layout.', ui: { format: (value) => value || 'auto' } },
];
const technicalColumnOptions = [...featuredColumnOptions, ...[5, 6].map((columns) => ({ value: String(columns), label: String(columns) }))];
const columnAlignments = { left: 'Left', center: 'Center', right: 'Right' };
const projectCategoryFilter = articleCategoryField('project', true);
const clearableVideoMedia = { component: 'image', clearable: true };

function extraSection(name: string, label: string, fields: TinaField[], controls: TinaField[] = [], options: {
  initial?: Record<string, unknown>; buttons?: boolean; heading?: string; itemGap?: boolean; appearanceFields?: TinaField[];
} = {}): Template {
  const layout = layoutField((name) => name !== 'mediaWidth' && !controls.some((field) => field.name === name) &&
    (name !== 'buttonTextSize' || options.buttons === true) && (name !== 'contentGap' || options.itemGap !== true));
  return {
    name, label,
    ui: { defaultItem: { heading: copyDefault(options.heading ?? label), ...options.initial } },
    fields: [
      ...fields, sectionHeading, richCopyField('body', 'Text'), eyebrowField, supportingTextField,
      { ...layout, fields: [...controls, ...layout.fields] },
      options.appearanceFields ? { ...appearance, fields: [...appearance.fields, ...options.appearanceFields] } : appearance,
      hiddenField,
    ],
  };
}

function numberInRange(name: string, label: string, min: number, max: number, description?: string, integer = false): TinaField {
  return {
    type: 'number', name, label, description,
    ui: {
      validate: (value: unknown) => value == null || value === '' ||
        (typeof value === 'number' && (!integer || Number.isInteger(value)) && Number.isFinite(value) && value >= min && value <= max)
        ? undefined : 'Enter ' + (integer ? 'a whole number' : 'a value') + ' from ' + min + ' to ' + max + '.',
    },
  };
}

const cardColorOptions = [
  { value: 'default', label: 'Use column style' },
  ...paletteOptions,
  { value: 'transparent', label: 'Transparent' },
];

const commonCardAppearanceFields: TinaField[] = [
  numberInRange('padding', 'Padding (px)', 0, multicolumnCardAppearanceMax, 'Leave blank to use the column style.', true),
  numberInRange('cornerRadius', 'Corner radius (px)', 0, multicolumnCardAppearanceMax, 'Leave blank to use the column style.', true),
  { type: 'string', name: 'background', label: 'Background color', options: cardColorOptions, ui: { format: (value) => value || 'default' } },
  colorField('customBackground', 'Custom background color'),
  { type: 'string', name: 'border', label: 'Border color', options: cardColorOptions, ui: { format: (value) => value || 'default' } },
  colorField('customBorder', 'Custom border color'),
];

const columnLayout = layoutField((name) => sectionTypographyNames.includes(name));
const columnFields: TinaField[] = [...cardFields, eyebrowField, {
  type: 'boolean', name: 'showIconPlaceholder', label: 'Show empty icon area', description: 'Display a small placeholder until an icon image is added.',
}, {
  type: 'image', name: 'iconImage', label: 'Icon image',
}, {
  type: 'boolean', name: 'iconDecorative', label: 'Decorative icon', description: 'Decorative icons are ignored by screen readers.',
  ui: { format: (value) => value !== false },
}, displayChoice('processIcon', 'Step icon', processIconOptions, 'none'), {
  type: 'string', name: 'iconAlt', label: 'Icon alt text', description: 'Describe meaningful icons if Decorative icon is turned off.',
}, {
  type: 'object', name: 'highlights', label: 'Highlights', list: true,
  ui: { itemProps: (item) => ({ label: item?.text?.trim() || 'Highlight' }) },
  fields: [{ type: 'string', name: 'text', label: 'Text' },
    { type: 'string', name: 'icon', label: 'Icon prefix', description: 'Optional emoji or short text prefix. Leave blank for the column style.' }, hiddenField],
}, {
  type: 'object', name: 'appearance', label: 'Individual card appearance', fields: [
    ...commonCardAppearanceFields,
    colorField('customText', 'Text color'),
    colorField('buttonBackground', 'Button background color'),
    colorField('buttonText', 'Button text color'),
    colorField('buttonBorder', 'Button border color'),
    colorField('accentColor', 'Highlight icon color'),
  ],
}, {
  ...columnLayout,
  fields: [
    displayChoice('alignment', 'Desktop content alignment', { default: 'Use section setting', ...columnAlignments }, 'default'),
    displayChoice('mobileAlignment', 'Mobile content alignment', { default: 'Use desktop or section setting', ...columnAlignments }, 'default'),
    displayChoice('imageRatio', 'Image ratio', { adapt: 'Adapt to image', square: 'Square', landscape: 'Landscape', portrait: 'Portrait' }, 'adapt'),
    numberInRange('columnContentGap', 'Content gap (px)', 0, 100),
    ...columnLayout.fields,
  ],
}];

const reviewContent: TinaField = {
  type: 'object', name: 'reviewContent', label: 'Review content',
  description: 'Edit alternate content for the live editor and saved preview.',
  fields: [
    { type: 'boolean', name: 'enabled', label: 'Show review content in preview' },
    sectionHeading,
    richCopyField('body', 'Intro'),
    {
      type: 'object', name: 'columns', label: 'Review cards', list: true, fields: columnFields,
      ui: { itemProps: (item) => ({ label: copyText(item?.heading) || 'Review card' }) },
    },
  ],
};

const cardAppearance: TinaField = {
  type: 'object', name: 'cardAppearance', label: 'Card appearance',
  fields: [...commonCardAppearanceFields, colorField('customText', 'Text tile color')],
};

const rowMobileOrders = { imageFirst: 'Image first', textFirst: 'Text first' };
const rowImageWidths = { third: 'One third', half: 'Half', threeQuarters: 'Three quarters', full: 'Full width (stacked)' };
const rowImageRatios = { adapt: 'Adapt to image', square: 'Square', landscape: 'Landscape', portrait: 'Portrait' };
const rowPositions = { top: 'Top', center: 'Center', bottom: 'Bottom' };
const rowLayout = layoutField((name) => sectionTypographyNames.includes(name) || name === 'contentGap');
const rowFields: TinaField[] = [
  ...cardFields, eyebrowField, supportingTextField,
  displayChoice('imageRatio', 'Image ratio', { default: 'Use section setting', ...rowImageRatios }, 'default'),
  {
    ...rowLayout,
    fields: [
      displayChoice('imagePosition', 'Desktop image placement', { default: 'Use section setting', left: 'Left', right: 'Right' }, 'default'),
      displayChoice('mobileImagePosition', 'Mobile order', { default: 'Use section setting', ...rowMobileOrders }, 'default'),
      displayChoice('mediaWidth', 'Image width', { default: 'Use section setting', ...rowImageWidths }, 'default'),
      displayChoice('alignment', 'Desktop text alignment', { default: 'Use section setting', ...columnAlignments }, 'default'),
      displayChoice('mobileAlignment', 'Mobile text alignment', { default: 'Use section setting', ...columnAlignments }, 'default'),
      displayChoice('verticalPosition', 'Vertical content position', { default: 'Use section setting', ...rowPositions }, 'default'),
      ...rowLayout.fields,
    ],
  },
];

const marqueeImage: TinaField[] = [
  { type: 'image', name: 'image', label: 'Custom image' },
  { type: 'string', name: 'alt', label: 'Alt text' },
];

const additionalSections: Template[] = [
  extraSection('marquee', 'Marquee', [
    {
      type: 'object', name: 'marqueeBlocks', label: 'Blocks', list: true,
      templates: [
        {
          name: 'text', label: 'Text', ui: { defaultItem: { text: copyDefault('Add marquee text') } },
          fields: [richCopyField('text', 'Text', 'heading'), layoutField((name) => name === 'textSize'), hiddenField],
        },
        {
          name: 'icon', label: 'Icon', ui: { defaultItem: { icon: 'sparkle', size: 24 } },
          fields: [
            displayChoice('icon', 'Icon', {
              none: 'None',
              ...Object.fromEntries(Object.entries(marqueeIcons).map(([key, icon]) => [key, icon.label])),
            }, 'sparkle'),
            ...marqueeImage,
            numberInRange('size', 'Size (px)', 12, 200),
            colorField('color', 'Icon color'),
            buttonDestination('primaryHref', 'Link', 'Optional. Choose a published page or enter a site path or HTTPS address.'),
            hiddenField,
          ],
        },
        {
          name: 'logo', label: 'Logo', ui: { defaultItem: { size: 48 } },
          fields: [
            { ...marqueeImage[0], description: 'Leave blank to use the logo or site name from Global Settings.' },
            marqueeImage[1],
            numberInRange('size', 'Desktop height (px)', 16, 160),
            numberInRange('mobileSize', 'Mobile height (px)', 16, 160, 'Leave blank to use the desktop height.'),
            hiddenField,
          ],
        },
        {
          name: 'divider', label: 'Divider', ui: { defaultItem: { length: 32, thickness: 1 } },
          fields: [
            numberInRange('length', 'Length (px)', 8, 160),
            numberInRange('thickness', 'Thickness (px)', 0.5, 5),
            { type: 'boolean', name: 'rounded', label: 'Round ends' },
            colorField('color', 'Divider color'),
            hiddenField,
          ],
        },
      ],
    },
    {
      type: 'object', name: 'marqueeItems', label: 'Legacy items', list: true, ui: { component: 'hidden' },
      fields: [richCopyField('text', 'Text', 'heading'), ...marqueeImage, hiddenField],
    },
  ], [
    displayChoice('sectionWidth', 'Width', {
      default: 'Page',
      ...Object.fromEntries(sectionLayoutControls.sectionWidth.choices.map(([value, label]) => [value, label])),
      [marqueeDefaultWidth]: 'Full width',
    }, marqueeDefaultWidth),
    displayChoice('marqueeDirection', 'Motion direction', { left: 'Scroll left', right: 'Scroll right' }, 'left'),
    displayChoice('marqueeSpeed', 'Speed', { slow: 'Slow', standard: 'Standard', fast: 'Fast' }, 'standard'),
    numberInRange('marqueeGap', 'Gap between blocks (px)', 0, 100, 'Leave blank to use the default spacing.'),
    { type: 'boolean', name: 'showMarqueeHeading', label: 'Show section heading' },
  ], {
    itemGap: true,
    initial: {
      marqueeBlocks: [{ _template: 'text', text: copyDefault('DALAYON') }],
      layout: { sectionWidth: marqueeDefaultWidth, topSpacing: 'custom', topSpacingPixels: 24, bottomSpacing: 'custom', bottomSpacingPixels: 24 },
    },
  }),
  extraSection('newsletter', 'Email signup', [
    {
      type: 'object', name: 'signup', label: 'Email form', fields: [
        { type: 'string', name: 'placeholder', label: 'Email placeholder', description: 'Leave blank to use Email address.' },
        numberInRange('widthDesktop', 'Desktop form width (%)', 25, 100, 'In the side-by-side layout, this is a percentage of the form column.'),
        numberInRange('widthMobile', 'Mobile form width (%)', 25, 100, 'Leave blank to fill the available width.'),
        displayChoice('borderStyle', 'Field border', { outline: 'Outline', underline: 'Underline', none: 'None' }, 'outline'),
        numberInRange('borderWidth', 'Border thickness (px)', 0, 4),
        numberInRange('cornerRadius', 'Corner radius (px)', 0, 100),
        colorField('fieldBackground', 'Field background color'),
        colorField('fieldText', 'Field text color'),
        colorField('fieldBorder', 'Field border color'),
        displayChoice('buttonDisplay', 'Button display', { text: 'Text', arrow: 'Arrow' }, 'text'),
        { type: 'boolean', name: 'integratedButton', label: 'Place button inside email field' },
      ],
    },
    { type: 'string', name: 'buttonLabel', label: 'Label', description: 'Shown on a text button or read by screen readers for an arrow. Leave blank to use Subscribe.' },
    buttonStyleField('buttonStyle', 'Style', 'primary', true),
  ], [
    displayChoice('newsletterLayout', 'Desktop layout', { stacked: 'Stacked', split: 'Side by side' }, 'stacked'),
    displayChoice('newsletterAlignment', 'Desktop text alignment', columnAlignments, 'center'),
    displayChoice('mobileNewsletterAlignment', 'Mobile text alignment', { default: 'Same as desktop', ...columnAlignments }, 'default'),
    numberInRange('newsletterGap', 'Content gap (px)', 0, 100),
  ], {
    buttons: true, itemGap: true, heading: 'Subscribe to our newsletter',
    initial: {
      body: copyDefault('Get our latest updates by email.'),
      buttonStyle: 'plain',
      signup: { widthDesktop: 50, cornerRadius: 100, buttonDisplay: 'arrow', integratedButton: true },
      layout: { newsletterGap: 16, topSpacing: 'custom', topSpacingPixels: 40, bottomSpacing: 'custom', bottomSpacingPixels: 40 },
    },
  }),
  extraSection('posts', 'Blog posts', [
    articleCategoryField('blog', true),
    {
      type: 'object', name: 'blogCard', label: 'Post cards', fields: [
        displayChoice('imageRatio', 'Image ratio', { square: 'Square', adapt: 'Adapt to image', landscape: 'Landscape', portrait: 'Portrait' }, 'square'),
        displayChoice('alignment', 'Text alignment', { left: 'Left', center: 'Center', right: 'Right' }, 'left'),
        { type: 'boolean', name: 'showImage', label: 'Show cover image', ui: { format: (value) => value !== false } },
        { type: 'boolean', name: 'showDate', label: 'Show post date', ui: { format: (value) => value !== false } },
        { type: 'boolean', name: 'showAuthor', label: 'Show author', ui: { format: (value) => value !== false } },
        { type: 'boolean', name: 'showSummary', label: 'Show summary', ui: { format: (value) => value !== false } },
      ],
    },
  ], [
    panelFrame,
    displayChoice('blogLayout', 'Cards layout', { grid: 'Grid', carousel: 'Carousel', editorial: 'Editorial' }, 'grid'),
    { type: 'boolean', name: 'blogMobileCarousel', label: 'Carousel on mobile', description: 'Use a swipeable carousel on mobile with Grid or Editorial.' },
    ...responsiveColumns.map((field) => ({ ...field, description: field.name === 'mobileColumns' ? 'Applies to the mobile grid.' : 'Applies to Grid and Carousel.' })),
    displayChoice('blogMobileCardSize', 'Mobile carousel card size', { wide: 'Wide', compact: 'Compact' }, 'wide'),
    numberInRange('blogColumnGap', 'Horizontal card gap (px)', 0, 100),
    numberInRange('blogRowGap', 'Vertical card gap (px)', 0, 100),
    displayChoice('blogCarouselIcon', 'Carousel navigation', { chevrons: 'Chevrons', arrows: 'Arrows', none: 'None' }, 'chevrons'),
    displayChoice('blogCarouselIconShape', 'Carousel icon background', { circle: 'Circle', square: 'Square', none: 'None' }, 'circle'),
    {
      type: 'number', name: 'projectLimit', label: 'Posts to show', description: 'Leave blank to show every published post that matches the category filter.',
      ui: { validate: (value: unknown) => value == null || value === '' || isFeaturedProjectLimit(value) ? undefined : 'Enter a positive whole number.' },
    },
  ], { heading: 'Latest posts', initial: { layout: { blogLayout: 'grid', projectLimit: 3 } } }),
  extraSection('video', 'Video', [
    {
      type: 'object', name: 'video', label: 'Video',
      fields: [
        displayChoice('source', 'Video source', { auto: 'Detect from URL', file: 'Video file', embed: 'YouTube or Vimeo' }, 'auto'),
        { type: 'image', name: 'file', label: 'Video file', accept: ['mp4', 'webm'], ui: clearableVideoMedia,
          description: 'Choose or upload an MP4 or WebM file.' },
        {
          type: 'string', name: 'url', label: 'Video URL',
          description: 'Use a YouTube or Vimeo link, an HTTPS video file, or a local path such as /uploads/video.mp4. A selected file takes priority in Video file mode.',
          ui: { validate: (value: unknown) => typeof value === 'string' && value.trim() && !getVideoSource(value) ? 'Enter a supported video URL.' : undefined },
        },
        { type: 'string', name: 'title', label: 'Video title', description: 'Describe the video for screen readers.' },
        { type: 'image', name: 'poster', label: 'Cover image', accept: 'image', ui: clearableVideoMedia, description: 'Shown before playback.' },
        {
          type: 'string', name: 'captions', label: 'Captions file',
          description: 'Optional /uploads/ path to an English .vtt file for uploaded video.',
          ui: { validate: (value: unknown) => typeof value === 'string' && value.trim() && !videoCaptionPath(value) ? 'Enter a local .vtt path under /uploads/.' : undefined },
        },
        { type: 'boolean', name: 'autoplay', label: 'Autoplay', description: 'Starts muted. Visitors who prefer reduced motion can start playback manually.' },
        { type: 'boolean', name: 'loop', label: 'Loop video' },
        displayChoice('aspectRatio', 'Aspect ratio', videoAspectRatios, 'auto'),
        numberInRange('widthDesktop', 'Desktop video width (%)', 1, 100, 'Leave blank to fill the section.'),
        numberInRange('widthMobile', 'Mobile video width (%)', 1, 100, 'Leave blank to fill the section.'),
        numberInRange('cornerRadius', 'Corner radius (px)', 0, 100),
      ],
    },
    {
      type: 'object', name: 'videoCaption', label: 'Caption',
      fields: [
        richCopyField('text', 'Caption text'),
        { type: 'string', name: 'buttonLabel', label: 'Label' },
        buttonDestination('primaryHref', 'Link', 'Choose a published page or enter a site path or HTTPS address.'),
        buttonStyleField('buttonStyle', 'Style', 'link'),
      ],
    },
  ], [], { initial: { video: { source: 'file', aspectRatio: 'landscape', loop: true },
    layout: { contentGap: 'regular', topSpacing: 'custom', topSpacingPixels: 32, bottomSpacing: 'custom', bottomSpacingPixels: 32 } } }),
  extraSection('faq', 'FAQ', [
    {
      type: 'object', name: 'questions', label: 'Questions', list: true,
      fields: [{ type: 'string', name: 'question', label: 'Question' }, richCopyField('answer', 'Answer'), hiddenField],
    },
  ], [
    panelFrame,
    { type: 'boolean', name: 'openFirstQuestion', label: 'Open first question by default' },
    { type: 'boolean', name: 'showQuestionBorders', label: 'Show question borders' },
  ], { heading: 'Frequently asked questions' }),
  extraSection('multicolumn', 'Multicolumn', [
    { type: 'object', name: 'columns', label: 'Columns', list: true, fields: columnFields },
    {
      type: 'object', name: 'media', label: 'Editorial background image',
      description: 'Decorative background for the Editorial services presentation.',
      fields: [
        { type: 'image', name: 'image', label: 'Image' },
        { type: 'image', name: 'mobileImage', label: 'Mobile image', description: 'Optional. Uses the desktop background when left blank.' },
      ],
    },
    { type: 'string', name: 'buttonLabel', label: 'Section button label', description: 'Optional button shown beneath editorial cards.' },
    buttonDestination('primaryHref', 'Section button link', 'Choose a published page or enter a site path or HTTPS address.'),
    buttonStyleField('buttonStyle', 'Section button style'),
    eyebrowStyle,
    reviewContent,
    cardAppearance,
  ], [
    panelFrame,
    ...responsiveColumns.filter(({ name }) => name === 'desktopColumns').map((field) => ({ ...field, options: technicalColumnOptions })),
    ...intermediateColumnFields.map((field) => ({ ...field, options: technicalColumnOptions })),
    ...responsiveColumns.filter(({ name }) => name === 'mobileColumns'),
    { type: 'boolean', name: 'showColumnHeading', label: 'Show section heading', ui: { format: (value) => value !== false } },
    displayChoice('columnAlignment', 'Desktop column content alignment', { default: 'Default (center)', ...columnAlignments }, 'default'),
    displayChoice('mobileColumnAlignment', 'Mobile column content alignment', { default: 'Same as desktop', ...columnAlignments }, 'default'),
    displayChoice('columnVerticalAlignment', 'Vertical column alignment', { top: 'Top', center: 'Center', bottom: 'Bottom', stretch: 'Stretch' }, 'top'),
    numberInRange('columnGap', 'Horizontal gap (px)', 0, 100),
    numberInRange('columnRowGap', 'Vertical gap (px)', 0, 100),
    displayChoice('columnAppearance', 'Column style', { plain: 'Plain', bordered: 'Bordered', service: 'Service cards', editorialService: 'Editorial services', editorialWork: 'Editorial selected work', editorialGoals: 'Editorial partnership options', editorialTechnical: 'Editorial technical support', editorialProcess: 'Editorial process diagram', editorialTeam: 'Editorial team portraits' }, 'plain'),
  ], { buttons: true, initial: { columns: [{}, {}, {}], layout: { desktopColumns: '3', mobileColumns: '1', showColumnHeading: false,
    topSpacing: 'custom', topSpacingPixels: 48, bottomSpacing: 'custom', bottomSpacingPixels: 48 } }, appearanceFields: [
      colorField('emphasis', 'Editorial heading emphasis color'),
      colorField('primaryButton', 'Editorial section button color'),
      colorField('customGradientColor', 'Partnership section gradient end color'),
    ] }),
  extraSection('multirow', 'Multirow', [
    { type: 'object', name: 'rows', label: 'Rows', list: true, fields: rowFields },
  ], [
    panelFrame,
    { type: 'boolean', name: 'showRowHeading', label: 'Show section heading', ui: { format: (value) => value !== false } },
    displayChoice('rowOrder', 'Desktop image placement', {
      alternate: 'Alternate, starting with image left', alternateRight: 'Alternate, starting with image right',
      imageFirst: 'Image left on every row', textFirst: 'Image right on every row',
    }, 'alternate'),
    displayChoice('rowMobileOrder', 'Mobile order', { default: 'Follow desktop placement', ...rowMobileOrders }, 'default'),
    displayChoice('rowImageWidth', 'Image width', rowImageWidths, 'half'),
    displayChoice('rowImageRatio', 'Image ratio', rowImageRatios, 'adapt'),
    displayChoice('rowAlignment', 'Desktop text alignment', columnAlignments, 'left'),
    displayChoice('mobileRowAlignment', 'Mobile text alignment', { default: 'Same as desktop', ...columnAlignments }, 'default'),
    displayChoice('rowVerticalAlignment', 'Vertical content position', rowPositions, 'center'),
    numberInRange('rowGap', 'Gap between rows (px)', 0, 100),
    numberInRange('rowMediaGap', 'Image and text gap (px)', 0, 100),
  ], { buttons: true, itemGap: true, initial: { rows: [{}, {}], layout: {
    showRowHeading: false, rowOrder: 'alternate', rowMobileOrder: 'imageFirst', rowImageRatio: 'square',
    rowGap: 32, rowMediaGap: 32, topSpacing: 'custom', topSpacingPixels: 40, bottomSpacing: 'custom', bottomSpacingPixels: 40,
  } } }),
];

const impactLayout = layoutField((name) => name !== 'mediaWidth' && name !== 'buttonTextSize');
const impact: Template = {
  name: 'impact',
  label: 'Impact and evidence',
  ui: { defaultItem: { heading: copyDefault('Our impact'), mapDecorative: true, mapPreviewOnly: true,
    metrics: [{ previewOnly: true }], layout: { desktopColumns: '4', laptopColumns: '4', tabletColumns: '2', mobileColumns: '1' } } },
  fields: [
    eyebrowField, eyebrowStyle, sectionHeading, richCopyField('body', 'Introduction'), supportingTextField,
    { type: 'image', name: 'image', label: 'Map image' },
    { type: 'image', name: 'mobileImage', label: 'Mobile map image', description: 'Optional. Uses the desktop map if left blank.' },
    { type: 'boolean', name: 'mapDecorative', label: 'Decorative map', description: 'Ignore artwork with no information to convey for screen readers.', ui: { format: (value) => value !== false } },
    { type: 'string', name: 'alt', label: 'Map alt text', description: 'Describe a meaningful map when Decorative map is off.' },
    { type: 'boolean', name: 'mapPreviewOnly', label: 'Preview map only', description: 'Keep evidence maps private until their contents and publication are approved.', ui: { format: (value) => value !== false } },
    {
      type: 'object', name: 'metrics', label: 'Metrics', list: true,
      ui: { itemProps: (item) => ({ label: item?.label?.trim() || 'Metric' }), defaultItem: { previewOnly: true } },
      fields: [
        { type: 'string', name: 'value', label: 'Metric value', description: 'Enter the verified figure when available. Placeholder values are kept out of the published site.' },
        { type: 'string', name: 'label', label: 'Metric label' },
        { type: 'boolean', name: 'previewOnly', label: 'Preview only (unverified)',
          description: 'Keep the metric in preview until its value and publication are approved.', ui: { format: (value) => value !== false } },
        hiddenField,
      ],
    },
    {
      ...impactLayout,
      fields: [
        displayChoice('desktopColumns', 'Desktop metric columns', { '1': '1', '2': '2', '3': '3', '4': '4' }, '4'),
        displayChoice('laptopColumns', 'Laptop metric columns', { '1': '1', '2': '2', '3': '3', '4': '4' }, '4'),
        displayChoice('tabletColumns', 'Tablet metric columns', { '1': '1', '2': '2', '3': '3', '4': '4' }, '2'),
        displayChoice('mobileColumns', 'Mobile metric columns', { '1': '1', '2': '2' }, '1'),
        numberInRange('columnGap', 'Metric horizontal gap (px)', 0, 100),
        numberInRange('columnRowGap', 'Metric vertical gap (px)', 0, 100),
        numberInRange('metricValueSize', 'Desktop metric value size (px)', 16, 100, undefined, true),
        numberInRange('mobileMetricValueSize', 'Mobile metric value size (px)', 16, 100, undefined, true),
        ...impactLayout.fields,
      ],
    },
    { ...appearance, fields: [
      ...appearance.fields, colorField('emphasis', 'Heading emphasis color'), colorField('metricValueColor', 'Metric value color'),
    ] },
    hiddenField,
  ],
};

const jumpLinksLayout = layoutField((name) =>
  ['contentGap', 'buttonTextSize', 'topSpacing', 'bottomSpacing'].includes(name));

const jumpLinks: Template = {
  name: 'jumplinks',
  label: 'Pill buttons',
  fields: [
    {
      ...jumpLinksLayout,
      fields: [
        displayChoice('sectionWidth', 'Width', {
          default: 'Page',
          ...Object.fromEntries(sectionLayoutControls.sectionWidth.choices.map(([value, label]) => [value, label])),
        }, 'full'),
        ...jumpLinksLayout.fields,
        displayChoice('alignment', 'Desktop alignment', columnAlignments, 'left'),
        displayChoice('mobileAlignment', 'Mobile alignment', { default: 'Same as desktop', ...columnAlignments }, 'default'),
      ],
    },
    {
      ...appearance,
      fields: [
        ...appearance.fields,
        {
          type: 'string', name: 'pillBackground', label: 'Pill background color',
          options: [{ value: 'transparent', label: 'Transparent' }, ...paletteOptions],
          ui: { format: (value) => value || 'transparent' },
        },
        colorField('customPillBackground', 'Custom pill background color'),
        {
          type: 'string', name: 'pillBorder', label: 'Pill border color',
          options: [{ value: 'default', label: 'Use global default' }, { value: 'transparent', label: 'Transparent' }, ...paletteOptions],
          ui: { format: (value) => value || 'default' },
        },
        colorField('customPillBorder', 'Custom pill border color'),
      ],
    },
    hiddenField,
  ],
};

export const sectionsField = {
  type: 'object',
  name: 'sections',
  label: 'Sections',
  list: true,
  templates: [hero, slideshow, jumpLinks, richText, imageWithText, principles, impact, ...additionalSections, ...([
    {
      name: 'work',
      label: 'Featured work',
      fields: [
        sectionHeading,
        richCopyField('body', 'Text'),
      ],
    },
    {
      name: 'contact',
      label: 'Contact form',
      ui: { defaultItem: { heading: copyDefault('Contact us') } },
      fields: [
        sectionHeading,
        richCopyField('body', 'Text'),
        {
          type: 'object', name: 'form', label: 'Form',
          fields: [
            {
              type: 'boolean', name: 'showPhone', label: 'Show phone field',
              ui: { format: (value) => value !== false },
            },
            {
              type: 'string', name: 'width', label: 'Form width',
              options: [
                { value: 'narrow', label: 'Narrow' },
                { value: 'standard', label: 'Standard' },
                { value: 'full', label: 'Full section width' },
              ],
              ui: { format: (value) => value || 'standard' },
            },
            {
              type: 'string', name: 'submitLabel', label: 'Button label',
              description: 'Leave blank to use Send message.',
            },
            buttonStyleField('submitStyle', 'Button style'),
          ],
        },
        {
          type: 'string', name: 'email', label: 'Direct email address',
          description: 'Optional link below the form. Leave blank to use the global inquiry email.',
        },
      ],
    },
    {
      name: 'gallery',
      label: 'Gallery',
      fields: [
        sectionHeading,
        richCopyField('body', 'Text'),
        {
          type: 'object',
          name: 'photos',
          label: 'Images',
          list: true,
          fields: [...photoFields, hiddenField],
          ui: { itemProps: (photo) => ({ label: copyText(photo?.caption) || photo?.alt || 'Image' }) },
        },
      ],
    },
  ] satisfies Template[]).map((template): Template => {
    const layout = layoutField((name) => {
      if (name === 'buttonTextSize') return template.name === 'contact';
      return name !== 'mediaWidth' || template.name === 'gallery';
    });
    return {
      ...template,
      fields: [
        ...(template.name === 'work' ? [projectCategoryFilter] : []),
        ...template.fields,
        eyebrowField,
        supportingTextField,
        {
          ...layout,
          fields: [
            ...(['work', 'contact'].includes(template.name) ? [panelFrame] : []),
            ...(template.name === 'work' ? featuredWorkLayoutFields : []),
            ...(template.name === 'gallery' ? [
              displayChoice('galleryLayout', 'Layout', galleryLayouts, 'grid'),
              numberInRange('galleryDesktopColumns', 'Columns', 1, 8, 'Defaults to 3.', true),
              displayChoice('galleryMobileColumns', 'Mobile columns', { '1': '1', '2': '2' }, '1'),
              numberInRange('galleryColumnGap', 'Horizontal gap (px)', 0, 100, 'Defaults to 12 px.'),
              displayChoice('galleryImageRatio', 'Aspect ratio', galleryImageRatios, 'square'),
              displayChoice('galleryIcon', 'Icon', { chevrons: 'Chevrons', arrows: 'Arrows', largeChevrons: 'Large chevrons', largeArrows: 'Large arrows', none: 'None' }, 'chevrons'),
              displayChoice('galleryIconShape', 'Icon background', { circle: 'Circle', square: 'Square', none: 'None' }, 'circle'),
            ] : []),
            ...layout.fields,
          ],
        },
        hiddenField,
      ],
    };
  })].map((template) => withSectionMargins(template)),
} satisfies NonNullable<Collection['fields']>[number];

const standaloneLayout = layoutField((name) => name !== 'mediaWidth' && name !== 'buttonTextSize');
const standalonePanelLayout = { ...standaloneLayout, fields: [panelFrame, ...standaloneLayout.fields] };

function listingSection(name: string, label: string, heading: string): Template {
  return {
    name,
    label,
    ui: { defaultItem: { heading: copyDefault(heading) } },
    fields: [
      projectCategoryFilter,
      sectionHeading,
      richCopyField('body', 'Text'),
      standalonePanelLayout,
      hiddenField,
    ],
  };
}

export const sitePageSectionsField = {
  ...sectionsField,
  templates: [
    withSectionMargins(listingSection('listing', 'Project listing', 'Work')),
    withSectionMargins({
      name: 'booking',
      label: 'Booking',
      fields: [
        sectionHeading,
        richCopyField('body', 'Introduction'),
        { type: 'string', name: 'bookingUrl', label: 'Cal.com booking link', description: 'Paste the public link for a specific meeting from Cal.com.' },
        standalonePanelLayout,
        hiddenField,
      ],
    }),
    ...sectionsField.templates,
  ],
} satisfies TinaField;

export function storySectionsField(label: string): TinaField {
  return {
    ...sectionsField,
    templates: [
      withSectionMargins({
        name: 'story',
        label,
        fields: [layoutField((name) => ['sectionWidth', 'headingSize', 'textSize', 'topSpacing', 'bottomSpacing'].includes(name),
          'default', true), hiddenField],
      }),
      ...sectionsField.templates,
    ],
    ui: {
      validate: (value: unknown) => Array.isArray(value) && value.filter((section) => section?._template === 'story').length > 1
        ? 'Keep one ' + label + ' section.'
        : undefined,
    },
  };
}

