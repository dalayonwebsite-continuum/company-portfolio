import { renderDalayonEmail } from '../lib/dalayon-email.mjs';
import { dalayonEmailRaw } from '../lib/dalayon-email-mime.mjs';
import type { GmailReplyParent } from './contact-gmail-thread';
import { contactReplyMailbox } from './contact-reply-settings';

const fallbackOrigin = 'https://dalayon-website-continuum.netlify.app';

export function contactReplyActionUrl(site?: string) {
  const configured = site ? URL.parse(site) : undefined;
  const origin = configured?.protocol === 'https:' && !configured.username && !configured.password
    && !configured.hostname.endsWith('--dalayon-website-continuum.netlify.app')
    ? configured.origin : fallbackOrigin;
  return new URL('/contact/', origin).href;
}

export function renderContactReplyEmail(message: string, site?: string) {
  return {
    ...renderDalayonEmail({
      eyebrow: 'INQUIRIES',
      title: 'A reply from DALAYON',
      intro: message,
      sections: [],
      actions: [{ label: 'Contact DALAYON', url: contactReplyActionUrl(site) }],
      footer: 'To continue this conversation, use Reply in your email app.',
    }),
    // Keep the typed message as the plain-text alternative. Existing inquiry
    // conversation recovery also compares this body with the saved reply.
    text: message,
  };
}

export function contactReplyRaw(recipient: string, subject: string, message: string, date: Date, parent?: GmailReplyParent, site?: string) {
  return dalayonEmailRaw({
    from: `DALAYON <${contactReplyMailbox}>`, to: recipient, subject, date,
    body: renderContactReplyEmail(message, site), parent,
  });
}
