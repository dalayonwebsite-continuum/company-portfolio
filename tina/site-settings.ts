import type { Collection, TinaField } from 'tinacms';
import { isInquiryEmail } from '../src/lib/site-links';
import { isHexColor, sitePalette, siteStyleOptions } from '../src/lib/site-theme';
import { globalSeoField } from './seo';
import { articleCategoryManagementField } from './article-category';

function options(choices: Record<string, { label: string }>) {
  return Object.entries(choices).map(([value, { label }]) => ({ value, label }));
}

export function colorField(name: string, label: string): TinaField {
  return {
    type: 'string',
    name,
    label,
    ui: {
      component: 'color',
      colorFormat: 'hex',
      validate: (value: unknown) => !value || isHexColor(value) ? undefined : 'Enter a hex color such as #17513e.',
    },
  };
}

export const paletteOptions = options(sitePalette);
const paletteFields = Object.entries(sitePalette).map(([name, { label }]) => colorField(name, label));

const buttonFields: TinaField[] = [
  { type: 'string', name: 'background', label: 'Background palette color', options: [...paletteOptions, { label: 'Transparent', value: 'transparent' }] },
  colorField('customBackground', 'Custom background color'),
  { type: 'string', name: 'text', label: 'Text palette color', options: paletteOptions },
  colorField('customText', 'Custom text color'),
  { type: 'string', name: 'border', label: 'Border palette color', options: paletteOptions },
  colorField('customBorder', 'Custom border color'),
  { type: 'string', name: 'borderWidth', label: 'Border thickness', options: options(siteStyleOptions.buttonBorder) },
  { type: 'string', name: 'radius', label: 'Corner radius', options: options(siteStyleOptions.buttonRadius) },
];

function legalContactField(name: 'privacyContact' | 'legalContact', label: string): TinaField {
  return {
    type: 'string', name, label,
    description: 'Enter the confirmed official email address for these requests.',
    ui: {
      validate: (value: unknown) => typeof value !== 'string' || !value.trim() || isInquiryEmail(value.trim())
        ? undefined
        : 'Enter a valid email address.',
    },
  };
}

const legalInformationField: TinaField = {
  type: 'object', name: 'legal', label: 'Legal information',
  description: 'Confirm the legal entity and contact details used in the website policies. Leave unconfirmed details blank.',
  fields: [
    { type: 'string', name: 'companyName', label: 'Registered company or legal entity name' },
    { type: 'string', name: 'registeredAddress', label: 'Registered or official business address', ui: { component: 'textarea' } },
    legalContactField('privacyContact', 'Privacy contact email'),
    legalContactField('legalContact', 'Legal contact email'),
    { type: 'string', name: 'jurisdiction', label: 'Applicable jurisdiction', description: 'Enter the confirmed governing jurisdiction for the website terms.' },
  ],
};

export const settingsCollection: Collection = {
  name: 'siteSettings',
  label: 'Global Settings',
  path: 'src/content/settings',
  format: 'json',
  ui: {
    router: () => '/_cms/settings',
    allowedActions: { create: false, delete: false, createFolder: false, createNestedFolder: false },
  },
  fields: [
    {
      type: 'object',
      name: 'brand',
      label: 'Brand',
      fields: [
        { type: 'string', name: 'siteName', label: 'Site name', required: true },
        { type: 'image', name: 'logo', label: 'Header logo' },
        ...(['Desktop', 'Mobile'] as const).map((device): TinaField => ({
          type: 'number',
          name: device === 'Desktop' ? 'logoHeightDesktop' : 'logoHeightMobile',
          label: device + ' logo height (px)',
          description: 'Leave blank to use the default logo size.',
          ui: { validate: (value: unknown) => value == null || value === '' ||
            typeof value === 'number' && value >= 16 && value <= 128 ? undefined : 'Enter a height from 16 to 128 px.' },
        })),
        { type: 'image', name: 'favicon', label: 'Favicon', description: 'Choose a square PNG, SVG, or ICO image for the browser tab.' },
      ],
    },
    globalSeoField,
    legalInformationField,
    articleCategoryManagementField,
    {
      type: 'object',
      name: 'theme',
      label: 'Theme',
      fields: [
        {
          type: 'string',
          name: 'defaultMode',
          label: 'Default appearance',
          description: 'Choose the starting appearance before a visitor saves a preference.',
          options: [{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }],
          ui: { format: (value) => value === 'dark' ? 'dark' : 'light' },
        },
        {
          type: 'boolean',
          name: 'showToggle',
          label: 'Show theme toggle',
          description: 'Let visitors switch between light and dark in the site header.',
          ui: { format: (value) => value !== false },
        },
      ],
    },
    {
      type: 'object',
      name: 'breadcrumbs',
      label: 'Breadcrumbs',
      fields: [
        {
          type: 'boolean',
          name: 'show',
          label: 'Show breadcrumbs',
          description: 'Show the Home link and current page name across the site.',
          ui: { format: (value) => value !== false },
        },
        {
          type: 'string',
          name: 'position',
          label: 'Position',
          description: 'Above banner places breadcrumbs just above a leading Hero, or at the top of the page content on other pages.',
          options: [{ value: 'belowHeader', label: 'Below header' }, { value: 'aboveBanner', label: 'Above banner' }],
          ui: { format: (value) => value === 'aboveBanner' ? 'aboveBanner' : 'belowHeader' },
        },
      ],
    },
    {
      type: 'object',
      name: 'colors',
      label: 'Colors',
      description: 'Set the site palette. Buttons can use these same colors.',
      fields: paletteFields,
    },
    {
      type: 'object',
      name: 'typography',
      label: 'Typography',
      fields: [
        { type: 'string', name: 'bodyFont', label: 'Body font', options: options(siteStyleOptions.bodyFont) },
        { type: 'string', name: 'headingFont', label: 'Heading font', options: options(siteStyleOptions.headingFont) },
        { type: 'string', name: 'bodySize', label: 'Body text size', options: options(siteStyleOptions.bodySize) },
        { type: 'string', name: 'headingScale', label: 'Heading size', options: options(siteStyleOptions.headingScale) },
      ],
    },
    {
      type: 'object',
      name: 'layout',
      label: 'Page layout',
      fields: [
        {
          type: 'string',
          name: 'contentWidth',
          label: 'Page content width',
          description: 'Used by page content and sections set to Use global default.',
          options: options(siteStyleOptions.contentWidth),
        },
      ],
    },
    {
      type: 'object',
      name: 'buttons',
      label: 'Buttons',
      description: 'Custom colors override the palette for each button style. Clear a custom color to return to the palette.',
      fields: [
        { type: 'object', name: 'primary', label: 'Primary', fields: buttonFields },
        { type: 'object', name: 'secondary', label: 'Secondary', fields: buttonFields },
      ],
    },
    {
      type: 'object',
      name: 'navigation',
      label: 'Contact',
      fields: [
        {
          type: 'string',
          name: 'inquiryEmail',
          label: 'Inquiry email',
          description: 'Used by Contact sections when their own email field is empty.',
          ui: {
            validate: (value: unknown) => typeof value !== 'string' || !value.trim() || isInquiryEmail(value.trim())
              ? undefined
              : 'Enter an email address such as hello@example.com.',
          },
        },
      ],
    },
  ],
};
