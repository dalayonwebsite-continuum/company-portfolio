import { articleCategoryKey, filterArticleCategories } from './article-categories';
import { calBookingLink } from './cal-booking-link';
import type { EditorPage } from './editor-pages';
import { getMarqueeIcon } from './marquee';
import { copyText } from './rich-copy';
import { sectionImagePath } from './section-media';
import { getSectionType, type SectionType } from './page-sections';
import { internalLinkPath, isSiteLink } from './site-links';
import { getSocialProfileLabel, getSocialProfileUrl, isSocialProfileList, isSocialProfilePlaceholder } from './social-profiles';
import { getSectionVideo, type SectionVideo } from './video-media';

type Content = Record<string, unknown>;
export type PublishIssue = {
  priority: 'fix' | 'review';
  path: string;
  message: string;
  asset?: string;
  url?: string;
};

function record(value: unknown): Content {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Content : {};
}

function visibleItems(value: unknown): Content[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is Content => Boolean(entry && typeof entry === 'object' && !entry.hidden));
}

function image(value: unknown): value is string {
  return typeof value === 'string' && Boolean(sectionImagePath(value));
}

function hasCopy(node: Content, fields: string[]) {
  return fields.some((field) => Boolean(copyText(node[field])));
}

function hasCardContent(node: Content) {
  return hasCopy(node, ['heading', 'body', 'eyebrow', 'supportingText']) ||
    image(node.image) || image(node.mobileImage) ||
    hasLinkedAction(node, 'buttonLabel', 'primaryHref');
}

function hasLinkedAction(node: Content, labelField: string, hrefField: string) {
  const href = copyText(node[hrefField]);
  return Boolean(copyText(node[labelField]) && isSiteLink(href));
}

export function getIncompleteSectionMessage(value: unknown, page?: unknown): string | undefined {
  const section = record(value);
  switch (getSectionType(section as SectionType)) {
    case 'hero': {
      const media = record(section.media);
      const secondary = hasLinkedAction(record(section.buttons), 'secondaryLabel', 'secondaryHref');
      const legacyButton = copyText(section.buttonLabel) && !copyText(section.primaryHref);
      return hasCardContent(section) || legacyButton || secondary || image(media.image) || image(media.mobileImage)
        ? undefined : 'Add a hero image or text.';
    }
    case 'story': return hasCopy(record(page), ['body', 'summary']) ? undefined : 'Add the story or summary.';
    case 'booking': return calBookingLink(copyText(section.bookingUrl)) ? undefined : 'Add a valid Cal.com booking link.';
    case 'faq': return visibleItems(section.questions).some((item) => copyText(item.question) && copyText(item.answer))
      ? undefined : 'Add a complete question and answer.';
    case 'video': return getSectionVideo(record(section.video) as SectionVideo) ? undefined : 'Add a playable video file or URL.';
    case 'gallery': return visibleItems(section.photos).some((item) => image(item.image) || image(item.mobileImage))
      ? undefined : 'Add an image to the gallery.';
    case 'multicolumn': return visibleItems(section.columns).some(hasCardContent) ? undefined : 'Add content to a visible column.';
    case 'multirow': return visibleItems(section.rows).some(hasCardContent) ? undefined : 'Add content to a visible row.';
    case 'slideshow': return visibleItems(section.slides).some((item) =>
      image(item.image) || image(item.mobileImage) || hasCopy(item, ['heading', 'text']) || hasLinkedAction(item, 'buttonLabel', 'href'))
      ? undefined : 'Add content or an image to a visible slide.';
    case 'text': {
      const hasBlocks = Array.isArray(section.blocks)
        ? visibleItems(section.blocks).some((item) => hasCopy(item, ['heading', 'text']) || hasLinkedAction(item, 'label', 'href'))
        : hasCopy(section, ['heading', 'body', 'eyebrow', 'supportingText']);
      return hasBlocks ? undefined : 'Add text or a linked button.';
    }
    case 'image': return hasCardContent(section) ? undefined : 'Add an image or text.';
    case 'marquee': {
      const hasBlocks = Array.isArray(section.marqueeBlocks) ? visibleItems(section.marqueeBlocks).some((item) => {
        const kind = item._template ?? copyText(item.__typename).match(/Blocks(Text|Icon|Logo|Divider)$/)?.[1].toLowerCase();
        return kind === 'logo' || kind === 'divider' ||
          (kind === 'icon' && (image(item.image) || getMarqueeIcon(copyText(item.icon) || 'sparkle'))) ||
          (kind === 'text' && copyText(item.text));
      }) : visibleItems(section.marqueeItems).some((item) => image(item.image) || copyText(item.text));
      return hasBlocks ? undefined : 'Add marquee text, a logo, an icon, or a divider.';
    }
    case 'announcement': return visibleItems(section.messages).some((item) => Boolean(copyText(item.text))) || copyText(section.text)
      ? undefined : 'Add a visible announcement.';
    default: return undefined;
  }
}

export function hasTemplateContent(value: unknown) {
  const document = record(value);
  return visibleItems(document.sections).some((section) =>
    getSectionType(section as SectionType) !== 'jumplinks' && !getIncompleteSectionMessage(section, document));
}

const copyFields = ['title', 'heading', 'eyebrow', 'supportingText', 'text', 'caption', 'body', 'summary', 'label', 'buttonLabel', 'secondaryLabel', 'question', 'answer'];
// Review content is only rendered in the editor and saved preview, so scan public section lists directly.
const sectionLists = ['sections', 'slides', 'blocks', 'rows', 'columns', 'photos', 'questions', 'messages', 'links', 'socialLinks', 'marqueeBlocks', 'marqueeItems'];
const sampleCopy = /^(?:asdas(?:da)?|dsadsa|asdf+|lorem ipsum\b.*|announcement text \d+|example (?:blog post|case study)|add (?:your text|the approved company introduction) here\.?)$|\ba draft (?:for trying|you can use to try)\b|\breplace this draft with your post\b/i;

export function getPublishIssues(value: unknown, pages?: readonly EditorPage[], activePath?: string, validateNavigation = false) {
  const document = record(value);
  const issues: PublishIssue[] = [];
  const published = pages && new Set(pages.flatMap((page) => page.publishedUrl && page.path !== activePath ? [page.publishedUrl] : []));
  const activePage = pages?.find((page) => page.path === activePath);
  if (activePage && (activePage.url === '/_cms/home' || document.draft === false)) {
    const publicPath = activePage.url === '/_cms/home' ? '/' : activePage.url.replace(/^\/_cms(?:\/pages(?=\/))?/, '') + '/';
    published?.add(activePage.publishedUrl ?? publicPath);
  }

  function checkLink(node: Content, path: string, labelField: string, hrefField: string) {
    const href = copyText(node[hrefField]);
    const label = copyText(node[labelField]);
    const destination = internalLinkPath(href);
    const slide = /\.slides\.\d+$/.test(path);
    if (!href && label && (hrefField !== 'href' || path.includes('.links.') || node._template === 'button' || slide)) {
      issues.push({ priority: 'fix', path: path + '.' + hrefField, message: 'Choose a destination for “' + label + '”.' });
    } else if (!href && slide && node.linkSlide === true) {
      issues.push({ priority: 'fix', path: path + '.href', message: 'Choose a destination for the clickable slide.' });
    } else if (href && (!isSiteLink(href) || (destination && published && !published.has(destination)))) {
      issues.push({ priority: 'fix', path: path + '.' + hrefField, message: 'Check unavailable link ' + href + '.' });
    } else if (destination && pages?.some((page) => page.publishedUrl === destination && page.path !== activePath && page.hasContent === false)) {
      issues.push({ priority: 'fix', path: path + '.' + hrefField, message: 'This link leads to a page with no ready content.' });
    }
  }

  function inspect(node: Content, path: string, socialProfile = false) {
    for (const field of copyFields) {
      if (sampleCopy.test(copyText(node[field]))) issues.push({ priority: 'fix', path: path ? path + '.' + field : field, message: 'Replace sample copy in ' + field.replace(/([A-Z])/g, ' $1').toLowerCase() + '.' });
    }
    const asset = [node.image, node.mobileImage].find(image);
    if (asset && !copyText(node.alt)) {
      issues.push({ priority: 'review', path: path + '.alt', asset, message: 'Check image alt text. Describe any information the image conveys.' });
    }
    if (copyText(node.cover) && !copyText(node.coverAlt)) {
      issues.push({ priority: 'review', path: 'coverAlt', asset: copyText(node.cover), message: 'Check cover image alt text. Describe any information the image conveys.' });
    }
    const slide = /\.slides\.\d+$/.test(path);
    const type = getSectionType(node as SectionType);
    if (type === 'hero' && copyText(node.buttonLabel) && !copyText(node.primaryHref)) {
      checkLink({ ...node, primaryHref: '/work/' }, path, 'buttonLabel', 'primaryHref');
    } else if (!slide && type !== 'newsletter') {
      checkLink(node, path, 'buttonLabel', 'primaryHref');
    }
    if (socialProfile) {
      if (isSocialProfilePlaceholder(node.href)) return;
      const url = getSocialProfileUrl(node.href);
      if (!url) {
        issues.push({ priority: 'fix', path: path + '.href', message: 'Enter a full HTTPS profile URL without credentials.' });
      } else if (!getSocialProfileLabel(node, url)) {
        issues.push({ priority: 'fix', path: path + '.label', message: 'Add a label for this social profile.' });
      }
    } else {
      checkLink(node, path, slide ? 'buttonLabel' : 'label', 'href');
    }
    if (node.buttons) checkLink(record(node.buttons), path + '.buttons', 'secondaryLabel', 'secondaryHref');
    if (node.media) inspect(record(node.media), path + '.media');
    if (node.videoCaption) inspect(record(node.videoCaption), path + '.videoCaption');
    for (const field of sectionLists) {
      const list = node[field];
      if (!Array.isArray(list)) continue;
      list.forEach((value, index) => {
        if (!value || typeof value !== 'object' || value.hidden) return;
        const itemPath = [path, field, index].filter((part) => part !== '').join('.');
        if (field === 'sections') {
          const empty = getIncompleteSectionMessage(value, document);
          if (empty) issues.push({ priority: 'review', path: itemPath, message: empty });
          if (pages && ['work', 'listing', 'posts'].includes(value._template)) {
            const blog = value._template === 'posts';
            const entries = pages.filter((page) => page.publishedUrl && page.url.startsWith(blog ? '/_cms/blog/' : '/_cms/work/') &&
              (value._template !== 'work' || page.featured));
            const filter = blog ? value.blogCategoryFilter : value.projectCategoryFilter;
            if (!filterArticleCategories(entries, typeof filter === 'string' ? articleCategoryKey(filter) : undefined).length) {
              issues.push({ priority: 'review', path: itemPath, message: 'No published ' + (blog ? 'posts' : 'case studies') + ' match this section.' });
            }
          }
        }
        inspect(value, itemPath, isSocialProfileList(field, node._template));
      });
    }
  }

  inspect(document, '');
  if (validateNavigation && document.showInNavigation === true && document.draft === false && !hasTemplateContent(document)) {
    issues.push({ priority: 'fix', path: 'showInNavigation', message: 'This page is in navigation and needs visible content.' });
  }
  if (validateNavigation && activePath) {
    for (const page of pages ?? []) {
      if (page.path === activePath || !page.publishedUrl || !page.showInNavigation || page.hasContent !== false) continue;
      issues.push({ priority: 'fix', path: 'showInNavigation', url: page.url, message: '“' + page.name + '” is in navigation and needs visible content.' });
    }
  }
  return issues;
}
