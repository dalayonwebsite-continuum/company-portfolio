import { beginEditorAction, showEditorFeedback } from './action-feedback.client';

type NavigationKind = 'load' | 'search' | 'refresh' | 'times' | 'booking';
type NavigationResult = { tone: 'success' | 'warning' | 'failed'; message: string };

// Native same-frame requests replace the document. Remember just the action type
// so the replacement document can report its actual result without replaying it.
export function installAppNavigationFeedback(result: (kind: NavigationKind) => NavigationResult | undefined) {
  const storageKey = `dalayon-app-navigation:${location.pathname}`;
  const maxAge = 5 * 60_000;
  const labels: Record<NavigationKind, string> = {
    load: 'Loading records…', search: 'Searching inquiries…', refresh: 'Refreshing records…',
    times: 'Checking available times…', booking: 'Updating booking…',
  };
  let active: ReturnType<typeof beginEditorAction> | undefined;
  let timer: number | undefined;

  try {
    const stored = sessionStorage.getItem(storageKey);
    sessionStorage.removeItem(storageKey);
    const pending = stored ? JSON.parse(stored) : undefined;
    if (pending && Object.hasOwn(labels, pending.kind) && Date.now() - pending.started < maxAge) {
      const outcome = result(pending.kind);
      if (outcome) showEditorFeedback(outcome.tone, outcome.message);
    }
  } catch {
    // Feedback storage is optional, including in a restricted preview frame.
  }

  function start(control: HTMLElement, kind: NavigationKind) {
    active = beginEditorAction(control, labels[kind]);
    try { sessionStorage.setItem(storageKey, JSON.stringify({ kind, started: Date.now() })); } catch { /* Native request can still proceed. */ }
    timer = window.setTimeout(() => {
      active?.finish('warning', kind === 'booking'
        ? 'The booking result is taking longer than expected. Check its current status before trying again.'
        : 'The request is taking longer than expected. Check the current page before trying again.');
      active = undefined;
    }, 60_000);
  }

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[data-app-load]') : null;
    if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin || url.pathname !== location.pathname) return;
    if (active) { event.preventDefault(); return; }
    start(link, link.dataset.appLoad === 'refresh' ? 'refresh' : 'load');
  });

  document.addEventListener('submit', (event) => {
    const form = event.target;
    if (event.defaultPrevented || !(form instanceof HTMLFormElement) || !form.hasAttribute('data-app-action')) return;
    if (active) { event.preventDefault(); return; }
    const submitter = (event as SubmitEvent).submitter;
    const kind = form.dataset.appAction === 'search' && !submitter ? 'load' : form.dataset.appAction;
    if (kind !== 'search' && kind !== 'times' && kind !== 'booking' && kind !== 'load') return;
    start(submitter instanceof HTMLElement ? submitter : form, kind);
  });

  window.addEventListener('pageshow', (event) => {
    if (!event.persisted || !active) return;
    window.clearTimeout(timer);
    active.dismiss();
    active = undefined;
    try { sessionStorage.removeItem(storageKey); } catch { /* No feedback marker to clear. */ }
  });
}
