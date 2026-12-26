import { randomUUID } from 'node:crypto';

function alternativePart(boundary, contentType, body) {
  const encoded = Buffer.from(body, 'utf8').toString('base64').replace(/.{76}(?=.)/g, '$&\r\n');
  return [
    `--${boundary}`,
    `Content-Type: ${contentType}; charset=UTF-8`,
    'Content-Transfer-Encoding: base64',
    '', encoded,
  ];
}

function singleLine(value) {
  if (typeof value !== 'string' || !value.trim() || /[\r\n]/.test(value)) throw new Error('Invalid email header.');
  return value;
}

function messageIdHeader(value) {
  if (!/^<[^<>\s@]+@[^<>\s@]+>$/.test(singleLine(value))) throw new Error('Invalid email message ID.');
  return value;
}

/** Encode a Gmail-compatible multipart/alternative message with the original plain text first. */
export function dalayonEmailRaw({ from, to, subject, date, body, messageId, parent }) {
  const boundary = 'dalayon-mail-' + randomUUID();
  const references = parent && [...parent.references, parent.messageId].map(messageIdHeader);
  return Buffer.from([
    `From: ${singleLine(from)}`,
    `To: ${singleLine(to)}`,
    `Subject: ${singleLine(subject)}`,
    `Date: ${date.toUTCString().replace('GMT', '+0000')}`,
    ...(messageId ? [`Message-ID: ${messageIdHeader(messageId)}`] : []),
    ...(parent ? [`In-Reply-To: ${messageIdHeader(parent.messageId)}`, `References: ${references.join('\r\n ')}`] : []),
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    ...alternativePart(boundary, 'text/plain', body.text.replace(/\r\n|\r|\n/g, '\r\n')),
    ...alternativePart(boundary, 'text/html', body.html),
    `--${boundary}--`, '',
  ].join('\r\n')).toString('base64url');
}
