import { z } from 'astro/zod';

export const contactReplyMailbox = 'dalayonwebsite@gmail.com';
export const contactReplyLimit = 10_000;
export const contactReplyEmail = z.email({ pattern: z.regexes.html5Email }).max(254);

export function contactReplySubject(inquiryId: string) {
  return `Re: Your DALAYON contact inquiry [${inquiryId.slice(-12).replace(/[^a-z\d_-]/gi, '').toUpperCase()}]`;
}

export function contactReplySettings() {
  const clientId = process.env.GMAIL_CONTACT_CLIENT_ID?.trim();
  const clientSecret = process.env.GMAIL_CONTACT_CLIENT_SECRET?.trim();
  const refreshToken = process.env.GMAIL_CONTACT_REFRESH_TOKEN?.trim();
  return clientId?.endsWith('.apps.googleusercontent.com') && clientSecret && refreshToken
    ? { clientId, clientSecret, refreshToken }
    : undefined;
}
