import { articleCategoryKey, filterArticleCategories } from './article-categories';
import { calBookingLink } from './cal-booking-link';
import type { EditorPage } from './editor-pages';
import { getMarqueeIcon } from './marquee';
import { parseCopy } from './markdown-copy';
import { copyText, type RichCopy } from './rich-copy';
import { sectionAnchors } from './section-anchors';
import { sectionImagePath } from './section-media';
import { defaultStorySections, getSectionType, isImpactMetricValueReady, type PageTemplate, type SectionType } from './page-sections';
import { serviceFinderOptions } from './service-finder';
import { internalLinkPath, isSiteLink } from './site-links';
import { getSocialProfileLabel, getSocialProfileUrl, isSocialProfileList, isSocialProfilePlaceholder } from './social-profiles';
import { getSectionVideo, type SectionVideo } from './video-media';
import { getPolicyDefinition, getPolicyDocumentIssues } from './policies';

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
      const editorial = record(section.layout).imagePosition === 'editorial';
      const secondaryMedia = record(section.secondaryMedia);
      const partnerStrip = record(section.partnerStrip);
      const secondary = hasLinkedAction(record(section.buttons), 'secondaryLabel', 'secondaryHref');
      const legacyButton = copyText(section.buttonLabel) && !copyText(section.primaryHref);
      const content = editorial && section.reviewPreviewOnly !== false ? { ...section, supportingText: undefined } : section;
      const editorialMedia = editorial && (image(secondaryMedia.image) || image(secondaryMedia.mobileImage) ||
        image(partnerStrip.image) || image(partnerStrip.mobileImage) || copyText(partnerStrip.caption));
      return hasCardContent(content) || legacyButton || secondary || image(media.image) || image(media.mobileImage) || editorialMedia
        ? undefined : 'Add a hero image or text.';
    }
    case 'story': return hasCopy(record(page), ['body', 'summary']) ? undefined : 'Add the story or summary.';
    case 'booking': return calBookingLink(copyText(section.bookingUrl)) ? undefined : 'Add a valid Cal.com booking link.';
    case 'faq': return visibleItems(section.questions).some((item) => copyText(item.question) && copyText(item.answer))
      ? undefined : 'Add a complete question and answer.';
    case 'video': return getSectionVideo(record(section.video) as SectionVideo) ? undefined : 'Add a playable video file or URL.';
    case 'gallery': return visibleItems(section.photos).some((item) => image(item.image) || image(item.mobileImage))
      ? undefined : 'Add an image to the gallery.';
    case 'multicolumn': return visibleItems(section.columns).some((item) => hasCardContent(item) ||
      (['editorialService', 'editorialGoals'].some((style) => style === record(section.layout).columnAppearance) &&
        visibleItems(item.highlights).some((highlight) => hasCopy(highlight, ['text']))))
      ? undefined : 'Add content to a visible column.';
    case 'multirow': return visibleItems(section.rows).some(hasCardContent) ? undefined : 'Add content to a visible row.';
    case 'principles': return visibleItems(section.principles).some((item) => hasCopy(item, ['heading', 'body']))
      ? undefined : 'Add text to a visible principle.';
    case 'impact': return hasCardContent(section) || visibleItems(section.metrics).some((item) => hasCopy(item, ['value', 'label']))
      ? undefined : 'Add an impact introduction, map or metric.';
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

// Match the anchors visitors actually receive, using the same allocation as HomeSections.
export function getPublishedAnchors(value: unknown, publicPath?: string, publishedPaths?: ReadonlySet<string>) {
  const document = record(value) as PageTemplate;
  const article = Boolean(publicPath && /^\/(?:work|blog)\/.+/.test(publicPath));
  const template: NonNullable<PageTemplate['sections']> = document.sections ?? (article ? defaultStorySections : []);
  const sections = template.flatMap((section, sectionIndex) => {
    if (!section || section.hidden) return [];
    const type = getSectionType(section);
    if (type !== 'story' && getIncompleteSectionMessage(section, document)) return [];
    return [{ section, sectionIndex, type }];
  });
  const storyIndex = article ? sections.findIndex(({ type }) => type === 'story') : -1;
  const titleIndex = storyIndex >= 0 ? storyIndex : sections.findIndex(({ type }) => ['hero', 'listing', 'posts'].includes(type ?? ''));
  const serviceFinderIndex = publicPath === '/services/' && serviceFinderOptions(document, publishedPaths).length > 1
    ? sections.findLastIndex(({ type }) => type !== 'jumplinks') : undefined;
  const { jumpLinks } = sectionAnchors(sections, { titleIndex, serviceFinderIndex,
    incomplete: (section) => Boolean(getIncompleteSectionMessage(section, document)) });
  const ids = new Set(['site-main', ...jumpLinks.map(({ id }) => id)]);
  // The first contact form has this ID even when its heading is blank.
  const firstContactIndex = sections.findIndex(({ type }) => type === 'contact');
  if (firstContactIndex >= 0) ids.add('contact');
  // The finder and form controls also have stable, linkable IDs.
  if (serviceFinderIndex !== undefined) ['find-your-solution', 'finder-heading', 'service-need'].forEach((id) => ids.add(id));
  sections.forEach(({ section, sectionIndex, type }, index) => {
    if (type === 'contact') {
      const prefix = 'contact-field-' + (sectionIndex + 1) + '-';
      ['name', 'email', 'message'].forEach((field) => ids.add(prefix + field));
      if (copyText(section.heading)) ids.add(prefix + 'heading');
      if (section.form?.showPhone !== false) ids.add(prefix + 'phone');
      if (publicPath === '/contact/' && index === firstContactIndex) ids.add(prefix + 'store-url');
    }
    if (type === 'newsletter') {
      const id = 'newsletter-email-' + sectionIndex;
      ids.add(id);
      if (copyText(section.heading)) ids.add(id + '-heading');
    }
  });
  return [...ids];
}

const copyFields = ['title', 'heading', 'eyebrow', 'supportingText', 'text', 'caption', 'body', 'summary', 'label', 'buttonLabel', 'secondaryLabel', 'question', 'answer'];
// Review content is only rendered in the editor and saved preview, so scan public section lists directly.
const sectionLists = ['sections', 'slides', 'blocks', 'rows', 'columns', 'principles', 'highlights', 'photos', 'questions', 'messages', 'links', 'socialLinks', 'marqueeBlocks', 'marqueeItems'];
const sampleCopy = /^(?:asdas(?:da)?|dsadsa|asdf+|lorem ipsum\b.*|announcement text \d+|example (?:blog post|case study)|add (?:your text|the approved company introduction) here\.?)$|\ba draft (?:for trying|you can use to try)\b|\breplace this draft with your post\b|\bproposed section\b|\bplanning direction\s*:|\bdraft for approval\b|\bthis draft (?:outlines|shows)\b|\bneeds to be confirmed before publication\b|\b(?:outcomes|content) pending approval\b/i;

function richLinks(value: unknown) {
  // Tina saves Rich text as a tree, but older Markdown content is still supported.
  if (typeof value === 'string') {
    if (!/[\[<]/.test(value)) return [];
    value = parseCopy(value as RichCopy);
  }
  const urls = new Set<string>();
  function visit(child: unknown) {
    if (Array.isArray(child)) return child.forEach(visit);
    const node = record(child);
    if (node.type === 'a' && typeof node.url === 'string') urls.add(node.url.trim());
    if (Array.isArray(node.children)) node.children.forEach(visit);
  }
  visit(value);
  return [...urls];
}

export function getPublishIssues(value: unknown, pages?: readonly EditorPage[], activePath?: string, validateNavigation = false, managedPolicyLinks = false) {
  const document = record(value);
  const issues: PublishIssue[] = [];
  const published = pages && new Set(pages.flatMap((page) => page.publishedUrl && page.path !== activePath ? [page.publishedUrl] : []));
  const activePage = pages?.find((page) => page.path === activePath);
  const policy = getPolicyDefinition(activePath);
  const policyDocumentIssues = policy ? getPolicyDocumentIssues(document, activePath) : [];
  const policyLegalIssues = policy ? activePage?.policyLegalIssues ?? [] : [];
  for (const message of policyDocumentIssues) issues.push({ priority: 'fix', path: 'policy', message });
  for (const message of policyLegalIssues) issues.push({ priority: 'fix', path: 'policy', url: '/_cms/settings?group=legal', message });
  const publicPath = activePage && (activePage.publishedUrl ?? (activePage.url === '/_cms/home' ? '/' : activePage.url.replace(/^\/_cms(?:\/pages(?=\/))?/, '') + '/'));
  if (activePage && (activePage.url === '/_cms/home' || document.draft === false) &&
      !policyDocumentIssues.length && !policyLegalIssues.length) {
    if (publicPath) published?.add(publicPath);
  }
  const currentAnchors = activePath ? getPublishedAnchors(document, publicPath, published) : undefined;

  function checkDestination(href: string, fieldPath: string, richText = false) {
    const error = (message: string) => issues.push({ priority: 'fix', path: fieldPath, message });
    if (!href) return error('Check unavailable link (empty).');
    let target = href;
    if (richText) {
      if (/^(?:mailto|tel):\S+$/i.test(target) && URL.canParse(target)) return;
      // Markdown can contain relative destinations, including links to uploaded assets.
      if (publicPath && !/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(target)) {
        const relative = new URL(target, 'https://example.invalid' + publicPath);
        target = relative.pathname + relative.search + relative.hash;
      }
    }
    if (!target || !isSiteLink(target)) return error('Check unavailable link ' + (href || '(empty)') + '.');
    const destination = internalLinkPath(target);
    if (managedPolicyLinks && getPolicyDefinition(destination)) return;
    if (richText && destination && /\/[^/]+\.[a-z0-9]{1,8}\/$/i.test(destination)) return;
    if (destination && published && !published.has(destination)) return error('Check unavailable link ' + href + '.');
    if (destination && pages?.some((page) => page.publishedUrl === destination && page.path !== activePath && page.hasContent === false)) {
      return error('This link leads to a page with no ready content.');
    }
    if (!target.startsWith('#') && !destination) return;
    const fragment = target.split('#').slice(1).join('#').split(':~:', 1)[0];
    if (!fragment || fragment.toLowerCase() === 'top') return;
    let anchor: string;
    try { anchor = decodeURIComponent(fragment); } catch { return error('Check unavailable section link ' + href + '.'); }
    const anchors = !destination || destination === publicPath ? currentAnchors : pages?.find((page) => page.publishedUrl === destination)?.anchors;
    if (anchors && !anchors.includes(anchor)) return error('Check unavailable section link ' + href + '.');
    // A same-page link in a shared header/footer must work on every published page.
    if (!destination && !activePath && pages?.some((page) => page.publishedUrl && page.anchors && !page.anchors.includes(anchor))) {
      return error('This shared section link is unavailable on some published pages: ' + href + '.');
    }
  }

  function checkLink(node: Content, path: string, labelField: string, hrefField: string) {
    const href = copyText(node[hrefField]);
    const label = copyText(node[labelField]);
    const slide = /\.slides\.\d+$/.test(path);
    if (!href && label && (hrefField !== 'href' || path.includes('.links.') || node._template === 'button' || slide)) {
      issues.push({ priority: 'fix', path: path + '.' + hrefField, message: 'Choose a destination for “' + label + '”.' });
    } else if (!href && slide && node.linkSlide === true) {
      issues.push({ priority: 'fix', path: path + '.href', message: 'Choose a destination for the clickable slide.' });
    } else if (href) checkDestination(href, path + '.' + hrefField);
  }

  function inspect(node: Content, path: string, socialProfile = false, decorativeImage = false) {
    const type = getSectionType(node as SectionType);
    const editorial = type === 'hero' && record(node.layout).imagePosition === 'editorial';
    const reviewPreviewOnly = editorial && node.reviewPreviewOnly !== false;
    if (reviewPreviewOnly && copyText(node.supportingText)) {
      issues.push({ priority: 'review', path: [path, 'supportingText'].filter(Boolean).join('.'), message: 'Verify the editorial review claim before disabling its preview-only setting.' });
    }
    if (getSectionType(node as SectionType) === 'multicolumn' && record(node.layout).columnAppearance === 'editorialWork' &&
      record(node.reviewContent).enabled === true && visibleItems(record(node.reviewContent).columns).length) {
      issues.push({ priority: 'review', path: [path, 'reviewContent'].filter(Boolean).join('.'), message: 'Confirm permission to publish the selected work preview cards before moving approved client content into the public columns.' });
    }
    if (type === 'impact') {
      if ([node.image, node.mobileImage].some(image) && node.mapPreviewOnly !== false) {
        issues.push({ priority: 'review', path: path + '.mapPreviewOnly', message: 'Verify the map content and publication approval before disabling its preview-only setting.' });
      }
      if (Array.isArray(node.metrics)) node.metrics.forEach((item, index) => {
        if (!item || typeof item !== 'object' || item.hidden) return;
        const metricPath = path + '.metrics.' + index;
        if (!copyText(item.label)) issues.push({ priority: 'review', path: metricPath + '.label', message: 'Add a label for this impact metric.' });
        if (!isImpactMetricValueReady(item.value)) {
          issues.push({ priority: 'review', path: metricPath + '.value', message: 'Replace the impact placeholder with a verified figure and approve it before publication.' });
        } else if (item.previewOnly !== false) {
          issues.push({ priority: 'review', path: metricPath + '.previewOnly', message: 'Approve the verified impact metric before disabling its preview-only setting.' });
        }
      });
    }
    for (const field of copyFields) {
      if (field === 'supportingText' && reviewPreviewOnly) continue;
      const fieldPath = [path, field].filter(Boolean).join('.');
      if (sampleCopy.test(copyText(node[field]))) issues.push({ priority: 'fix', path: fieldPath, message: 'Replace unfinished or sample copy in ' + field.replace(/([A-Z])/g, ' $1').toLowerCase() + '.' });
      for (const href of richLinks(node[field])) checkDestination(href, fieldPath, true);
    }
    const asset = [node.image, node.mobileImage].find(image);
    if (asset && !decorativeImage && !(type === 'impact' && node.mapDecorative !== false) && !copyText(node.alt)) {
      issues.push({ priority: 'review', path: path + '.alt', asset, message: 'Check image alt text. Describe any information the image conveys.' });
    }
    if (copyText(node.cover) && !copyText(node.coverAlt)) {
      issues.push({ priority: 'review', path: 'coverAlt', asset: copyText(node.cover), message: 'Check cover image alt text. Describe any information the image conveys.' });
    }
    const slide = /\.slides\.\d+$/.test(path);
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
    if (node.media) inspect(record(node.media), path + '.media', false,
      type === 'multicolumn' && record(node.layout).columnAppearance === 'editorialService');
    if (editorial && node.secondaryMedia) inspect(record(node.secondaryMedia), path + '.secondaryMedia');
    if (editorial && node.partnerStrip) inspect(record(node.partnerStrip), path + '.partnerStrip');
    if (node.videoCaption) inspect(record(node.videoCaption), path + '.videoCaption');
    for (const field of sectionLists) {
      const list = node[field];
      if (!Array.isArray(list)) continue;
      list.forEach((value, index) => {
        if (!value || typeof value !== 'object' || value.hidden || value.previewOnly) return;
        const itemPath = [path, field, index].filter((part) => part !== '').join('.');
        if (field === 'columns' && type === 'multicolumn' && ['editorialTechnical', 'editorialProcess'].includes(String(record(node.layout).columnAppearance))) {
          if (record(node.layout).columnAppearance === 'editorialTechnical' && !image(value.image) && !image(value.mobileImage)) {
            issues.push({ priority: 'review', path: itemPath + '.image', message: 'Add the approved technical support capability photo.' });
          }
          if ((image(value.iconImage) || typeof value.processIcon === 'string' && value.processIcon !== 'none') &&
            value.iconDecorative === false && !copyText(value.iconAlt)) {
            issues.push({ priority: 'review', path: itemPath + '.iconAlt', asset: value.iconImage, message: 'Describe the meaningful icon or mark it decorative.' });
          }
        }
        if (field === 'columns' && type === 'multicolumn' && record(node.layout).columnAppearance === 'editorialTeam') {
          if (!copyText(value.heading)) {
            issues.push({ priority: 'review', path: itemPath + '.heading', message: 'Add a role caption for this team portrait.' });
          }
          if (!image(value.image) && !image(value.mobileImage)) {
            issues.push({ priority: 'review', path: itemPath + '.image', message: 'Add the team portrait.' });
          }
        }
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
