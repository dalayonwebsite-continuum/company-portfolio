import { parseCopy } from './markdown-copy';
import { legacyTextBlocks, type PageSection } from './page-sections';
import { copyText, type RichCopy } from './rich-copy';
import { makeSitePageSlug } from './site-page-slug';

type Section = {
  section: PageSection;
  type?: string | null;
  review?: PageSection['reviewContent'];
};

export function sectionAnchors(sections: readonly Section[], { titleIndex, serviceFinderIndex, incomplete }: {
  titleIndex: number;
  serviceFinderIndex?: number;
  incomplete: (section: PageSection) => boolean;
}) {
  const anchorIds = new Map<number, string>();
  const rowAnchorIds = new Map<number, ReadonlyMap<number, string>>();
  const jumpLinks: { id: string; label: string }[] = [];
  const usedIds = new Set<string>();
  const firstContactIndex = sections.findIndex(({ type }) => type === 'contact');

  function registerJump(heading: RichCopy, existingId?: string) {
    const label = copyText(parseCopy(heading)).replace(/\s+/g, ' ');
    if (!label) return undefined;
    const base = 'section-' + (makeSitePageSlug(label) || 'heading');
    let id = existingId ?? base;
    for (let duplicate = 2; usedIds.has(id); duplicate++) id = base + '-' + duplicate;
    usedIds.add(id);
    jumpLinks.push({ id, label });
    return id;
  }

  sections.forEach(({ section, type, review }, index) => {
    const { layout } = section;
    if (index === serviceFinderIndex) registerJump('Find your solution', 'find-your-solution');
    if (index === titleIndex || !type || ['hero', 'slideshow', 'story', 'jumplinks'].includes(type) ||
      (type === 'contact' && index !== firstContactIndex) ||
      (type === 'marquee' && layout?.showMarqueeHeading !== true) ||
      (type === 'multicolumn' && layout?.showColumnHeading === false) ||
      (!review && incomplete(section))) return;

    if (type === 'multirow') {
      const ids = new Map<number, string>();
      section.rows?.forEach((row, rowIndex) => {
        const id = row && !row.hidden ? registerJump(row.heading) : undefined;
        if (id) ids.set(rowIndex, id);
      });
      if (ids.size) {
        rowAnchorIds.set(index, ids);
        return;
      }
      if (layout?.showRowHeading === false) return;
    }

    const heading = type === 'text' ? (section.blocks ?? legacyTextBlocks(section)).find((block) =>
      block && !block.hidden && copyText(block.heading) &&
      (block._template === 'heading' || block.__typename?.endsWith('BlocksHeading')))?.heading
      : copyText(section.heading) ? section.heading : review?.heading;
    const id = registerJump(heading, type === 'contact' ? 'contact' : undefined);
    if (id) anchorIds.set(index, id);
  });

  return { anchorIds, rowAnchorIds, jumpLinks };
}
