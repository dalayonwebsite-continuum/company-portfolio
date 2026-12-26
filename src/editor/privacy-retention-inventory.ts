import { getRetentionFormRecords, getRetentionNewsletterConsent, type RetentionFormScan } from './website-activity';
import { getCalRetentionBookings } from './cal-bookings';
import { contactConversation, linkedContactThreadIds } from './contact-reply-thread';
import { getGmailThreadSnapshot } from './contact-gmail-cache';
import { readGmailThreadPreview } from './contact-gmail-thread';
import { contactReplyEmail, contactReplySettings, gmailAccessToken, gmailReadScope } from './contact-reply-settings';
import { isUpdatePreview } from '../lib/update-preview';
import { fixtureRetentionInventory, latestRetentionActivity, makeRetentionCandidate, retentionSourceLabels,
  type RetentionCandidate, type RetentionInventory, type RetentionSource, type RetentionSourceId, type RetentionStatus } from '../lib/privacy-retention';

function sourceResult(id: RetentionSourceId, status: RetentionStatus, message: string, scanned: number,
  candidates: RetentionCandidate[]): RetentionSource {
  return { id, status, label: retentionSourceLabels[id], message, scanned,
    candidates: candidates.sort((a, b) => (a.reviewAt ?? '').localeCompare(b.reviewAt ?? '') || a.id.localeCompare(b.id)) };
}

// Blob reads cannot all be cancelled by the SDK. Return within the scan deadline and do not
// start another provider read when it expires. Every pending operation is read-only.
async function boundedRead<T>(operation: () => Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  let abort: (() => void) | undefined;
  try {
    const deadline = new Promise<never>((_, reject) => {
      abort = () => reject(new Error('Retention inventory read deadline exceeded.'));
      signal.addEventListener('abort', abort, { once: true });
    });
    return await Promise.race([operation(), deadline]);
  } finally {
    if (abort) signal.removeEventListener('abort', abort);
  }
}

async function inquirySource(scan: RetentionFormScan, now: Date, signal: AbortSignal) {
  const id = 'inquiries';
  const aged = scan.records.filter(record => makeRetentionCandidate(id, record.id, record.date, now, 'Review inquiry history.'));
  const candidates: RetentionCandidate[] = [];
  let partial = false;
  const settings = contactReplySettings(gmailReadScope);
  let token: Promise<string> | undefined;
  const maxConversationReads = 12;
  for (let offset = 0; offset < aged.length; offset += 3) {
    const batch = await Promise.all(aged.slice(offset, offset + 3).map(async (record, index) => {
      let lastActivity = record.date;
      let incomplete = !record.date;
      if (offset + index >= maxConversationReads || signal.aborted || !contactReplyEmail.safeParse(record.email).success) incomplete = true;
      else {
        try {
          const { replies } = await boundedRead(() => contactConversation(record.id, record.email).read(), signal);
          // A pending send is also a reason to postpone retention review.
          for (const reply of replies) lastActivity = latestRetentionActivity(lastActivity, reply.date);
          const threadIds = linkedContactThreadIds(replies);
          if (!threadIds.length || threadIds.length > 3) incomplete = true;
          for (const thread of threadIds.slice(0, 3)) {
            let messages: { internalDate?: string }[] | undefined = undefined;
            try {
              if (!settings) throw new Error('Gmail read access unavailable.');
              token ??= gmailAccessToken(settings, signal);
              messages = (await readGmailThreadPreview(await token, thread, signal)).messages;
            } catch {
              incomplete = true;
              messages = (await boundedRead(() => getGmailThreadSnapshot(thread), signal).catch(() => undefined))?.messages;
            }
            if (!messages?.length || messages.some(message => !message.internalDate)) incomplete = true;
            for (const message of messages ?? []) {
              if (!message.internalDate) continue;
              const date = new Date(Number(message.internalDate));
              if (Number.isFinite(date.valueOf())) lastActivity = latestRetentionActivity(lastActivity, date.toISOString());
            }
          }
        } catch { incomplete = true; }
      }
      if (incomplete) partial = true;
      // An age flag cannot establish that a contact was unsuccessful or has no later activity elsewhere.
      return makeRetentionCandidate(id, record.id, lastActivity, now, incomplete
        ? 'Inquiry may be overdue. Linked reply activity could not be fully verified. Confirm last activity, unsuccessful outcome and any hold.'
        : 'Inquiry is older than the review period based on known activity. Confirm unsuccessful outcome, unlinked correspondence, client records and any hold.');
    }));
    candidates.push(...batch.filter((candidate): candidate is RetentionCandidate => Boolean(candidate)));
  }
  const status = scan.status === 'available' && partial ? 'partial' : scan.status;
  const message = `${scan.message} Reply histories and linked Gmail threads are checked for older records where available. Verify other mail, outcomes, client records and holds manually.${partial ? ' Some reply histories or dates could not be fully checked within the scan limit.' : ''}`;
  return sourceResult(id, status, message, scan.records.length, candidates);
}

async function newsletterSource(scan: RetentionFormScan, now: Date, signal: AbortSignal) {
  const id = 'newsletter';
  const groups = new Map<string, RetentionFormScan['records']>();
  for (const record of scan.records) {
    const email = record.email.toLowerCase();
    const key = email || `no-address:${record.id}`;
    const group = groups.get(key) ?? [];
    group.push(record);
    groups.set(key, group);
  }
  // Review each address against its latest known signup, so a newer attempt prevents an older
  // attempt from being presented as confirmed overdue. All records remain in the provider.
  const aged = [...groups.values()].map(records => records.sort((a, b) => {
    if (!a.date || !b.date) return Number(Boolean(a.date)) - Number(Boolean(b.date));
    return b.date.localeCompare(a.date) || a.id.localeCompare(b.id);
  })[0]).filter(record => makeRetentionCandidate(id, record.id, record.date, now, 'Review signup history.'));
  const candidates: RetentionCandidate[] = [];
  let partial = false;
  const maxConsentChecks = 12;
  for (let offset = 0; offset < aged.length; offset += 3) {
    const batch = await Promise.all(aged.slice(offset, offset + 3).map(async (record, index) => {
      const consent = offset + index < maxConsentChecks && !signal.aborted
        ? await getRetentionNewsletterConsent(record.email, signal) : 'unknown';
      if (consent === 'preserve') return undefined;
      const incomplete = consent === 'unknown' || !record.date || record.folder === 'spam' || scan.status !== 'available';
      if (incomplete) partial = true;
      return makeRetentionCandidate(id, record.id, record.date, now, incomplete
        ? 'Signup may be overdue. Confirm its date and status, current consent, later signups and all opt-out or suppression markers in Klaviyo.'
        : 'Klaviyo reports no confirmed email consent. Review this signup and verify list membership, later activity, other purposes and all suppression markers before taking action.',
        incomplete ? 'verify' : 'review');
    }));
    candidates.push(...batch.filter((candidate): candidate is RetentionCandidate => Boolean(candidate)));
  }
  const status = scan.status === 'available' && partial ? 'partial' : scan.status;
  const message = `${scan.message} Active email consent and suppression/opt-out evidence are preserved. Missing or incomplete consent evidence requires manual verification.${partial ? ' Some signup or consent records could not be fully verified within the scan limit.' : ''}`;
  return sourceResult(id, status, message, scan.records.length, candidates);
}

async function bookingSource(scan: Awaited<ReturnType<typeof getCalRetentionBookings>>, now: Date) {
  let partial = false;
  const id = 'bookings';
  const candidates = scan.records.flatMap(record => {
    const candidate = makeRetentionCandidate(id, record.id, record.lastActivity, now, record.rescheduled
      ? 'Historical booking was rescheduled. Check the replacement booking, related correspondence, client activity and any hold.'
      : record.hasUpdate ? 'Historical booking is older than the review period. Confirm inactivity, related correspondence, client activity and any hold.'
        : 'Historical booking may be overdue. The modification timestamp is unavailable; verify last activity, client work and any hold.');
    if (candidate && (!record.hasUpdate || !record.lastActivity)) partial = true;
    return candidate ? [candidate] : [];
  });
  const status = scan.status === 'available' && partial ? 'partial' : scan.status;
  const message = `${scan.message} Other booking statuses, external calendars, linked bookings, correspondence and service records need separate review.${partial ? ' Some booking timestamps could not be verified.' : ''}`;
  return sourceResult(id, status, message, scan.records.length, candidates);
}

export async function scanHostedRetentionInventory(now = new Date()): Promise<RetentionInventory> {
  const providerSignal = AbortSignal.timeout(7_000);
  const [forms, bookings] = await Promise.all([getRetentionFormRecords(providerSignal), getCalRetentionBookings(providerSignal)]);
  const detailSignal = AbortSignal.timeout(5_000);
  const sources = await Promise.all([
    inquirySource(forms.inquiries, now, detailSignal),
    bookingSource(bookings, now),
    newsletterSource(forms.newsletter, now, detailSignal),
  ]);
  return { generatedAt: now.toISOString(), mode: 'hosted', sources };
}

export async function getRetentionInventory(options: { qa?: boolean } = {}): Promise<RetentionInventory> {
  const now = new Date();
  if (isUpdatePreview) return fixtureRetentionInventory('isolated', now);
  if (options.qa) return fixtureRetentionInventory('qa', now);
  if (import.meta.env?.DEV) return fixtureRetentionInventory('fixture', now);
  return scanHostedRetentionInventory(now);
}
