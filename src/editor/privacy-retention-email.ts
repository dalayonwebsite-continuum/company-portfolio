import { privacyRetentionEditorRoute } from '../lib/editor-pages';
import { retentionSourceLabels, type RetentionStatus } from '../lib/privacy-retention';
import type { RetentionReminderSummary } from '../lib/privacy-retention-automation-types';

const liveOrigin = 'https://dalayon-website-continuum.netlify.app';
const privatePreviewOrigin = /^https:\/\/[a-f0-9]{24}--dalayon-website-continuum\.netlify\.app$/;
const editorPath = '/admin/index.html#/~' + privacyRetentionEditorRoute;

/** The live site is the fixed destination for production reminders. Only an exact DALAYON preview origin may be used by a sample. */
export function retentionReviewUrl(origin?: string, sample = false) {
  if (!sample) return liveOrigin + editorPath;
  const sampleOrigin = origin ?? liveOrigin;
  if (sampleOrigin !== liveOrigin && !privatePreviewOrigin.test(sampleOrigin)) {
    throw new Error('Invalid DALAYON sample preview origin.');
  }
  return sampleOrigin + editorPath + '?qa=1';
}

type FictionalSample = {
  reference: string;
  lastActivity: string;
  reviewAt: string;
};
type EmailOptions = {
  reviewUrl?: string;
  sample?: FictionalSample;
};

const brand = {
  forest: '#10372e',
  background: '#f8faf7',
  surface: '#e7f1e8',
  border: '#d7e2d9',
  lime: '#b5e781',
  muted: '#53665d',
  white: '#ffffff',
};

const statusStyle = {
  available: { text: 'Available', background: '#e7f1e8', color: '#10372e' },
  partial: { text: 'Partial', background: '#fff4d6', color: '#755310' },
  unavailable: { text: 'Unavailable', background: '#fae8e4', color: '#863522' },
} satisfies Record<RetentionStatus, { text: string; background: string; color: string }>;

const htmlEscapes: Record<string, string> = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
};

function escapeHtml(value: string | number) {
  return String(value).replace(/[&<>"']/g, character => htmlEscapes[character] ?? character);
}

function checkedAtLabel(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Date unavailable';
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila', day: 'numeric', month: 'long', year: 'numeric',
    hour: 'numeric', minute: '2-digit', hour12: true,
  }).format(date) + ' PHT';
}

function verifiedReviewUrl(options: EmailOptions) {
  if (!options.reviewUrl) return retentionReviewUrl(undefined, Boolean(options.sample));
  const requested = new URL(options.reviewUrl);
  const expected = retentionReviewUrl(requested.origin, Boolean(options.sample));
  if (options.reviewUrl !== expected) throw new Error('Invalid DALAYON retention review URL.');
  return expected;
}

function sampleText(sample: FictionalSample) {
  return [
    '[TEST] Fictional retention example. No live DALAYON customer or privacy record was scanned.',
    'This is a one-time sample reminder sent to the DALAYON mailbox from the private test workspace.',
    '',
    `Sample reference: ${sample.reference}`,
    'Sample record: Unconfirmed newsletter signup (90-day review period).',
    `Last activity: ${sample.lastActivity}`,
    `Review date: ${sample.reviewAt}`,
    'The Review Records link opens the fictional test workspace.',
    '',
  ];
}

function metrics(summary: RetentionReminderSummary) {
  return [
    { count: summary.newCandidates, label: 'New records due for review' },
    { count: summary.newVerification, label: 'New records requiring date or activity verification' },
    { count: summary.newCases, label: 'Newly due privacy cases' },
    { count: summary.newWarnings, label: 'New incomplete-source warnings' },
  ];
}

function metricCard(metric: { count: number; label: string }, emphasized = false) {
  return `<td width="50%" valign="top" bgcolor="${emphasized ? brand.surface : brand.background}" style="width:50%;padding:14px 12px;border:1px solid ${brand.border};border-radius:8px;">
    <p style="margin:0 0 7px;font-family:Arial,Helvetica,sans-serif;font-size:30px;line-height:34px;font-weight:bold;color:${brand.forest};">${escapeHtml(metric.count)}</p>
    <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:19px;color:${brand.muted};">${escapeHtml(metric.label)}</p>
  </td>`;
}

function sourceRow(source: RetentionReminderSummary['sources'][number]) {
  const appearance = statusStyle[source.status];
  return `<tr><td style="padding:13px 0;border-bottom:1px solid ${brand.border};font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="width:100%;">
      <tr>
        <td valign="middle" style="font-size:14px;line-height:20px;font-weight:bold;color:${brand.forest};">${escapeHtml(retentionSourceLabels[source.id])}</td>
        <td align="right" valign="middle" style="padding-left:8px;"><span style="display:inline-block;background-color:${appearance.background};color:${appearance.color};border-radius:4px;font-size:12px;line-height:18px;font-weight:bold;padding:3px 8px;">${escapeHtml(appearance.text)}</span></td>
      </tr>
    </table>
    <p style="margin:5px 0 0;font-size:13px;line-height:19px;color:${brand.muted};">${escapeHtml(source.scanned)} scanned &nbsp;&middot;&nbsp; ${escapeHtml(source.candidates)} due &nbsp;&middot;&nbsp; ${escapeHtml(source.verification)} requiring verification</p>
  </td></tr>`;
}

function sampleCard(sample: FictionalSample) {
  return `<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:separate;margin:0 0 22px;">
    <tr><td bgcolor="#f0f6df" style="padding:17px;border:1px solid #c8d8a8;border-radius:8px;">
      <p style="margin:0 0 7px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;font-weight:bold;letter-spacing:1px;color:${brand.forest};">[TEST] FICTIONAL EXAMPLE</p>
      <p style="margin:0 0 13px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:21px;color:${brand.forest};">This sample was generated from the private test workspace, using a fictional record. No live DALAYON customer or privacy record was scanned.</p>
      <p style="margin:0 0 5px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;color:${brand.forest};"><strong>Sample reference:</strong> ${escapeHtml(sample.reference)}</p>
      <p style="margin:0 0 5px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;color:${brand.forest};"><strong>Sample record:</strong> Unconfirmed newsletter signup (90-day review period).</p>
      <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="width:100%;margin-top:11px;">
        <tr>
          <td width="50%" valign="top" style="padding:0 8px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:19px;color:${brand.muted};">Last activity<br><strong style="font-size:14px;color:${brand.forest};">${escapeHtml(sample.lastActivity)}</strong></td>
          <td width="50%" valign="top" style="padding:0 0 0 8px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:19px;color:${brand.muted};">Review date<br><strong style="font-size:14px;color:${brand.forest};">${escapeHtml(sample.reviewAt)}</strong></td>
        </tr>
      </table>
    </td></tr>
  </table>`;
}

/** Produce matching HTML and plain-text representations without including records, addresses or tracking assets. */
export function renderRetentionEmail(summary: RetentionReminderSummary, options: EmailOptions = {}) {
  const reviewUrl = verifiedReviewUrl(options);
  const sample = options.sample;
  const counts = metrics(summary);
  const date = checkedAtLabel(summary.checkedAt);
  const approvalNote = 'These are review signals. Records, permission, activity, client obligations and holds must be checked before the owner approves any action. No records were changed or deleted by this check.';
  const registerNotice = 'Privacy request register: incomplete. Verify the remaining records manually.';
  const text = [
    ...(sample ? sampleText(sample) : []),
    'DALAYON retention review reminder',
    `Retention check: ${date}`,
    '',
    ...counts.map(metric => `${metric.label}: ${metric.count}`),
    '',
    'Review Records — open Privacy & retention directly in the authenticated DALAYON editor:',
    reviewUrl,
    '',
    'Coverage of this check:',
    ...summary.sources.map(source => `${retentionSourceLabels[source.id]}: ${source.status}. ${source.scanned} scanned; ${source.candidates} due; ${source.verification} requiring verification.`),
    ...(summary.registerIncomplete ? [registerNotice] : []),
    '', approvalNote,
  ].join('\r\n');

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DALAYON retention review reminder</title></head>
<body style="margin:0;padding:0;background-color:${brand.background};font-family:Arial,Helvetica,sans-serif;color:${brand.forest};-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" bgcolor="${brand.background}" style="width:100%;background-color:${brand.background};">
    <tr><td align="center" style="padding:24px 12px;">
      <!--[if mso]><table role="presentation" width="620" border="0" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
      <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" bgcolor="${brand.white}" style="width:100%;max-width:620px;border:1px solid ${brand.border};border-radius:12px;border-collapse:separate;background-color:${brand.white};">
        <tr><td bgcolor="${brand.forest}" style="padding:24px 24px 20px;border-radius:11px 11px 0 0;background-color:${brand.forest};">
          <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="width:100%;">
            <tr>
              <td valign="middle"><span style="display:block;font-family:Arial,Helvetica,sans-serif;font-size:29px;line-height:31px;font-weight:bold;letter-spacing:0;color:${brand.white};">dalayon</span><span style="display:block;font-family:Arial,Helvetica,sans-serif;margin-top:3px;font-size:9px;line-height:13px;font-weight:bold;letter-spacing:1.5px;color:${brand.white};">CONTINUUM OPC</span></td>
              <td align="right" valign="middle" style="padding-left:8px;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:16px;letter-spacing:1px;font-weight:bold;color:${brand.lime};">PRIVACY &amp;<br>RETENTION</td>
            </tr>
          </table>
        </td></tr>
        <tr><td bgcolor="${brand.lime}" height="4" style="height:4px;font-size:1px;line-height:4px;background-color:${brand.lime};">&nbsp;</td></tr>
        <tr><td style="padding:28px 24px 26px;">
          <p style="margin:0 0 8px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;font-weight:bold;letter-spacing:0.6px;color:${brand.muted};">${sample ? '[TEST] SAMPLE CHECK' : 'DAILY RETENTION CHECK'} &nbsp;&middot;&nbsp; ${escapeHtml(date)}</p>
          <h1 style="margin:0 0 9px;font-family:Arial,Helvetica,sans-serif;font-size:29px;line-height:35px;letter-spacing:-0.5px;color:${brand.forest};font-weight:bold;">Retention review reminder</h1>
          <p style="margin:0 0 22px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:23px;color:${brand.muted};">${sample ? 'This sample shows how a fictional retention record appears when it is due for review. The live workspace is separate.' : 'New review signals were identified in the retention check. Open TinaCMS to inspect the records and decide what needs your attention.'}</p>
          <h2 style="margin:0 0 8px;font-family:Arial,Helvetica,sans-serif;font-size:17px;line-height:23px;color:${brand.forest};font-weight:bold;">Your review summary</h2>
          <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="8" style="width:100%;margin:0 0 20px;border-collapse:separate;border-spacing:8px;">
            <tr>${metricCard(counts[0], true)}${metricCard(counts[1])}</tr>
            <tr>${metricCard(counts[2])}${metricCard(counts[3])}</tr>
          </table>
          <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="width:100%;">
            <tr><td align="center" bgcolor="${brand.lime}" style="border-radius:7px;background-color:${brand.lime};mso-padding-alt:14px 20px;">
              <a href="${escapeHtml(reviewUrl)}" style="display:block;padding:14px 20px;border:1px solid ${brand.lime};border-radius:7px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:22px;font-weight:bold;color:${brand.forest};text-decoration:none;text-align:center;">Review Records</a>
            </td></tr>
          </table>
          <p style="margin:10px 0 27px;text-align:center;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;color:${brand.muted};">Opens Privacy &amp; retention directly in your authenticated TinaCMS editor${sample ? ' (synthetic test mode)' : ''}.</p>
          ${sample ? sampleCard(sample) : ''}
          <h2 style="margin:0 0 4px;font-family:Arial,Helvetica,sans-serif;font-size:17px;line-height:23px;color:${brand.forest};font-weight:bold;">Coverage of this check</h2>
          <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 20px;">
            ${summary.sources.map(sourceRow).join('')}
          </table>
          ${summary.registerIncomplete ? `<p style="margin:0 0 18px;padding:13px;background-color:#fff4d6;border-radius:6px;font-size:13px;line-height:20px;color:#755310;">${escapeHtml(registerNotice)}</p>` : ''}
          <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:separate;">
            <tr><td bgcolor="${brand.surface}" style="padding:16px;border:1px solid ${brand.border};border-radius:8px;">
              <h2 style="margin:0 0 6px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:20px;color:${brand.forest};font-weight:bold;">Your approval is required</h2>
              <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;color:${brand.forest};">${escapeHtml(approvalNote)}</p>
            </td></tr>
          </table>
        </td></tr>
        <tr><td bgcolor="${brand.background}" style="padding:17px 24px;border-top:1px solid ${brand.border};border-radius:0 0 11px 11px;background-color:${brand.background};">
          <p style="margin:0 0 3px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;font-weight:bold;color:${brand.forest};">DALAYON CONTINUUM OPC</p>
          <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:17px;color:${brand.muted};">Internal retention notification &nbsp;&middot;&nbsp; For authorized DALAYON reviewers.</p>
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body></html>`;

  return { text, html };
}
