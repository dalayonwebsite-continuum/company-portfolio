import { getContactFolders } from './contact-folders';
import { getContactMail } from './contact-incoming';
import { contactReceiptKey, getContactReadReceipts } from './contact-read-state';
import { contactReplyEmail } from './contact-reply-settings';
import { contactConversation, contactReplyKey } from './contact-reply-thread';
import { getContactOverview, paginateContacts, type ContactFolder, type ContactRecord } from './website-activity';

export async function getGmailActivity(folder: ContactFolder, position: string | null, inquiryId?: string | null) {
  const [overview, locations, receipts] = await Promise.all([
    getContactOverview(), getContactFolders().catch(() => undefined), getContactReadReceipts().catch(() => undefined),
  ]);
  const location = (record: ContactRecord, source: 'inbox' | 'spam') => {
    const key = contactReplyKey(record.id);
    return locations?.trashed.has(key) ? 'trash' : locations?.archived.has(key) ? 'archive' : source;
  };
  const inbox = locations && overview.inbox?.filter((record) => location(record, 'inbox') === 'inbox');
  const spam = locations && overview.spam?.filter((record) => location(record, 'spam') === 'spam');
  const combined = locations && overview.inbox && overview.spam ? [...overview.inbox, ...overview.spam] : undefined;
  const spamIds = new Set(overview.spam?.map(({ id }) => id));
  const recordFolder = (record: ContactRecord) => location(record, spamIds.has(record.id) ? 'spam' : 'inbox');
  const folders = {
    inbox, spam,
    archive: combined?.filter((record) => recordFolder(record) === 'archive'),
    trash: combined?.filter((record) => recordFolder(record) === 'trash'),
  };
  const flagged = locations && inquiryId ? overview.spam?.find(({ id }) => id === inquiryId) : undefined;
  const verified = locations && inquiryId && !flagged ? overview.inbox?.find(({ id }) => id === inquiryId) : undefined;
  const inquiry = verified ?? flagged;
  const selectedFolder = inquiry ? recordFolder(inquiry) : folder;
  const hasAddress = inquiry && contactReplyEmail.safeParse(inquiry.email).success;
  const canReply = Boolean(verified && hasAddress && selectedFolder !== 'trash');
  const conversation = inquiry && hasAddress
    ? await Promise.resolve().then(() => contactConversation(inquiry.id, inquiry.email).read()).catch(() => undefined)
    : undefined;
  const mail = await getContactMail([
    ...(inbox ?? []), ...(spam ?? []),
    ...((folder === 'archive' || folder === 'trash') ? folders[folder] ?? [] : []),
  ], inquiry ? { record: inquiry, replies: conversation?.replies, inTrash: selectedFolder === 'trash' } : undefined, locations?.trashed);

  function latestMessage(record: ContactRecord) {
    const original = { message: record.message, date: record.date, outgoing: false };
    const latest = mail.replies.get(record.id)?.findLast(({ state, date }) => state !== 'sending' && date);
    return latest?.date && (!original.date || latest.date >= original.date) ? latest : original;
  }
  const ordered = folders[folder]?.sort((a, b) => (latestMessage(b).date ?? '').localeCompare(latestMessage(a).date ?? ''));
  const activity = paginateContacts(ordered, position);

  function unreadReceipts(record: ContactRecord) {
    if (!receipts) return [];
    const customerReplies = mail.replies.get(record.id)?.filter(({ outgoing }) => !outgoing) ?? [];
    return ['original', ...customerReplies.map(({ id }) => `email-${id}`)]
      .filter((receipt) => !receipts.has(contactReceiptKey(record.id, receipt)));
  }

  const inboxUnread = inbox && receipts && !mail.unavailable
    ? inbox.filter((record) => unreadReceipts(record).length).length : undefined;
  const spamUnread = spam && receipts && !mail.unavailable
    ? spam.filter((record) => unreadReceipts(record).length).length : undefined;
  const totalUnread = inboxUnread === undefined || spamUnread === undefined ? undefined : inboxUnread + spamUnread;
  return {
    activity, inquiry, selectedFolder, canReply, conversation, mail, latestMessage, unreadReceipts, inboxUnread, spamUnread, totalUnread,
    foldersAvailable: Boolean(locations), spamIds, notice: overview.notice ?? (inquiry ? undefined : activity.notice),
  };
}
