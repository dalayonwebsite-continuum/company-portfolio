import { getSectionType, type PageTemplate } from './page-sections';
import { copyText } from './rich-copy';

const intents = new Map([
  ['/shopify-builds/', 'Rebuild my store'],
  ['/shopify-management/', 'Manage campaigns and updates'],
  ['/shopify-cro/', 'Improve the buying experience'],
  ['/shopify-features/', 'Add custom functionality'],
]);

export type ServiceFinderOption = { label: string; href: string; intent: string };

export function serviceFinderOptions(page: PageTemplate, publishedPaths?: ReadonlySet<string>) {
  const columns = (page.sections ?? []).flatMap(section =>
    section && !section.hidden && getSectionType(section) === 'multicolumn' ? section.columns ?? [] : []);
  const services = new Map<string, ServiceFinderOption>();
  for (const column of columns) {
    const href = column?.primaryHref?.trim();
    const label = copyText(column?.heading).trim();
    if (!href || !label || column?.hidden || (publishedPaths && !publishedPaths.has(href))) continue;
    const intent = intents.get(href);
    if (intent && !services.has(href)) services.set(href, { label, href, intent });
  }
  return [...services.values()];
}
