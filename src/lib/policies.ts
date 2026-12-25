import { copyText } from './rich-copy';
import { isInquiryEmail } from './site-links';

export const policyDefinitions = [
  { id: 'privacy-policy', label: 'Privacy Policy', path: '/privacy-policy/',
    documentPath: 'src/content/site-pages/privacy-policy.json', previewPath: '/_cms/pages/privacy-policy', contactField: 'privacyContact' },
  { id: 'terms', label: 'Terms & Conditions', path: '/terms/',
    documentPath: 'src/content/site-pages/terms.json', previewPath: '/_cms/pages/terms', contactField: 'legalContact' },
] as const;

export function getPolicyDefinition(idOrPath: unknown) {
  if (typeof idOrPath !== 'string') return undefined;
  const path = idOrPath.split(/[?#]/, 1)[0].replace(/\\/g, '/').replace(/\/$/, '');
  return policyDefinitions.find((policy) =>
    [policy.id, policy.id + '.json', policy.path.slice(0, -1), policy.documentPath, policy.previewPath].includes(path));
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function dateIsValid(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const reviewCopy = /\bowner review required\b|\bdraft for approval\b|\bthis draft (?:outlines|shows)\b|\b(?:needs?|required) to be confirmed before publication\b|\[(?:owner|confirm|insert|placeholder)\b/i;

export function getPolicyLegalIssues(legalSettings: unknown, idOrPath: unknown): string[] {
  const policy = getPolicyDefinition(idOrPath);
  if (!policy) return [];
  const legal = record(legalSettings);
  const issues = [];
  if (!copyText(legal.companyName)) issues.push('Confirm the registered company name.');
  if (!copyText(legal.registeredAddress)) issues.push('Confirm the registered address.');
  if (!isInquiryEmail(copyText(legal[policy.contactField]))) {
    issues.push('Confirm a valid ' + (policy.id === 'terms' ? 'legal' : 'privacy') + ' contact email.');
  }
  if (!copyText(legal.jurisdiction)) issues.push('Confirm the governing jurisdiction.');
  return issues;
}

export function getPolicyDocumentIssues(document: unknown, idOrPath: unknown): string[] {
  if (!getPolicyDefinition(idOrPath)) return [];
  const data = record(document);
  const issues = [];
  const dates = record(data.policy);
  if (!dateIsValid(dates.effectiveDate)) issues.push('Set a valid effective date.');
  if (!dateIsValid(dates.lastReviewedDate)) issues.push('Set a valid last review date.');
  let hasBody = false;
  let hasReviewCopy = false;
  function inspect(value: unknown, isBody = false, visible = true) {
    if (Array.isArray(value)) {
      value.forEach((child) => inspect(child, isBody, visible));
      return;
    }
    if (!value || typeof value !== 'object') return;
    const node = record(value);
    const bodySection = isBody || node._template === 'text' || String(node.__typename).endsWith('SectionsText');
    const rendered = visible && !node.hidden && !node.previewOnly;
    for (const field of ['heading', 'title', 'eyebrow', 'supportingText', 'body', 'text', 'summary']) {
      const copy = copyText(node[field]);
      if (reviewCopy.test(copy)) hasReviewCopy = true;
      if (rendered && bodySection && ['body', 'text'].includes(field) && copy) hasBody = true;
    }
    for (const list of ['sections', 'blocks', 'rows', 'columns', 'slides']) {
      inspect(node[list], bodySection, rendered);
    }
  }
  inspect(data);
  // A legal page needs actual body copy beyond its cover heading.
  if (!hasBody) issues.push('Add the written policy body.');
  if (hasReviewCopy) issues.push('Resolve all owner-review notes and draft wording in the policy.');
  return issues;
}

export function getPolicyReviewIssues(document: unknown, legalSettings: unknown, idOrPath: unknown) {
  return [...getPolicyLegalIssues(legalSettings, idOrPath), ...getPolicyDocumentIssues(document, idOrPath)];
}

export function isPolicyReady(document: unknown, legalSettings: unknown, idOrPath: unknown) {
  return Boolean(getPolicyDefinition(idOrPath) && record(document).draft === false &&
    getPolicyReviewIssues(document, legalSettings, idOrPath).length === 0);
}
