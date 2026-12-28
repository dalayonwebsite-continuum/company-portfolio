import { z } from 'astro/zod';
import { isContactFormName } from '../lib/site-forms';
import { isNewsletterFormName } from '../lib/newsletter-form.mjs';
import { newsletterConsentDisposition, retentionDate, retentionReferencePattern, type NewsletterConsent, type RetentionStatus } from '../lib/privacy-retention';
import { klaviyoListSettings } from './klaviyo-status';
import { providerApiVersions } from '../lib/provider-compatibility.mjs';

const pageSize = 25;
const overviewPageSize = 100;
const siteIdentifier = /^[a-z\d][a-z\d.-]{0,127}$/i;
const formIdentifier = /^[a-z\d_-]{1,128}$/i;
const nullableText = z.string().nullish();

const klaviyoPage = z.object({
  data: z.array(z.object({
    attributes: z.object({
      first_name: nullableText,
      last_name: nullableText,
      email: nullableText,
      joined_group_at: nullableText,
      subscriptions: z.object({ email: z.object({ marketing: z.object({
        consent: nullableText,
        can_receive_email_marketing: z.boolean().nullish(),
        suppression: z.array(z.unknown()).nullish(),
        list_suppressions: z.array(z.object({ list_id: nullableText })).nullish(),
      }).nullish() }).nullish() }).nullish(),
    }),
  })),
  links: z.object({ next: nullableText, prev: nullableText }).nullish(),
});

const netlifyForms = z.array(z.object({
  id: z.string(),
  name: z.string(),
  fields: z.array(z.object({ name: z.string(), type: nullableText })).nullish().catch(undefined),
}));
const netlifySubmissions = z.array(z.object({
  id: z.string(),
  name: nullableText,
  email: nullableText,
  body: nullableText,
  created_at: nullableText,
  data: z.object({ name: nullableText, email: nullableText, phone: nullableText, message: nullableText }).catchall(z.unknown()).nullish(),
}));

type ActivityRecord = { name: string; email: string; date?: string };
export type ContactRecord = ActivityRecord & { id: string; phone?: string; storeUrl?: string; message?: string; formName: string };
export type ContactFolder = 'inbox' | 'spam' | 'archive' | 'trash';
type FormsFolder = Extract<ContactFolder, 'inbox' | 'spam'>;
export type ActivityPage<Record = ActivityRecord> = { records: Record[]; notice?: string; previous?: string; next?: string };

function status(notice: string): ActivityPage<never> {
  return { records: [], notice };
}

function dateText(value: string | null | undefined) {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? undefined : date.toISOString();
}

function pageCursor(value?: string | null) {
  return value && value.length <= 2048 ? value : undefined;
}

function klaviyoCursor(link?: string | null) {
  return link && URL.canParse(link) ? pageCursor(new URL(link).searchParams.get('page[cursor]')) : undefined;
}

async function getJson(url: URL | string, headers: HeadersInit, signal = AbortSignal.timeout(6_000)) {
  const response = await fetch(url, { headers, redirect: 'error', signal });
  if (!response.ok) throw new Error(`Website Activity provider returned HTTP ${response.status}.`);
  const body: unknown = await response.json();
  return { body, link: response.headers.get('link') };
}

export function newsletterListSettings() {
  const { apiKey, listId } = klaviyoListSettings();
  return apiKey && listId && /^[\w-]{1,64}$/.test(listId) ? { apiKey, listId } : undefined;
}
type NewsletterList = NonNullable<ReturnType<typeof newsletterListSettings>>;

async function getNewsletterPage({ apiKey, listId }: NewsletterList, cursor?: string | null,
  options?: { joinedAfter: number; signal: AbortSignal },
) {
  const url = new URL(`https://a.klaviyo.com/api/lists/${listId}/profiles`);
  url.search = new URLSearchParams({
    'fields[profile]': options ? 'email,subscriptions' : 'email,first_name,last_name,joined_group_at,subscriptions',
    'additional-fields[profile]': 'subscriptions',
    'page[size]': String(options ? overviewPageSize : pageSize),
    sort: '-joined_group_at',
  }).toString();
  if (options) url.searchParams.set('filter', `greater-than(joined_group_at,${new Date(options.joinedAfter).toISOString()})`);
  const current = pageCursor(cursor);
  if (current) url.searchParams.set('page[cursor]', current);

  const { body } = await getJson(url, {
    Authorization: 'Klaviyo-API-Key ' + apiKey,
    Accept: 'application/vnd.api+json',
    revision: providerApiVersions.klaviyo,
  }, options?.signal);
  const { data, links } = klaviyoPage.parse(body);
  const records = data.flatMap(({ attributes: profile }) => {
    const marketing = profile.subscriptions?.email?.marketing;
    const email = profile.email?.trim();
    if (!email || marketing?.consent !== 'SUBSCRIBED' || marketing.can_receive_email_marketing !== true ||
      marketing.suppression?.length || marketing.list_suppressions?.some(({ list_id }) => list_id === listId)) return [];
    return [{ email, name: [profile.first_name?.trim(), profile.last_name?.trim()].filter(Boolean).join(' '),
      date: dateText(profile.joined_group_at) }];
  });
  return { records, next: klaviyoCursor(links?.next), previous: klaviyoCursor(links?.prev) };
}

export async function getNewsletterActivity(cursor?: string | null): Promise<ActivityPage> {
  const settings = newsletterListSettings();
  if (!settings) return status('Configure the newsletter list ID and private Klaviyo key in Netlify to view subscribers.');

  try {
    const current = pageCursor(cursor);
    const { records, next, previous } = await getNewsletterPage(settings, current);
    return { records, next: next === current ? undefined : next, previous: previous === current ? undefined : previous };
  } catch {
    return status('Klaviyo could not load the newsletter list. Check the connection and the key’s Lists and Profiles read access, then try again.');
  }
}

export async function countNewNewsletterSubscribers(settings: NewsletterList, joinedAfter: number) {
  const options = { joinedAfter, signal: AbortSignal.timeout(6_000) };
  const profiles = new Set<string>();
  const pages = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await getNewsletterPage(settings, cursor, options);
    for (const { email } of page.records) profiles.add(email.toLowerCase());
    cursor = page.next;
    if (cursor && pages.has(cursor)) throw new Error('Klaviyo returned a repeated subscribers page.');
    if (cursor) pages.add(cursor);
  } while (cursor);
  return profiles.size;
}

const contactLoadError = 'Netlify could not load contact inquiries. Check the project and Forms API connection, then try again.';

export function contactSiteId() {
  return process.env.NETLIFY_FORMS_SITE_ID?.trim() || 'dalayon-website-continuum.netlify.app';
}

function contactPageNumber(page: string | null) {
  return page && /^[1-9]\d{0,5}$/.test(page) ? Number(page) : 1;
}

type NetlifyForm = z.infer<typeof netlifyForms>[number];
type NetlifySubmission = z.infer<typeof netlifySubmissions>[number];
type FormAccess = { id: string; headers: HeadersInit };

async function siteForms(siteId: string, token: string, signal?: AbortSignal) {
  const headers = { Authorization: 'Bearer ' + token, Accept: 'application/json' };
  const { body } = await getJson(`https://api.netlify.com/api/v1/sites/${siteId}/forms`, headers, signal);
  return { forms: netlifyForms.parse(body), headers };
}

type ContactFormAccess = FormAccess & { name: string };

async function contactForms(): Promise<ContactFormAccess[] | { notice: string }> {
  const token = process.env.NETLIFY_FORMS_API_TOKEN?.trim();
  const siteId = contactSiteId();
  if (!token) return { notice: 'Set NETLIFY_FORMS_API_TOKEN in Netlify to view contact inquiries here.' };
  if (!siteIdentifier.test(siteId)) return { notice: 'Check the configured Netlify project ID.' };
  try {
    const { forms, headers } = await siteForms(siteId, token);
    const contacts = forms.filter(({ name }) => isContactFormName(name));
    if (!contacts.length) return { notice: 'Netlify has no contact forms for this project yet.' };
    return contacts.map(({ id, name }) => {
      if (!formIdentifier.test(id)) throw new Error('Netlify returned an invalid form ID.');
      return { id, name, headers };
    });
  } catch {
    return { notice: contactLoadError };
  }
}

async function formPage(form: FormAccess, page: number, folder: FormsFolder, size: number, signal: AbortSignal) {
  const url = new URL(`https://api.netlify.com/api/v1/forms/${form.id}/submissions`);
  url.search = new URLSearchParams({ page: String(page), per_page: String(size) }).toString();
  if (folder === 'spam') url.searchParams.set('state', 'spam');
  const { body, link } = await getJson(url, form.headers, signal);
  const records = netlifySubmissions.parse(body);
  const hasNext = link ? /;\s*rel="next"/i.test(link) : records.length >= size;
  return { records, hasNext };
}

export type RetentionFormRecord = { id: string; email: string; date?: string; folder: FormsFolder };
export type RetentionFormScan = { records: RetentionFormRecord[]; status: RetentionStatus; message: string };

// Read only a bounded inventory of the actual website form submissions. A full scan can be
// completed in the provider's dashboard; capped, invalid and failed results are explicit.
export async function getRetentionFormRecords(signal: AbortSignal): Promise<Record<'inquiries' | 'newsletter', RetentionFormScan>> {
  const token = process.env.NETLIFY_FORMS_API_TOKEN?.trim();
  const siteId = contactSiteId();
  function unavailable(message: string) {
    const source: RetentionFormScan = { records: [], status: 'unavailable', message };
    return { inquiries: source, newsletter: source };
  }
  if (!token || !siteIdentifier.test(siteId)) return unavailable('Configure the Netlify Forms connection to read website submissions.');
  try {
    const { forms, headers } = await siteForms(siteId, token, signal);
    async function scan(matches: NetlifyForm[]): Promise<RetentionFormScan> {
      if (!matches.length) return { records: [], status: 'unavailable', message: 'No matching website forms were available in Netlify.' };
      const maxForms = 6;
      const maxPages = 2;
      const maxRecords = 400;
      let partial = matches.length > maxForms;
      let completed = 0;
      const records = new Map<string, RetentionFormRecord>();
      const tasks = matches.slice(0, maxForms).flatMap(form => (['inbox', 'spam'] as const).map(folder => ({ form, folder })));
      for (let offset = 0; offset < tasks.length; offset += 3) {
        if (signal.aborted || records.size >= maxRecords) { partial = true; break; }
        await Promise.all(tasks.slice(offset, offset + 3).map(async ({ form, folder }) => {
          if (!formIdentifier.test(form.id)) { partial = true; return; }
          try {
            for (let page = 1; page <= maxPages; page++) {
              const { records: entries, hasNext } = await formPage({ id: form.id, headers }, page, folder, overviewPageSize, signal);
              completed++;
              for (const entry of entries) {
                if (!retentionReferencePattern.test(entry.id)) { partial = true; continue; }
                if (records.size >= maxRecords && !records.has(entry.id)) { partial = true; break; }
                records.set(entry.id, {
                  id: entry.id, email: entry.data?.email?.trim() || entry.email?.trim() || '',
                  date: retentionDate(entry.created_at), folder,
                });
              }
              if (!hasNext) break;
              if (page === maxPages || records.size >= maxRecords) { partial = true; break; }
            }
          } catch { partial = true; }
        }));
      }
      const status: RetentionStatus = partial ? (completed ? 'partial' : 'unavailable') : 'available';
      return { records: [...records.values()], status, message: status === 'unavailable'
        ? 'Netlify could not load the selected website forms.'
        : status === 'partial' ? 'The bounded scan did not cover all Netlify form submissions. Continue in Netlify Forms.'
          : 'Netlify verified and spam form submissions within the configured scope were scanned.' };
    }
    const [inquiries, newsletter] = await Promise.all([
      scan(forms.filter(({ name }) => isContactFormName(name))),
      scan(forms.filter(({ name }) => isNewsletterFormName(name))),
    ]);
    return { inquiries, newsletter };
  } catch { return unavailable('Netlify could not load the website forms. Check the Forms API connection.'); }
}

// A lookup by exact email includes consent and suppression, unlike list membership alone.
// Only the result classification is returned. No email or profile details enter the inventory.
export async function getRetentionNewsletterConsent(email: string, signal: AbortSignal): Promise<NewsletterConsent> {
  const settings = newsletterListSettings();
  const normalized = email.trim().toLowerCase();
  if (!settings || normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) return 'unknown';
  try {
    const url = new URL('https://a.klaviyo.com/api/profiles');
    url.search = new URLSearchParams({ filter: `equals(email,${JSON.stringify(normalized)})`,
      'fields[profile]': 'email,subscriptions', 'additional-fields[profile]': 'subscriptions' }).toString();
    const { body } = await getJson(url, {
      Authorization: 'Klaviyo-API-Key ' + settings.apiKey, Accept: 'application/vnd.api+json', revision: providerApiVersions.klaviyo,
    }, signal);
    const { data, links } = klaviyoPage.parse(body);
    const exact = data.filter(({ attributes }) => attributes.email?.trim().toLowerCase() === normalized);
    const marketing = exact.flatMap(({ attributes }) => attributes.subscriptions?.email?.marketing ?? []);
    const consent = newsletterConsentDisposition(marketing);
    if (consent === 'preserve') return consent;
    return links?.next || exact.length !== data.length || marketing.length !== exact.length ? 'unknown' : consent;
  } catch { return 'unknown'; }
}

export async function findContact(id: string, includeSpam = false) {
  const forms = await contactForms();
  if ('notice' in forms) return { notice: forms.notice };
  try {
    const record = (await allContacts(forms, 'inbox', id)).find((record) => record.id === id);
    if (record || !includeSpam) return { record };
    return { record: (await allContacts(forms, 'spam', id)).find((record) => record.id === id), spam: true };
  } catch {
    return { notice: contactLoadError };
  }
}

export function getVerifiedContact(id: string) {
  return findContact(id);
}

async function allFormSubmissions(form: FormAccess, folder: FormsFolder, signal: AbortSignal, until?: string) {
  const records = new Map<string, NetlifySubmission>();
  for (let page = 1; ; page++) {
    const result = await formPage(form, page, folder, overviewPageSize, signal);
    const before = records.size;
    for (const record of result.records) records.set(record.id, record);
    if (!result.hasNext || (until && records.has(until))) return [...records.values()];
    if (records.size === before) throw new Error('Netlify repeated a page of form submissions.');
  }
}

function contactRecord(entry: NetlifySubmission, formName: string): ContactRecord {
  const storeUrl = entry.data?.['shopify-store-url'];
  return {
    id: entry.id,
    formName,
    name: entry.data?.name?.trim() || entry.name?.trim() || '',
    email: entry.data?.email?.trim() || entry.email?.trim() || '',
    phone: entry.data?.phone?.trim(),
    storeUrl: typeof storeUrl === 'string' ? storeUrl.trim() : undefined,
    message: entry.data?.message?.trim() || entry.body?.trim(),
    date: dateText(entry.created_at),
  };
}

async function allContacts(forms: ContactFormAccess[], folder: FormsFolder, until?: string) {
  const signal = AbortSignal.timeout(6_000);
  const groups = await Promise.all(forms.map(async (form) =>
    (await allFormSubmissions(form, folder, signal, until)).map((entry) => contactRecord(entry, form.name))));
  return groups.flat();
}

export async function getContactOverview() {
  const forms = await contactForms();
  if ('notice' in forms) return { notice: forms.notice };

  const [inbox, spam] = await Promise.all([
    allContacts(forms, 'inbox').catch(() => undefined),
    allContacts(forms, 'spam').catch(() => undefined),
  ]);
  return { inbox, spam };
}

export function paginateContacts(records: ContactRecord[] | undefined, position: string | null): ActivityPage<ContactRecord> {
  if (!records) return status(contactLoadError);
  const page = contactPageNumber(position);
  return {
    records: records.slice((page - 1) * pageSize, page * pageSize),
    previous: page > 1 ? String(page - 1) : undefined,
    next: records.length > page * pageSize ? String(page + 1) : undefined,
  };
}

const internalFormFields = new Set(['bot-field', 'form-name', 'signup-attempt', 'subject', 'ip', 'user_agent', 'name', 'email', 'phone', 'message']);

function websiteSubmission(form: NetlifyForm, entry: NetlifySubmission) {
  const { id, name, email, phone, storeUrl, date } = contactRecord(entry, form.name);
  const contact = isContactFormName(form.name);
  const message = entry.data?.message?.trim() || (contact ? entry.body?.trim() : undefined);
  const rawSubject = entry.data?.subject;
  const subject = typeof rawSubject === 'string' ? rawSubject.trim() : '';
  const submittedFields = (form.fields ?? []).flatMap(({ name: field, type }) => {
    if (type === 'hidden' || internalFormFields.has(field.toLowerCase()) || (contact && field === 'shopify-store-url')
      || !entry.data || !Object.hasOwn(entry.data, field)) return [];
    const raw = entry.data[field];
    const value = (Array.isArray(raw) ? raw : [raw])
      .filter((item) => typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean')
      .map((item) => String(item).trim()).filter(Boolean).join(', ');
    return value ? [{ label: field.replace(/[_-]+/g, ' '), value }] : [];
  });
  const details = [
    { label: 'Subject', value: subject },
    { label: 'Name', value: name },
    { label: 'Email', value: email },
    { label: 'Shopify store URL', value: contact ? storeUrl : undefined },
    { label: 'Phone number', value: phone || (contact ? '—' : '') },
    { label: 'Message', value: message },
    ...submittedFields,
  ].filter(({ value }) => value);
  return { id, name, email, date, message, formName: form.name, details };
}

type WebsiteSubmissions = {
  forms: { id: string; name: string; count: number }[];
  total: number;
  selectedId?: string;
  records: ReturnType<typeof websiteSubmission>[];
  previous?: number;
  next?: number;
};

export async function getWebsiteFormSubmissions(selectedId: string | null, spam: boolean, position: string | null):
  Promise<WebsiteSubmissions | { notice: string }> {
  const token = process.env.NETLIFY_FORMS_API_TOKEN?.trim();
  const siteId = contactSiteId();
  if (!token) return { notice: 'Set NETLIFY_FORMS_API_TOKEN in Netlify to view website submissions.' };
  if (!siteIdentifier.test(siteId)) return { notice: 'Check the configured Netlify project ID.' };

  try {
    const signal = AbortSignal.timeout(8_000);
    const { forms, headers } = await siteForms(siteId, token, signal);
    const groups = await Promise.all(forms.map(async (form) => {
      if (!formIdentifier.test(form.id)) throw new Error('Netlify returned an invalid form ID.');
      const entries = await allFormSubmissions({ id: form.id, headers }, spam ? 'spam' : 'inbox', signal);
      return { form, entries };
    }));
    const selectedForm = groups.find(({ form }) => form.id === selectedId);
    const matches = (selectedForm ? [selectedForm] : groups).flatMap(({ form, entries }) =>
      entries.map((entry) => websiteSubmission(form, entry)));
    matches.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.id.localeCompare(b.id));
    const page = contactPageNumber(position);
    return {
      forms: groups.map(({ form, entries }) => ({ id: form.id, name: form.name, count: entries.length })),
      total: groups.reduce((count, group) => count + group.entries.length, 0),
      selectedId: selectedForm?.form.id,
      records: matches.slice((page - 1) * pageSize, page * pageSize),
      previous: page > 1 ? page - 1 : undefined,
      next: matches.length > page * pageSize ? page + 1 : undefined,
    };
  } catch {
    return { notice: 'Netlify could not load the website submissions. Check the Forms API connection and try again.' };
  }
}
