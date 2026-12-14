import type { APIRoute } from 'astro';
import { z } from 'astro/zod';
import { getPreviewUser, isEditorProjectAdmin, previewCookie } from './cloud-preview-auth';
import { contactFolderEntry } from './contact-folders';
import { isGmailCustomerMessage, readGmailThread } from './contact-gmail-thread';
import { clearContactReadReceipt } from './contact-read-state';
import { contactReplyEmail, contactReplyMailbox, contactReplySettings, gmailAccessToken, gmailModifyScope } from './contact-reply-settings';
import { contactConversation, linkedContactThread } from './contact-reply-thread';
import { findContact } from './website-activity';

export const prerender = false;

const actionRequest = z.object({
  inquiry: z.string().regex(/^[a-z\d_-]{1,128}$/i),
  action: z.enum(['archive', 'move-to-inbox', 'trash', 'restore', 'unread']),
});
type Action = z.infer<typeof actionRequest>['action'];

async function updateGmail(action: Action, threadId: string, email: string) {
  const settings = contactReplySettings(gmailModifyScope);
  if (!settings) return { unavailable: true } as const;
  const signal = AbortSignal.timeout(7_000);
  const token = await gmailAccessToken(settings, signal);
  const thread = `threads/${threadId}`;
  const gmailUrl = `https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(contactReplyMailbox)}/`;
  async function change(path: string, labels?: { addLabelIds?: string[]; removeLabelIds?: string[] }) {
    const response = await fetch(gmailUrl + path, {
      method: 'POST', redirect: 'error', signal,
      headers: { Authorization: `Bearer ${token}`, ...(labels ? { 'Content-Type': 'application/json' } : {}) },
      body: labels ? JSON.stringify(labels) : undefined,
    });
    if (!response.ok) throw new Error('Gmail action failed.');
    await response.body?.cancel();
  }

  if (action === 'unread') {
    const messages = await readGmailThread(token, threadId, ['From'], signal);
    if (!messages.length) throw new Error('Gmail thread unavailable.');
    const customerReply = messages.filter((message) => isGmailCustomerMessage(message, email))
      .sort((a, b) => Number(a.internalDate ?? 0) - Number(b.internalDate ?? 0)).at(-1);
    if (!customerReply) return { hasNoReply: true } as const;
    await change(`messages/${customerReply.id}/modify`, { addLabelIds: ['UNREAD'] });
    return { receipt: `email-${customerReply.id}` } as const;
  }
  if (action === 'trash' || action === 'restore') {
    await change(`${thread}/${action === 'trash' ? 'trash' : 'untrash'}`);
  } else {
    await change(`${thread}/modify`, action === 'archive' ? { removeLabelIds: ['INBOX'] } : { addLabelIds: ['INBOX'] });
  }
  return {};
}

export const POST: APIRoute = async ({ request, url, cookies }) => {
  const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
  const respond = (status: number, message: string) => Response.json({ message }, { status, headers });
  if (import.meta.env.DEV || request.headers.get('origin') !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site') {
    return respond(403, 'Open Inquiries from the TinaCMS editor.');
  }
  const token = cookies.get(previewCookie)?.value;
  const user = token ? await getPreviewUser(`Bearer ${token}`) : undefined;
  if (!user) return respond(401, 'Sign in to TinaCMS again.');
  if (!isEditorProjectAdmin(user)) return respond(403, 'Only project admins can update inquiries.');
  if (request.headers.get('content-type')?.split(';', 1)[0].toLowerCase() !== 'application/json' ||
      Number(request.headers.get('content-length')) > 1_000) return respond(400, 'Invalid inquiry action.');
  const parsed = actionRequest.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) return respond(400, 'Invalid inquiry action.');

  const { inquiry, action } = parsed.data;
  const { record, spam, notice } = await findContact(inquiry, true);
  if (notice) return respond(502, 'Netlify could not load this inquiry. Try again.');
  if (!record) return respond(404, 'This inquiry is no longer available.');

  let gmailUpdated = false;
  let release: Awaited<ReturnType<ReturnType<typeof contactFolderEntry>['claimAction']>>;
  try {
    const entry = contactFolderEntry(inquiry);
    release = await entry.claimAction();
    if (!release) return respond(409, 'This inquiry is being updated. Try again in a moment.');
    const trashed = await entry.isTrashed();
    if (trashed && action !== 'restore' && action !== 'trash') {
      return respond(409, 'Restore this inquiry from Trash first.');
    }
    const threadId = contactReplyEmail.safeParse(record.email).success
      ? linkedContactThread((await contactConversation(inquiry, record.email).read()).replies)?.threadId
      : undefined;
    if (action === 'restore' && !trashed) return respond(200, 'Inquiry already restored.');
    const gmail = threadId ? await updateGmail(action, threadId, record.email).catch(() => null) : undefined;
    if (gmail === null) return respond(502, 'Gmail could not confirm the change. Try again.');
    if (gmail?.unavailable) return respond(503, 'Connect Gmail modify access to update this linked inquiry.');
    gmailUpdated = Boolean(gmail && !gmail.hasNoReply);

    switch (action) {
      case 'archive': await entry.archive(); break;
      case 'move-to-inbox': await entry.moveToInbox(); break;
      case 'trash': await entry.trash(); break;
      case 'restore': await entry.restore(); break;
      case 'unread': await clearContactReadReceipt(inquiry, gmail?.receipt ?? 'original'); break;
    }
    const messages: Record<Action, string> = {
      archive: 'Moved to Archive.',
      'move-to-inbox': spam ? 'Moved to Spam.' : 'Moved to Inbox.',
      trash: 'Moved to Trash.',
      restore: 'Restored from Trash.',
      unread: 'Marked as unread.',
    };
    return respond(200, messages[action] + (gmailUpdated ? ' Gmail updated.'
      : gmail?.hasNoReply ? ' This thread has no customer reply to mark unread in Gmail.'
        : ' This inquiry has no linked Gmail thread.'));
  } catch {
    return respond(503, gmailUpdated
      ? 'Gmail updated. TinaCMS could not save the change. Retry to finish.'
      : 'TinaCMS could not save the change. Try again.');
  } finally {
    await release?.().catch(() => undefined);
  }
};
