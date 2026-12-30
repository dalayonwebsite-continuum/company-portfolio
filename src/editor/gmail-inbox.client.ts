import { gmailEditorApp, gmailSessionRequest, gmailSessionResult, gmailUnreadMessage, type PreviewSessionStatus } from '../lib/editor-pages';
import { beginEditorAction, showEditorFeedback } from './action-feedback.client';
import { installAppNavigationFeedback } from './app-navigation-feedback.client';

const refreshInterval = 15_000;
let main = document.querySelector<HTMLElement>('[data-gmail-view]');
let refreshTask: Promise<void> | undefined;
let readTask: Promise<void> | undefined;
let changingInquiry = false;
let sending = false;
let requestId = '';
let actionVersion = 0;

function loadWarning(view = main) {
  return view?.dataset.loadNotice ?? (view?.dataset.loadPartial ? 'Some inquiry information is temporarily unavailable. Refresh to check again.' : undefined);
}

installAppNavigationFeedback((kind) => {
  const warning = loadWarning();
  if (warning) return { tone: 'warning', message: warning };
  if (kind === 'search') return { tone: 'success', message: 'Inquiry search results loaded.' };
});

function showStatus(name: 'read' | 'action' | 'refresh', message: string) {
  const status = main?.querySelector('[data-' + name + '-status]');
  if (status) status.textContent = message;
}

function publishUnread() {
  if (!main) return;
  const total = Number(main.dataset.totalUnread);
  const counts: Record<string, number> = { contacts: total, inbox: Number(main.dataset.inboxUnread), spam: Number(main.dataset.spamUnread) };
  for (const badge of main.querySelectorAll<HTMLElement>('[data-unread-count]')) {
    const count = counts[badge.dataset.unreadCount ?? ''];
    badge.hidden = !(count > 0);
    badge.querySelector('[aria-hidden]')!.textContent = String(count || 0);
    badge.querySelector('.sr-only')!.textContent = (count || 0) + ' unread';
  }
  if (Number.isInteger(total) && window.parent !== window) {
    window.parent.postMessage({ type: gmailUnreadMessage, totalUnread: total }, location.origin);
  }
}

function prepareComposer(view = main) {
  const send = view?.querySelector<HTMLButtonElement>('[data-contact-reply] button[type="submit"]');
  if (send) send.disabled = false;
}

function post(path: string, payload: object) {
  return fetch(gmailEditorApp.url + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30_000),
  });
}

function renewGmailSession(): Promise<PreviewSessionStatus> {
  if (window.parent === window) return Promise.resolve('sign-in');
  const requestId = crypto.randomUUID();
  return new Promise((resolve) => {
    const timeout = window.setTimeout(() => finish('unavailable'), 12_000);
    function finish(status: PreviewSessionStatus) {
      window.clearTimeout(timeout);
      window.removeEventListener('message', receive);
      resolve(status);
    }
    function receive(event: MessageEvent) {
      if (event.origin !== location.origin || event.source !== window.parent ||
        event.data?.type !== gmailSessionResult || event.data.requestId !== requestId) return;
      const { status } = event.data;
      if (status === 'ready' || status === 'sign-in' || status === 'unavailable') finish(status);
    }
    window.addEventListener('message', receive);
    window.parent.postMessage({ type: gmailSessionRequest, requestId }, location.origin);
  });
}

function markAsRead() {
  const view = main;
  const inquiry = view?.dataset.inquiryId;
  if (readTask || !view || !inquiry || document.hidden || changingInquiry) return readTask;
  const receipts: string[] = JSON.parse(view.dataset.readReceipts ?? '[]');
  if (!receipts.length) return;
  readTask = (async () => {
    try {
      for (let index = 0; index < receipts.length; index += 25) {
        const response = await post('/read', { inquiry, receipts: receipts.slice(index, index + 25) });
        if (response.status !== 204) throw new Error('Read receipt was not saved.');
      }
      view.dataset.readReceipts = '[]';
      const folder = view.dataset.activeFolder;
      if (folder === 'inbox' || folder === 'spam') {
        const key = folder === 'spam' ? 'spamUnread' : 'inboxUnread';
        for (const field of [key, 'totalUnread']) {
          if (view.dataset[field] !== undefined) view.dataset[field] = String(Math.max(0, Number(view.dataset[field]) - 1));
        }
      }
      publishUnread();
      showStatus('read', '');
    } catch {
      showStatus('read', 'Could not mark this inquiry as read.');
    }
  })().finally(() => { readTask = undefined; });
  return readTask;
}

function updateView(fresh: HTMLElement) {
  if (!main) return;
  prepareComposer(fresh);
  const field = main.querySelector('textarea');
  const preserveComposer = Boolean(field && (field.value || field.form?.contains(document.activeElement) || requestId));
  if (fresh.dataset.inquiryId !== main.dataset.inquiryId) {
    if (preserveComposer) {
      showStatus('refresh', 'This inquiry is unavailable. Copy your draft before leaving the page.');
      return;
    }
    main.replaceWith(fresh);
    main = fresh;
    requestId = '';
    return;
  }

  for (const fragment of fresh.querySelectorAll<HTMLElement>('[data-gmail-fragment]')) {
    const name = fragment.dataset.gmailFragment;
    if (name === 'composer' && preserveComposer) continue;
    if (name === 'messages' && fresh.dataset.mailUnavailable) continue;
    const existing = main.querySelector<HTMLElement>('[data-gmail-fragment="' + name + '"]');
    if (!existing || existing.outerHTML === fragment.outerHTML) continue;
    if (existing.querySelector('[data-inquiry-menu][open]')) continue;
    const focused = document.activeElement;
    const href = focused instanceof HTMLAnchorElement && existing.contains(focused) ? focused.getAttribute('href') : null;
    const focusedMenu = focused && existing.contains(focused) ? focused.closest<HTMLElement>('[data-inquiry-menu]') : null;
    existing.replaceWith(fragment);
    if (href) {
      const links = fragment.matches('a') ? [fragment] : [...fragment.querySelectorAll('a')];
      links.find((link) => link.getAttribute('href') === href)?.focus({ preventScroll: true });
    }
    if (focusedMenu) {
      const sameMenu = [...fragment.querySelectorAll<HTMLElement>('[data-inquiry-menu]')]
        .find((menu) => menu.dataset.inquiryMenu === focusedMenu.dataset.inquiryMenu);
      (sameMenu?.querySelector<HTMLElement>('summary') ?? main.querySelector<HTMLElement>('[data-refresh-gmail]'))
        ?.focus({ preventScroll: true });
    }
  }
  for (const key of ['totalUnread', 'inboxUnread', 'spamUnread', 'activeFolder', 'readReceipts', 'loadNotice', 'loadPartial']) {
    const value = fresh.dataset[key];
    if (value === undefined) delete main.dataset[key];
    else main.dataset[key] = value;
  }
}

function refresh(manual = false, feedback?: ReturnType<typeof beginEditorAction>): Promise<void> {
  if (!main || document.hidden || sending || changingInquiry) {
    feedback?.finish('warning', 'Wait for the current inquiry action before refreshing.');
    return Promise.resolve();
  }
  const busy = refreshTask ?? readTask;
  if (busy) return manual ? busy.then(() => refresh(true, feedback)) : busy;
  const version = actionVersion;
  const button = main.querySelector<HTMLButtonElement>('[data-refresh-gmail]');
  if (manual && button) button.disabled = true;
  refreshTask = (async () => {
    try {
      const getView = () => fetch(location.pathname + location.search, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
      let response = await getView();
      if (response.status === 401) {
        const status = await renewGmailSession();
        if (version !== actionVersion || document.hidden) { feedback?.dismiss(); return; }
        if (status === 'unavailable') {
          const message = 'Gmail could not reconnect. It will try again automatically.';
          showStatus('refresh', message);
          feedback?.finish('warning', message);
          return;
        }
        if (status === 'ready') response = await getView();
      }
      if (response.status === 401) {
        const message = 'Sign in to TinaCMS again to refresh Gmail.';
        showStatus('refresh', message);
        feedback?.finish('warning', message);
        return;
      }
      if (response.status === 403) {
        const message = 'Gmail is available to the project owner and TinaCloud admins.';
        showStatus('refresh', message);
        feedback?.finish('failed', message);
        return;
      }
      if (!response.ok || response.redirected) throw new Error('Gmail refresh failed.');
      const html = new DOMParser().parseFromString(await response.text(), 'text/html');
      const fresh = html.querySelector<HTMLElement>('[data-gmail-view][data-live]');
      if (!fresh) throw new Error('Gmail view missing.');
      if (version !== actionVersion || document.hidden) { feedback?.dismiss(); return; }
      showStatus('refresh', '');
      updateView(fresh);
      publishUnread();
      await markAsRead();
      const warning = loadWarning(fresh);
      if (warning && manual) showStatus('refresh', warning);
      feedback?.finish(warning ? 'warning' : 'success', warning ?? 'Inquiries refreshed.');
    } catch {
      const message = 'Gmail could not refresh. Try again.';
      if (manual) showStatus('refresh', message);
      feedback?.finish('failed', message);
    }
  })().finally(() => {
    refreshTask = undefined;
    if (button) button.disabled = false;
  });
  return refreshTask;
}

async function changeInquiry(button: HTMLButtonElement) {
  const menu = button.closest<HTMLDetailsElement>('[data-inquiry-menu]');
  const inquiry = menu?.dataset.inquiryMenu;
  const action = button.dataset.inquiryAction;
  if (!menu || !inquiry || !action || changingInquiry || sending) return;
  const back = main?.querySelector<HTMLAnchorElement>('[data-gmail-fragment="back"]');
  if (main?.querySelector('textarea')?.value.trim()) {
    const message = 'Send or clear your reply draft before moving this inquiry.';
    showStatus('action', message);
    showEditorFeedback('warning', message);
    menu.open = false;
    menu.querySelector('summary')?.focus();
    return;
  }
  actionVersion++;
  changingInquiry = true;
  menu.open = false;
  menu.querySelector('summary')?.focus();
  const feedback = beginEditorAction(menu.querySelector('summary'), 'Updating inquiry…');
  showStatus('action', 'Updating inquiry…');
  let message: string;
  try {
    await readTask;
    const response = await post('/actions', { inquiry, action });
    const result = await response.json();
    if (typeof result.message !== 'string') throw new Error('Invalid action response.');
    if (!response.ok) {
      showStatus('action', result.message);
      feedback.finish(response.status >= 500 || response.status === 409 ? 'warning' : 'failed', result.message);
      return;
    }
    message = result.message;
    if (back) history.replaceState(null, '', back.href);
  } catch {
    const message = 'Could not confirm the change. Try again.';
    showStatus('action', message);
    feedback.finish('warning', message);
    return;
  } finally {
    changingInquiry = false;
  }
  feedback.update('Loading the updated inquiries…');
  await refresh(true);
  showStatus('action', message);
  const refreshWarning = main?.querySelector('[data-refresh-status]')?.textContent;
  feedback.finish(refreshWarning ? 'warning' : 'success', refreshWarning ? `${message} ${refreshWarning}` : message);
  if (back && !main?.dataset.inquiryId) main?.querySelector<HTMLElement>('[data-refresh-gmail]')?.focus();
}

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  for (const menu of main?.querySelectorAll<HTMLDetailsElement>('[data-inquiry-menu][open]') ?? []) {
    if (!menu.contains(target)) menu.open = false;
  }
  const button = target?.closest<HTMLButtonElement>('button');
  if (button?.hasAttribute('data-refresh-gmail') && !button.disabled) {
    const feedback = beginEditorAction(button, 'Refreshing inquiries…');
    button.disabled = true;
    void refresh(true, feedback).finally(() => { button.disabled = false; });
  }
  if (button?.hasAttribute('data-inquiry-action')) void changeInquiry(button);
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  for (const menu of main?.querySelectorAll<HTMLDetailsElement>('[data-inquiry-menu][open]') ?? []) {
    menu.open = false;
    if (menu.contains(document.activeElement)) menu.querySelector('summary')?.focus();
  }
});

document.addEventListener('change', (event) => {
  const control = event.target;
  if (control instanceof HTMLSelectElement && control.hasAttribute('data-gmail-sort')) control.form?.requestSubmit();
});

document.addEventListener('submit', async (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.hasAttribute('data-contact-reply')) return;
  event.preventDefault();
  const field = form.querySelector('textarea');
  const send = form.querySelector('button');
  const status = main?.querySelector<HTMLElement>('[data-reply-status]');
  if (!field || !send || !status || send.disabled || changingInquiry) return;
  if (!field.value.trim()) {
    const message = 'Write a message before sending.';
    status.textContent = message;
    showEditorFeedback('warning', message);
    field.focus();
    return;
  }

  requestId ||= crypto.randomUUID();
  actionVersion++;
  sending = send.disabled = field.readOnly = true;
  const feedback = beginEditorAction(send, 'Sending reply…');
  status.textContent = 'Sending reply…';
  send.textContent = 'Sending…';
  let nextLabel = 'Send reply';
  let sent = false;
  try {
    const response = await post('/reply', { inquiry: form.dataset.contactReply, message: field.value, requestId });
    if (response.status === 401) {
      const message = 'Your TinaCMS session expired. Copy your reply before signing in again.';
      status.textContent = message;
      feedback.finish('warning', message);
      return;
    }
    const result = await response.json();
    if (typeof result.message !== 'string') throw new Error('Invalid reply response.');
    status.textContent = result.message;
    if (response.ok && (result.state === 'sent' || result.state === 'accepted')) {
      form.reset();
      requestId = '';
      sent = result.state === 'sent';
    }
    feedback.finish(sent ? 'success' : result.state === 'accepted' || result.state === 'unknown' ? 'warning' : 'failed', result.message);
    if (result.state === 'unknown') nextLabel = 'Check send status';
  } catch {
    const message = 'Could not confirm the reply. Retry to finish sending or check its status.';
    status.textContent = message;
    feedback.finish('warning', message);
    nextLabel = 'Retry send';
  } finally {
    sending = send.disabled = false;
    field.readOnly = nextLabel !== 'Send reply';
    send.textContent = nextLabel;
  }
  if (sent) {
    history.replaceState(null, '', '#latest-reply');
    await refresh(true);
    main?.querySelector('#latest-reply')?.scrollIntoView({ block: 'nearest' });
  }
});

if (main?.dataset.live === 'true') {
  prepareComposer();
  publishUnread();
  void markAsRead();
  const resume = () => { if (!document.hidden) void refresh(); };
  window.setInterval(resume, refreshInterval);
  window.addEventListener('focus', resume);
  window.addEventListener('online', resume);
  window.addEventListener('pageshow', (event) => { if (event.persisted) resume(); });
  document.addEventListener('visibilitychange', resume);
}
