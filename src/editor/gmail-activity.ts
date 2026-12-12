import { getContactFolders } from './contact-folders';
import { getContactIncoming } from './contact-incoming';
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
  const combined = locations && overview.inbox && overview.spam
    ? [...overview.inbox, ...overview.spam].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
    : undefined;
  const spamIds = new Set(overview.spam?.map(({ id }) => id));
  const recordFolder = (record: ContactRecord) => location(record, spamIds.has(record.id) ? 'spam' : 'inbox');
  const folders = {
    inbox, spam,
    archive: combined?.filter((record) => recordFolder(record) === 'archive'),
    trash: combined?.filter((record) => recordFolder(record) === 'trash'),
  };
  const activity = paginateContacts(folders[folder], position);
  const flagged = locations && inquiryId ? overview.spam?.find(({ id }) => id === inquiryId) : undefined;
  const verified = locations && inquiryId && !flagged ? overview.inbox?.find(({ id }) => id === inquiryId) : undefined;
  const inquiry = verified ?? flagged;
  const selectedFolder = inquiry ? recordFolder(inquiry) : folder;
  const hasAddress = inquiry && contactReplyEmail.safeParse(inquiry.email).success;
  const canReply = Boolean(verified && hasAddress && selectedFolder !== 'trash');
  const conversation = inquiry && hasAddress
    ? await Promise.resolve().then(() => contactConversation(inquiry.id, inquiry.email).read()).catch(() => undefined)
    : undefined;
  const incoming = await getContactIncoming([
    ...(inbox ?? []), ...(spam ?? []), ...(folder === 'archive' ? activity.records : []),
  ], inquiry && conversation ? { record: inquiry, replies: conversation.replies, inTrash: selectedFolder === 'trash' } : undefined);

  function unreadReceipts(record: ContactRecord) {
    if (!receipts) return [];
    return ['original', ...(incoming.replies.get(record.id) ?? []).map(({ id }) => `email-${id}`)]
      .filter((receipt) => !receipts.has(contactReceiptKey(record.id, receipt)));
  }

  const inboxUnread = inbox && receipts && !incoming.unavailable
    ? inbox.filter((record) => unreadReceipts(record).length).length : undefined;
  const spamUnread = spam && receipts && !incoming.unavailable
    ? spam.filter((record) => unreadReceipts(record).length).length : undefined;
  const totalUnread = inboxUnread === undefined || spamUnread === undefined ? undefined : inboxUnread + spamUnread;
  return {
    activity, inquiry, selectedFolder, canReply, conversation, incoming, unreadReceipts, inboxUnread, spamUnread, totalUnread,
    foldersAvailable: Boolean(locations), spamIds, notice: overview.notice ?? (inquiry ? undefined : activity.notice),
  };
}
