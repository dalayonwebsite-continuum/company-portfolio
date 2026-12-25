// Tina's native FieldMeta labels refer to field names, while several of its input
// components only receive a name and no matching id. Wire up the native controls
// in their own field wrappers, including when an editor panel is mounted again.
export function labelNativeFields(root: HTMLElement) {
  const selector = 'input:not([type="hidden"]), select, textarea';
  let nextId = 0;
  let frame = 0;

  function uniqueId(kind: string) {
    let id: string;
    do { id = `dalayon-${kind}-${++nextId}`; } while (document.getElementById(id));
    return id;
  }

  function labelField(label: HTMLLabelElement) {
    const fieldName = label.htmlFor.startsWith('dalayon-native-field-')
      ? label.dataset.dalayonNativeField : label.htmlFor;
    if (!fieldName || !label.parentElement) return;
    const candidates = Array.from(label.parentElement.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(selector))
      .filter((control) => control.name === fieldName || control.id === fieldName);
    if (candidates.length !== 1) return;
    const [control] = candidates;
    if (label.control !== control) {
      if (!control.id || document.getElementById(control.id) !== control) control.id = uniqueId('native-field');
      if (label.htmlFor !== control.id) label.htmlFor = control.id;
      label.dataset.dalayonNativeField = fieldName;
    }

    // Keep native association for mouse and keyboard activation, and keep help
    // copy in the accessible description when Tina puts it inside the label.
    const description = label.querySelector<HTMLElement>(':scope > span.italic');
    if (!description || control.hasAttribute('aria-labelledby')) return;
    const name = Array.from(label.childNodes).filter((part) => part !== description)
      .map((part) => part.textContent).join('').trim();
    if (!name) return;
    if (!control.hasAttribute('aria-label') || control.dataset.dalayonNativeLabel === '') {
      if (control.getAttribute('aria-label') !== name) control.setAttribute('aria-label', name);
      control.dataset.dalayonNativeLabel = '';
    }
    description.id ||= uniqueId('native-field-help');
    const descriptions = (control.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
    if (!descriptions.includes(description.id)) control.setAttribute('aria-describedby', [...descriptions, description.id].join(' '));
  }

  function scan() {
    frame = 0;
    root.querySelectorAll<HTMLLabelElement>('label[for]').forEach(labelField);
  }

  const observer = new MutationObserver(() => {
    if (!frame) frame = requestAnimationFrame(scan);
  });
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['for', 'id', 'name'] });
  scan();
}
