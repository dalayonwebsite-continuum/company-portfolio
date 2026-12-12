import { getArchivedContacts } from './contact-archive';
import { getContactIncoming } from './contact-incoming';
import { contactReceiptKey, getContactReadReceipts } from './contact-read-state';
import { contactReplyEmail } from './contact-reply-settings';
import { contactConversation, contactReplyKey } from './contact-reply-thread';
import { getContactOverview, paginateContacts, type ContactFolder, type ContactRecord } from './website-activity';

export async function getGmailActivity(folder: ContactFolder, position: string | null, inquiryId?: string | null) {
  const [overview, archived, receipts] = await Promise.all([
    getContactOverview(), getArchivedContacts().catch(() => undefined), getContactReadReceipts().catch(() => undefined),
  ]);
  const isArchived = (record: ContactRecord) => archived?.has(contactReplyKey(record.id));
  const inbox = overview.inbox?.filter((record) => !isArchived(record));
  const archive = archived ? overview.inbox?.filter(isArchived) : undefined;
  const folders = { inbox, spam: overview.spam, archive };
  const activity = paginateContacts(folders[folder], position);
  const flagged = inquiryId ? overview.spam?.find(({ id }) => id === inquiryId) : undefined;
  const verified = inquiryId && !flagged ? overview.inbox?.find(({ id }) => id === inquiryId) : undefined;
  const inquiry = verified ?? flagged;
  const selectedFolder: ContactFolder = flagged ? 'spam' : verified ? isArchived(verified) ? 'archive' : 'inbox' : folder;
  const canReply = Boolean(verified && contactReplyEmail.safeParse(verified.email).success);
  const conversation = verified && canReply
    ? await Promise.resolve().then(() => contactConversation(verified.id, verified.email).read()).catch(() => undefined)
    : undefined;
  const incoming = await getContactIncoming([
    ...(inbox ?? []), ...(folder === 'archive' ? activity.records : []),
  ], verified && conversation ? { record: verified, replies: conversation.replies } : undefined);

  function unreadReceipts(record: ContactRecord) {
    if (!receipts) return [];
    return ['original', ...(incoming.replies.get(record.id) ?? []).map(({ id }) => `email-${id}`)]
      .filter((receipt) => !receipts.has(contactReceiptKey(record.id, receipt)));
  }

  const inboxUnread = inbox && receipts && archived && !incoming.unavailable
    ? inbox.filter((record) => unreadReceipts(record).length).length : undefined;
  const spamUnread = overview.spam && receipts ? overview.spam.filter((record) => unreadReceipts(record).length).length : undefined;
  const totalUnread = inboxUnread === undefined || spamUnread === undefined ? undefined : inboxUnread + spamUnread;
  return {
    activity, inquiry, selectedFolder, canReply, conversation, incoming, unreadReceipts, inboxUnread, spamUnread, totalUnread,
    archiveAvailable: Boolean(archived), notice: overview.notice ?? (inquiry ? undefined : activity.notice),
  };
}
