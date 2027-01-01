import {
  checkProviderAccount, readPublicProviderCompatibility,
} from '../lib/provider-compatibility.mjs';
import { contactReplyMailbox, contactReplySettings, gmailAccessToken, gmailReadScope } from './contact-reply-settings';
import { klaviyoListSettings } from './klaviyo-status';
import { contactSiteId } from './website-activity';

type ProviderReport = Awaited<ReturnType<typeof readPublicProviderCompatibility>>;
type AccountResult = Awaited<ReturnType<typeof checkProviderAccount>>;

let publicCache: { expiresAt: number; result: Promise<ProviderReport> } | undefined;
let ownerCache: { expiresAt: number; result: Promise<ProviderReport> } | undefined;

function publicReport() {
  if (!publicCache || publicCache.expiresAt <= Date.now()) {
    publicCache = { expiresAt: Date.now() + 5 * 60_000, result: readPublicProviderCompatibility() };
  }
  return publicCache.result;
}

async function gmailAccount(): Promise<AccountResult> {
  const credentials = contactReplySettings(gmailReadScope);
  if (!credentials) return { state: 'unconfigured' };
  try {
    const token = await gmailAccessToken(credentials, AbortSignal.timeout(4_000));
    return checkProviderAccount('Gmail', { token, mailbox: contactReplyMailbox });
  } catch { return { state: 'unavailable' }; }
}

async function verifiedConnections(): Promise<ProviderReport> {
  const [publicStatus, netlify, klaviyo, cal, gmail] = await Promise.all([
    publicReport(),
    checkProviderAccount('Netlify', { token: process.env.NETLIFY_FORMS_API_TOKEN?.trim(), siteId: contactSiteId() }),
    checkProviderAccount('Klaviyo', klaviyoListSettings()),
    checkProviderAccount('Cal.com', { apiKey: process.env.CALCOM_API_KEY?.trim(), eventTypeId: process.env.CALCOM_EVENT_TYPE_ID?.trim() }),
    gmailAccount(),
  ]);
  const checks = new Map<string, { result: AccountResult; detail: string }>([
    ['Netlify', { result: netlify, detail: 'Read-only Forms metadata probe. Exact deployment still requires separate verification.' }],
    ['Klaviyo', { result: klaviyo, detail: 'Read-only configured list metadata probe. No profiles were read.' }],
    ['Cal.com', { result: cal, detail: 'Read-only configured event type metadata probe. No customer bookings were read.' }],
    ['Gmail', { result: gmail, detail: 'Read-only mailbox profile probe. No messages were read or sent.' }],
  ]);
  return {
    checkedAt: new Date().toISOString(),
    providers: publicStatus.providers.map(provider => {
      if (provider.name === 'TinaCloud') return { ...provider, connectionState: 'verified',
        detail: 'The current DALAYON owner session is verified. Content indexing and editing require the separate preview checks.' };
      const check = checks.get(provider.name);
      if (!check) return provider;
      const state = check.result.state;
      const connectionState = state === 'verified' || state === 'unavailable' || state === 'unconfigured' ? state : 'manual';
      const lifecycle = check.result.deprecation && provider.lifecycle?.state === 'supported'
        ? { ...provider.lifecycle, state: 'review' as const }
        : provider.lifecycle;
      return { ...provider, connectionState, lifecycle,
        detail: check.detail + (check.result.deprecation ? ' The provider returned a deprecation or sunset header.' : '') };
    }),
  };
}

/** Called only by the authenticated owner dashboard. Unverified and staging
 * callers never receive or execute credentialed checks. The cache holds only
 * sanitized states and timestamps; credentials are never retained in reports. */
export async function loadProviderCompatibility({ ownerVerified = false, isolated = false } = {}): Promise<ProviderReport> {
  if (!ownerVerified || isolated || process.env.PUBLIC_DALAYON_UPDATE_PREVIEW === '1' || import.meta.env?.DEV) {
    const report = await publicReport();
    return { ...report, providers: report.providers.map(provider => ({ ...provider, connectionState: 'isolated' })) };
  }
  if (!ownerCache || ownerCache.expiresAt <= Date.now()) {
    ownerCache = { expiresAt: Date.now() + 5 * 60_000, result: verifiedConnections() };
  }
  return ownerCache.result;
}
