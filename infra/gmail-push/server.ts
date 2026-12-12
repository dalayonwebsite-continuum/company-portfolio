import { createServer } from 'node:http';
import { setEnvironmentContext } from '@netlify/blobs';
import { z } from 'astro/zod';
import { syncContactGmail } from '../../src/editor/contact-gmail-sync';
import { gmailHistoryId, gmailMailboxUrl } from '../../src/editor/contact-gmail-thread';
import { contactReplyMailbox, contactReplySettings, gmailAccessToken, gmailReadScope } from '../../src/editor/contact-reply-settings';

const watchResponse = z.object({ historyId: gmailHistoryId, expiration: z.string().regex(/^\d{1,15}$/) });
const pushEnvelope = z.object({ subscription: z.string(), message: z.object({ data: z.base64() }) });
const gmailNotification = z.object({ emailAddress: z.literal(contactReplyMailbox), historyId: gmailHistoryId });
const bodyLimit = 16_384;

async function renewWatch(topicName: string) {
  const settings = contactReplySettings(gmailReadScope);
  if (!settings) throw new Error('Gmail read authorization is unavailable.');
  const signal = AbortSignal.timeout(7_000);
  const token = await gmailAccessToken(settings, signal);
  const response = await fetch(gmailMailboxUrl('watch'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ topicName }),
    redirect: 'error',
    signal,
  });
  if (!response.ok) throw new Error('Gmail could not renew the mailbox watch.');
  const watch = watchResponse.parse(await response.json());
  if (Number(watch.expiration) <= Date.now()) throw new Error('Gmail returned an expired watch.');
  await syncContactGmail();
}

// Cloud Run requires an authenticated invoker before either route can receive requests.
export function createGmailPushServer(topicName: string, subscription: string) {
  return createServer(async (request, response) => {
    const finish = (status: number) => { response.writeHead(status).end(); };
    const path = request.url;
    if (path !== '/push' && path !== '/renew') return finish(404);
    if (request.method !== 'POST') return finish(405);

    try {
      if (path === '/renew') {
        request.resume();
        await renewWatch(topicName);
        return finish(204);
      }

      const chunks: Buffer[] = [];
      let length = 0;
      for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        length += chunk.length;
        if (length > bodyLimit) {
          request.resume();
          return finish(413);
        }
        chunks.push(chunk);
      }
      let notification: z.infer<typeof gmailNotification>;
      try {
        const envelope = pushEnvelope.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        if (envelope.subscription !== subscription) return finish(403);
        notification = gmailNotification.parse(JSON.parse(Buffer.from(envelope.message.data, 'base64').toString('utf8')));
      } catch {
        return finish(400);
      }
      await syncContactGmail(notification.historyId);
      finish(204);
    } catch {
      console.warn(`DALAYON Gmail ${path === '/push' ? 'notification sync' : 'watch renewal'} failed. The caller should retry.`);
      finish(503);
    }
  });
}

if (import.meta.main) {
  const { GMAIL_PUSH_TOPIC: topic, GMAIL_PUSH_SUBSCRIPTION: subscription,
    NETLIFY_SITE_ID: siteID, NETLIFY_BLOBS_TOKEN: token, PORT: port = '8080' } = process.env;
  if (!topic || !subscription || !siteID || !token || !contactReplySettings(gmailReadScope)) {
    throw new Error('The Gmail push receiver requires its topic, subscription, Netlify project credentials, and Gmail read credentials.');
  }
  setEnvironmentContext({ siteID, token });
  createGmailPushServer(topic, subscription).listen(Number(port), '0.0.0.0');
}
