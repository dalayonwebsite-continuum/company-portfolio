import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const origin = 'http://127.0.0.1:4391';
const redirect = `${origin}/oauth2callback`;
const args = process.argv.slice(2);
const read = args.includes('--read');
const modify = args.includes('--modify');
if (read && modify) throw new Error('Choose one of --read or --modify.');
const separateSecret = read && args.includes('--separate-secret');
const scope = `https://www.googleapis.com/auth/gmail.${modify ? 'modify' : read ? 'readonly' : 'send'}`;
const permission = modify ? 'mailbox modification' : read ? 'read-only' : 'send-only';
const mailbox = 'dalayonwebsite@gmail.com';
const keys = modify ? ['GMAIL_CONTACT_MODIFY_CLIENT_ID', 'GMAIL_CONTACT_MODIFY_CLIENT_SECRET', 'GMAIL_CONTACT_MODIFY_REFRESH_TOKEN']
  : read ? ['GMAIL_CONTACT_READ_REFRESH_TOKEN', ...(separateSecret ? ['GMAIL_CONTACT_READ_CLIENT_SECRET'] : [])]
  : ['GMAIL_CONTACT_CLIENT_ID', 'GMAIL_CONTACT_CLIENT_SECRET', 'GMAIL_CONTACT_REFRESH_TOKEN'];
const randomToken = () => randomBytes(32).toString('base64url');

const [clientFile] = args.filter((arg) => !arg.startsWith('--'));
if (!clientFile) {
  console.error('Pass the downloaded DALAYON Google OAuth client JSON as the first argument.');
  process.exit(1);
}

const { web: client } = JSON.parse(await readFile(clientFile, 'utf8'));
if (!client?.client_id || !client.client_secret || !client.redirect_uris?.includes(redirect)) {
  console.error(`Use a Web application OAuth client that allows ${redirect}.`);
  process.exit(1);
}

const session = randomToken();
let state;
let verifier;
let values;
const sessionCookie = `dalayon-reply-setup=${session}`;

function page(res, content, script = '') {
  const nonce = randomToken();
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'`,
  });
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>DALAYON Gmail setup</title><main><h1>DALAYON Gmail setup</h1>${content}</main>${script && `<script nonce="${nonce}">${script}</script>`}</html>`);
}

function sendText(res, status, text) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(text);
}

const server = createServer(async (req, res) => {
  if (req.headers.host !== new URL(origin).host) return sendText(res, 403, 'Open the loopback URL shown in the terminal.');
  const url = new URL(req.url, origin);
  const signedIn = req.headers.cookie?.split('; ').includes(sessionCookie);

  if (req.method === 'GET' && url.pathname === '/') {
    page(res, `<p>Connect ${mailbox} with ${permission} permission for the TinaCMS inbox.</p><p><a href="/authorize">Authorize DALAYON Gmail</a></p>`);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/authorize') {
    if (values) return res.writeHead(303, { Location: '/ready' }).end();
    state = randomToken();
    verifier = randomToken();
    const authorizationUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authorizationUrl.search = new URLSearchParams({
      client_id: client.client_id, redirect_uri: redirect, response_type: 'code', scope,
      state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
      access_type: 'offline', prompt: 'consent', login_hint: mailbox,
    }).toString();
    return res.writeHead(303, {
      Location: authorizationUrl.toString(),
      'Set-Cookie': `${sessionCookie}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=1800`,
      'Cache-Control': 'no-store',
    }).end();
  }

  if (req.method === 'GET' && url.pathname === '/oauth2callback') {
    const code = url.searchParams.get('code');
    if (!signedIn || !state || url.searchParams.get('state') !== state) return sendText(res, 403, 'Authorization session expired. Restart setup.');
    if (!code) return res.writeHead(303, { Location: '/retry' }).end();
    const codeVerifier = verifier;
    state = undefined;
    verifier = undefined;

    try {
      const response = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        body: new URLSearchParams({
          client_id: client.client_id, client_secret: client.client_secret, code, code_verifier: codeVerifier,
          redirect_uri: redirect, grant_type: 'authorization_code',
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error('Authorization exchange failed.');
      const { scope: granted, refresh_token: token, access_token: accessToken } = await response.json();
      if (granted !== scope || typeof token !== 'string' || !token) throw new Error(`A ${permission} refresh token is required.`);
      if (modify) {
        const profile = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
          headers: { Authorization: 'Bearer ' + accessToken }, redirect: 'error', signal: AbortSignal.timeout(10_000),
        });
        if (!profile.ok || (await profile.json()).emailAddress?.toLowerCase() !== mailbox) {
          throw new Error('Authorize the DALAYON Gmail mailbox.');
        }
      }
      values = read ? [token, ...(separateSecret ? [client.client_secret] : [])] : [client.client_id, client.client_secret, token];
      console.log(`Gmail ${permission} authorization received. Copy the values into Netlify using the local setup page.`);
    } catch {
      return res.writeHead(303, { Location: '/retry' }).end();
    }
    return res.writeHead(303, { Location: '/ready' }).end();
  }

  if (req.method === 'GET' && url.pathname === '/retry') {
    page(res, `<p>Google did not return a ${permission} refresh token. Check the DALAYON account and try again.</p><p><a href="/authorize">Retry authorization</a></p>`);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/ready' && values && signedIn) {
    page(res, `<p>Copy each value into its matching Netlify key. Credentials are kept in memory while this helper runs.</p>
      ${keys.map((key, index) => `<p><button type="button" data-index="${index}">Copy ${key}</button></p>`).join('')}<p role="status"></p>`, `
      const status = document.querySelector('[role=status]');
      for (const button of document.querySelectorAll('button')) {
        button.addEventListener('click', async () => {
          try {
            const response = await fetch('/value/' + button.dataset.index, { method: 'POST' });
            if (!response.ok) throw new Error('Could not read the value.');
            await navigator.clipboard.writeText(await response.text());
            status.textContent = button.textContent.replace('Copy ', '') + ' copied.';
          } catch {
            status.textContent = 'Unable to copy the value. Keep this page active and try again.';
          }
        });
      }`);
    return;
  }

  const field = url.pathname.match(/^\/value\/([0-2])$/)?.[1];
  if (req.method === 'POST' && field && values?.[Number(field)] && signedIn && req.headers.origin === origin) {
    return sendText(res, 200, values[Number(field)]);
  }
  return sendText(res, 404, 'Open the local setup page.');
});

server.listen(4391, '127.0.0.1', () => console.log(`Open ${origin} in the DALAYON browser. Press Ctrl+C when the Netlify keys are saved.`));
setTimeout(() => server.close(), 30 * 60_000).unref();
