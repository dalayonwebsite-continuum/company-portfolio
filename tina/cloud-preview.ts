import type { TinaCMS } from 'tinacms';
import { activeEditorApp, gmailEditorApp, gmailSessionRequest, gmailSessionResult, type PreviewSessionStatus } from '../src/lib/editor-pages';

const path = '/_cms/session';
export const cloudPreviewReady = 'dalayon:cloud-preview-ready';
let signedOut = false;
let refreshing: Promise<PreviewSessionStatus> | undefined;
let readTokens: (() => Promise<PreviewTokens | null | undefined>) | undefined;

type PreviewTokens = { id_token?: string; access_token?: string };

async function startCloudPreview(tokens: PreviewTokens | null | undefined): Promise<PreviewSessionStatus> {
  // TinaCloud's redirect login can store only an access token.
  const token = tokens?.id_token ?? tokens?.access_token;
  if (!token) return 'sign-in';
  const response = await fetch(path, {
    method: 'POST', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8_000),
  });
  if (response.status === 401) return 'sign-in';
  return response.ok ? 'ready' : 'unavailable';
}

function previewFrame() {
  return document.querySelector<HTMLIFrameElement>('#tina-iframe');
}

export function renewCloudPreviewSession(): Promise<PreviewSessionStatus> {
  if (signedOut || !readTokens) return Promise.resolve('sign-in');
  const getTokens = readTokens;
  refreshing ??= (async (): Promise<PreviewSessionStatus> => {
    const tokens = await getTokens();
    if (signedOut) return 'sign-in';
    const status = await startCloudPreview(tokens);
    if (signedOut) return 'sign-in';
    if (status === 'ready') {
      window.dispatchEvent(new Event(cloudPreviewReady));
      const frame = previewFrame();
      if (frame?.contentDocument?.querySelector('[data-dalayon-preview-sign-in]')) frame.contentWindow?.location.reload();
    }
    return status;
  })().catch((): PreviewSessionStatus => 'unavailable').finally(() => { refreshing = undefined; });
  return refreshing;
}

export async function stopCloudPreview() {
  signedOut = true;
  await refreshing?.catch(() => {});
  await fetch(path, { method: 'DELETE' });
}

export function refreshCloudPreview(cms: TinaCMS) {
  const client = cms.api.tina;
  if (!client || client.isLocalMode || typeof window === 'undefined') return;
  readTokens = () => client.authProvider.getToken();
  client.onLogin = async ({ token }) => {
    const status = await startCloudPreview(token);
    if (status !== 'ready' && (token?.id_token || token?.access_token)) {
      throw new Error('TinaCloud signed in, but the site could not open an authenticated preview.');
    }
    signedOut = false;
    if (status === 'ready') window.dispatchEvent(new Event(cloudPreviewReady));
  };
  client.onLogout = stopCloudPreview;

  const refresh = () => {
    if (!document.hidden) void renewCloudPreviewSession();
  };
  window.addEventListener('message', (event) => {
    const source = previewFrame()?.contentWindow;
    const { type, requestId } = event.data ?? {};
    if (!source || event.source !== source || event.origin !== location.origin ||
      activeEditorApp(location.hash)?.id !== gmailEditorApp.id || type !== gmailSessionRequest ||
      typeof requestId !== 'string' || !/^[\da-f-]{36}$/i.test(requestId)) return;
    void renewCloudPreviewSession().then((status) => {
      if (source === previewFrame()?.contentWindow) {
        source.postMessage({ type: gmailSessionResult, requestId, status }, location.origin);
      }
    });
  });
  refresh();
  window.setInterval(refresh, 10 * 60 * 1000);
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('focus', refresh);
  window.addEventListener('online', refresh);

  cms.events.subscribe('alerts:add', ({ alert }) => {
    if (alert?.level !== 'success' || !['Document saved!', 'Document created!'].includes(alert.message)) return;
    const channel = new BroadcastChannel('dalayon-content-saved');
    channel.postMessage('refresh');
    channel.close();
    window.dispatchEvent(new Event('dalayon:cloud-content-saved'));
  });
}
