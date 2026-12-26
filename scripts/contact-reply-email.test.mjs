import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { dalayonEmailRaw } from '../src/lib/dalayon-email-mime.mjs';

const bundle = await build({ entryPoints: ['src/editor/contact-reply-email.ts'], bundle: true, write: false, platform: 'node', format: 'esm' });
const { contactReplyActionUrl, contactReplyRaw, renderContactReplyEmail } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
const fallbackContactUrl = 'https://dalayon-website-continuum.netlify.app/contact/';
const date = new Date('2026-12-26T05:00:00Z');
const subject = 'Re: Your DALAYON contact inquiry [FIXTURE-01]';
const message = 'Hello <Customer>,\n\nThank you & see you soon!\nRegards, DALAYON';

function decodeMimeBody(raw) {
  const decoded = Buffer.from(raw, 'base64url').toString('utf8');
  const boundary = decoded.match(/Content-Type: multipart\/alternative; boundary="([^"]+)"/)?.[1];
  assert.ok(boundary);
  const [headers, ...parts] = decoded.split(`--${boundary}`);
  assert.equal(parts.pop(), '--\r\n');
  const content = parts.map(part => {
    const [metadata, encoded] = part.split('\r\n\r\n');
    assert.match(metadata, /Content-Transfer-Encoding: base64/);
    assert.ok(encoded.trim().split('\r\n').every(line => line.length <= 76));
    return { metadata, content: Buffer.from(encoded, 'base64').toString('utf8') };
  });
  return { headers, content };
}

test('branded inquiry reply preserves the typed message and public-only action URL', () => {
  const body = renderContactReplyEmail(message);
  assert.equal(body.text, message);
  assert.ok(body.html.includes(`href="${fallbackContactUrl}"`));
  assert.match(body.html, /Contact DALAYON/);
  assert.match(body.html, /use Reply in your email app/);
  assert.match(body.html, /Hello &lt;Customer&gt;/);
  assert.match(body.html, /Thank you &amp; see you soon!/);
  assert.doesNotMatch(body.html, /<Customer>|\/admin\/|\/_cms\//);
  assert.equal(contactReplyActionUrl('https://example.invalid/'), 'https://example.invalid/contact/');
  assert.equal(contactReplyActionUrl('https://cms-updates--dalayon-website-continuum.netlify.app'), fallbackContactUrl);
  assert.equal(contactReplyActionUrl('https://000000000000000000000001--dalayon-website-continuum.netlify.app'), fallbackContactUrl);
  assert.equal(contactReplyActionUrl('javascript:alert(1)'), fallbackContactUrl);
});

test('first reply sends plain text and branded HTML, with follow-up thread headers unchanged', () => {
  const initial = decodeMimeBody(contactReplyRaw('qa-visitor@example.invalid', subject, message, date));
  const { headers, content } = initial;
  assert.match(headers, /From: DALAYON <dalayonwebsite@gmail\.com>/);
  assert.match(headers, /To: qa-visitor@example\.invalid/);
  assert.ok(headers.includes(`Subject: ${subject}`));
  assert.match(headers, /Date: Sat, 26 Dec 2026 05:00:00 \+0000/);
  assert.doesNotMatch(headers, /In-Reply-To|References:/);
  assert.match(content[0].metadata, /Content-Type: text\/plain; charset=UTF-8/);
  assert.equal(content[0].content, message.replace(/\n/g, '\r\n'));
  assert.match(content[1].metadata, /Content-Type: text\/html; charset=UTF-8/);
  assert.ok(content[1].content.includes(`href="${fallbackContactUrl}"`));

  const parent = { messageId: '<current@example.invalid>', references: ['<original@example.invalid>', '<earlier@example.invalid>'] };
  const followUp = decodeMimeBody(contactReplyRaw('qa-visitor@example.invalid', subject, message, date, parent));
  assert.match(followUp.headers, /In-Reply-To: <current@example\.invalid>\r\n/);
  assert.match(followUp.headers, /References: <original@example\.invalid>\r\n <earlier@example\.invalid>\r\n <current@example\.invalid>\r\n/);
  assert.deepEqual(followUp.content, initial.content);
});

test('shared MIME encoder rejects injected headers and supports stable delivery identifiers', () => {
  const payload = { from: 'DALAYON <dalayonwebsite@gmail.com>', to: 'dalayonwebsite@gmail.com', subject, date,
    body: { text: 'Fictional alert', html: '<p>Fictional alert</p>' }, messageId: '<fixture@dalayon.example.invalid>' };
  assert.match(decodeMimeBody(dalayonEmailRaw(payload)).headers, /Message-ID: <fixture@dalayon\.example\.invalid>/);
  assert.throws(() => dalayonEmailRaw({ ...payload, subject: `${subject}\r\nBcc: other@example.invalid` }));
  assert.throws(() => dalayonEmailRaw({ ...payload, to: 'qa@example.invalid\r\nBcc: other@example.invalid' }));
  assert.throws(() => dalayonEmailRaw({ ...payload, parent: { messageId: 'bad-id', references: [] } }));
});
