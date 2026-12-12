import { syncContactGmail } from '../../src/editor/contact-gmail-sync';

export const config = { schedule: '* * * * *' };

export default async function syncGmailInquiries() {
  try {
    await syncContactGmail();
    return new Response(null, { status: 204 });
  } catch {
    console.warn('Could not synchronize DALAYON Gmail inquiry previews. The next run will retry.');
    return new Response(null, { status: 503 });
  }
}
