import { contentPath } from '../src/lib/editor-pages';
import { copyDefault } from './rich-copy';

const sections = {
  hero: ['Banners', 'Introduce the page with a heading, image, and link.'],
  slideshow: ['Banners', 'Show several image banners with separate mobile images.'],
  jumplinks: ['Navigation', 'Automatically link to visible section headings on this page.'],
  marquee: ['Text', 'Scroll text, icons, or logos across the page.'],
  text: ['Text', 'Combine headings, rich text, and buttons.'],
  faq: ['Text', 'Show expandable questions and answers.'],
  multicolumn: ['Text', 'Arrange cards in a responsive grid.'],
  multirow: ['Storytelling', 'Repeat image and text rows.'],
  image: ['Storytelling', 'Pair an image with copy and an optional link.'],
  principles: ['Storytelling', 'Pair a portrait image with a numbered list of principles and an optional button.'],
  impact: ['Storytelling', 'Show evidence metrics with an optional map and preview-only approvals.'],
  video: ['Storytelling', 'Show an uploaded video or an embed.'],
  gallery: ['Storytelling', 'Display a group of images with captions.'],
  story: ['Storytelling', 'Display the current blog post or case study content.'],
  work: ['Collections', 'Display selected published case studies.'],
  listing: ['Collections', 'List published case studies.'],
  posts: ['Storytelling', 'Show published posts in a grid, carousel, or editorial layout.'],
  contact: ['Forms', 'Collect project enquiries.'],
  booking: ['Forms', 'Let visitors request a meeting from your Cal.com calendar.'],
  newsletter: ['Forms', 'Collect email addresses.'],
  announcement: ['Header', 'Display short messages above the main navigation.'],
  header: ['Header', 'Show the site brand and main navigation.'],
  footer: ['Footer', 'Show the site brand, footer menus, and contact details.'],
  utilities: ['Footer', 'Display copyright, policy links, and social links.'],
} satisfies Record<string, [string, string]>;

export function sectionPickerDetails(type: string, area: string) {
  if (area === 'Footer' && type === 'text') return ['Footer', 'Add a short text section to the footer.'];
  return sections[type as keyof typeof sections] ?? ['', ''];
}

export function startingLayout(formId: string, existing: Array<{ _template?: string } | null>) {
  const path = contentPath(formId);
  const nonempty = existing.filter(Boolean);
  if (path?.startsWith('src/content/site-pages/') && !nonempty.length) {
    return {
      label: 'Services layout',
      sections: [
        { _template: 'text', heading: copyDefault('How we help'), blocks: [{ _template: 'heading', heading: copyDefault('How we help') }] },
        { _template: 'multicolumn', heading: copyDefault('Our services'), columns: [{}, {}, {}],
          layout: { showColumnHeading: true, desktopColumns: '3', mobileColumns: '1' } },
        { _template: 'multirow', heading: copyDefault('How we work'), rows: [{}] },
        { _template: 'contact', heading: copyDefault('Start a project') },
      ],
    };
  }
  if (path?.startsWith('src/content/projects/') && nonempty.every((section) => section?._template === 'story')) {
    return {
      label: 'Case study layout',
      sections: [
        ...(!nonempty.length ? [{ _template: 'story' }] : []),
        { _template: 'multirow', heading: copyDefault('The approach'), rows: [{}] },
        { _template: 'text', heading: copyDefault('Outcomes'), blocks: [{ _template: 'heading', heading: copyDefault('Outcomes') }] },
        { _template: 'gallery', heading: copyDefault('Project evidence') },
      ],
    };
  }
}
