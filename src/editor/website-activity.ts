import { z } from 'astro/zod';
import { klaviyoListSettings } from './klaviyo-status';

const pageSize = 25;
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

const netlifyForms = z.array(z.object({ id: z.string(), name: z.string() }));
const netlifySubmissions = z.array(z.object({
  id: z.string(),
  name: nullableText,
  email: nullableText,
  body: nullableText,
  created_at: nullableText,
  data: z.object({ name: nullableText, email: nullableText, phone: nullableText, message: nullableText }).nullish(),
}));

type ActivityRecord = { name: string; email: string; date?: string };
type ContactRecord = ActivityRecord & { id: string; phone?: string; message?: string };
export type ContactFolder = 'inbox' | 'spam';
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

export async function getNewsletterActivity(cursor?: string | null): Promise<ActivityPage> {
  const { apiKey, listId } = klaviyoListSettings();
  if (!apiKey || !listId || !/^[\w-]{1,64}$/.test(listId)) {
    return status('Configure the newsletter list ID and private Klaviyo key in Netlify to view subscribers.');
  }

  try {
    const url = new URL(`https://a.klaviyo.com/api/lists/${listId}/profiles`);
    url.search = new URLSearchParams({
      'fields[profile]': 'email,first_name,last_name,joined_group_at,subscriptions',
      'additional-fields[profile]': 'subscriptions',
      'page[size]': String(pageSize),
      sort: '-joined_group_at',
    }).toString();
    const current = pageCursor(cursor);
    if (current) url.searchParams.set('page[cursor]', current);

    const { body } = await getJson(url, {
      Authorization: 'Klaviyo-API-Key ' + apiKey,
      Accept: 'application/vnd.api+json',
      revision: '2026-10-15',
    });
    const { data, links } = klaviyoPage.parse(body);
    const records = data.flatMap(({ attributes: profile }) => {
      const marketing = profile.subscriptions?.email?.marketing;
      const email = profile.email?.trim();
      if (!email || marketing?.consent !== 'SUBSCRIBED' || marketing.can_receive_email_marketing !== true ||
        marketing.suppression?.length || marketing.list_suppressions?.some(({ list_id }) => list_id === listId)) return [];
      return [{ email, name: [profile.first_name?.trim(), profile.last_name?.trim()].filter(Boolean).join(' '),
        date: dateText(profile.joined_group_at) }];
    });
    const next = klaviyoCursor(links?.next);
    const previous = klaviyoCursor(links?.prev);
    return { records, next: next === current ? undefined : next, previous: previous === current ? undefined : previous };
  } catch {
    return status('Klaviyo could not load the newsletter list. Check the connection and the key’s Lists and Profiles read access, then try again.');
  }
}

export async function getContactActivity(page: string | null, folder: ContactFolder = 'inbox'): Promise<ActivityPage<ContactRecord>> {
  const token = process.env.NETLIFY_FORMS_API_TOKEN?.trim();
  const siteId = process.env.NETLIFY_FORMS_SITE_ID?.trim() || 'dalayon-website-continuum.netlify.app';
  if (!token) return status('Set NETLIFY_FORMS_API_TOKEN in Netlify to view contact inquiries here.');
  if (!siteIdentifier.test(siteId)) return status('Check the configured Netlify project ID.');

  try {
    const pageNumber = page && /^[1-9]\d{0,5}$/.test(page) ? Number(page) : 1;
    const headers = { Authorization: 'Bearer ' + token, Accept: 'application/json' };
    const signal = AbortSignal.timeout(6_000);
    const { body: forms } = await getJson(`https://api.netlify.com/api/v1/sites/${siteId}/forms`, headers, signal);
    const form = netlifyForms.parse(forms).find(({ name }) => name === 'contact');
    if (!form) return status('Netlify has no form named contact for this project yet.');
    if (!formIdentifier.test(form.id)) throw new Error('Netlify returned an invalid form ID.');

    // The default (also used by the reply endpoint) is the verified Inbox.
    const url = new URL(`https://api.netlify.com/api/v1/forms/${form.id}/submissions`);
    url.search = new URLSearchParams({ page: String(pageNumber), per_page: String(pageSize) }).toString();
    if (folder === 'spam') url.searchParams.set('state', 'spam');
    const { body, link } = await getJson(url, headers, signal);
    const records = netlifySubmissions.parse(body).map((entry) => ({
      id: entry.id,
      name: entry.data?.name?.trim() || entry.name?.trim() || '',
      email: entry.data?.email?.trim() || entry.email?.trim() || '',
      phone: entry.data?.phone?.trim(),
      message: entry.data?.message?.trim() || entry.body?.trim(),
      date: dateText(entry.created_at),
    }));
    const hasNext = link ? /;\s*rel="next"/i.test(link) : records.length >= pageSize;
    return { records, previous: pageNumber > 1 ? String(pageNumber - 1) : undefined,
      next: hasNext && pageNumber < 999999 ? String(pageNumber + 1) : undefined };
  } catch {
    return status('Netlify could not load contact inquiries. Check the project and Forms API connection, then try again.');
  }
}
