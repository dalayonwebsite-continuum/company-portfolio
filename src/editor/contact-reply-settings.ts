import { z } from 'astro/zod';

export const contactReplyMailbox = 'dalayonwebsite@gmail.com';
export const contactReplyLimit = 10_000;
export const contactReplyEmail = z.email({ pattern: z.regexes.html5Email }).max(254);
export const gmailSendScope = 'https://www.googleapis.com/auth/gmail.send';
export const gmailReadScope = 'https://www.googleapis.com/auth/gmail.readonly';
export const gmailModifyScope = 'https://www.googleapis.com/auth/gmail.modify';

export function contactReplySubject(inquiryId: string) {
  return `Re: Your DALAYON contact inquiry [${inquiryId.slice(-12).replace(/[^a-z\d_-]/gi, '').toUpperCase()}]`;
}

export function contactReplySettings(scope: typeof gmailSendScope | typeof gmailReadScope | typeof gmailModifyScope = gmailSendScope) {
  const clientId = (scope === gmailModifyScope && process.env.GMAIL_CONTACT_MODIFY_CLIENT_ID?.trim())
    || process.env.GMAIL_CONTACT_CLIENT_ID?.trim();
  const clientSecret = (scope === gmailModifyScope && process.env.GMAIL_CONTACT_MODIFY_CLIENT_SECRET?.trim())
    || (scope !== gmailSendScope && process.env.GMAIL_CONTACT_READ_CLIENT_SECRET?.trim())
    || process.env.GMAIL_CONTACT_CLIENT_SECRET?.trim();
  const refreshToken = (scope === gmailModifyScope ? process.env.GMAIL_CONTACT_MODIFY_REFRESH_TOKEN
    : scope === gmailReadScope ? process.env.GMAIL_CONTACT_READ_REFRESH_TOKEN : process.env.GMAIL_CONTACT_REFRESH_TOKEN)?.trim();
  return clientId?.endsWith('.apps.googleusercontent.com') && clientSecret && refreshToken
    ? { clientId, clientSecret, refreshToken, scope }
    : undefined;
}

export async function gmailAccessToken({ clientId, clientSecret, refreshToken, scope }: NonNullable<ReturnType<typeof contactReplySettings>>, signal = AbortSignal.timeout(7_000)) {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken }),
    redirect: 'error',
    signal,
  });
  if (!response.ok) throw new Error('Gmail authorization failed.');
  return z.object({ access_token: z.string().min(1), scope: z.literal(scope) }).parse(await response.json()).access_token;
}
