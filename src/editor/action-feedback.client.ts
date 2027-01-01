import './action-feedback.css';

export type EditorFeedbackTone = 'success' | 'warning' | 'failed' | 'info';

const labels = {
  pending: 'Working…',
  success: 'Success',
  warning: 'Warning',
  failed: 'Failed',
  info: 'Information',
};

type FeedbackTone = EditorFeedbackTone | 'pending';
const originalBusy = new WeakMap<HTMLElement, string | null>();

export function setEditorControlBusy(control: HTMLElement | null, busy: boolean) {
  if (!control) return;
  if (busy) {
    if (!originalBusy.has(control)) originalBusy.set(control, control.getAttribute('aria-busy'));
    control.dataset.editorActionBusy = 'true';
    control.setAttribute('aria-busy', 'true');
  } else if (originalBusy.has(control)) {
    delete control.dataset.editorActionBusy;
    const previous = originalBusy.get(control);
    if (previous == null) control.removeAttribute('aria-busy');
    else control.setAttribute('aria-busy', previous);
    originalBusy.delete(control);
  }
}

function feedbackContainer() {
  let container = document.querySelector<HTMLElement>('[data-editor-feedback-container]');
  if (!container) {
    container = document.createElement('div');
    container.dataset.editorFeedbackContainer = '';
    document.body.append(container);
  }
  return container;
}

function createFeedback(tone: FeedbackTone, message: string) {
  const container = feedbackContainer();
  const notice = document.createElement('div');
  notice.dataset.editorFeedback = tone;
  const icon = document.createElement('span');
  icon.className = 'editor-feedback-icon';
  icon.setAttribute('aria-hidden', 'true');
  const content = document.createElement('div');
  content.className = 'editor-feedback-content';
  const title = document.createElement('strong');
  const body = document.createElement('div');
  content.append(title, body);
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'editor-feedback-close';
  close.setAttribute('aria-label', 'Dismiss notification');
  close.textContent = '×';
  let hiddenByUser = false;
  close.addEventListener('click', () => {
    hiddenByUser = true;
    notice.remove();
  });
  notice.append(icon, content, close);

  function render(nextTone: FeedbackTone, nextMessage: string) {
    notice.dataset.editorFeedback = nextTone;
    content.setAttribute('role', nextTone === 'failed' ? 'alert' : 'status');
    title.textContent = labels[nextTone];
    body.textContent = nextMessage;
    icon.textContent = nextTone === 'success' ? '✓' : nextTone === 'warning' ? '!' : nextTone === 'failed' ? '×' : nextTone === 'info' ? 'i' : '';
    if (!notice.isConnected && (!hiddenByUser || nextTone !== 'pending')) container.prepend(notice);
    // Keep outstanding operations visible while bounding older completed notices.
    const completed = Array.from(container.querySelectorAll('[data-editor-feedback]:not([data-editor-feedback="pending"])'));
    completed.slice(4).forEach((entry) => entry.remove());
    if (nextTone !== 'pending') window.setTimeout(() => notice.remove(), nextTone === 'success' || nextTone === 'info' ? 8000 : 15000);
  }
  render(tone, message);
  return { render, dismiss: () => notice.remove() };
}

export function showEditorFeedback(tone: EditorFeedbackTone, message: string) {
  createFeedback(tone, message);
}

export function beginEditorAction(control: HTMLElement | null, message: string) {
  setEditorControlBusy(control, true);
  const feedback = createFeedback('pending', message);
  let finished = false;
  return {
    update(nextMessage: string) {
      if (!finished) feedback.render('pending', nextMessage);
    },
    finish(tone: EditorFeedbackTone, nextMessage: string) {
      if (finished) return;
      finished = true;
      setEditorControlBusy(control, false);
      feedback.render(tone, nextMessage);
    },
    dismiss() {
      finished = true;
      setEditorControlBusy(control, false);
      feedback.dismiss();
    },
  };
}
