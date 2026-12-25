// Tina's admin bundle is a separate document from the visitor preview iframe.
// Keep these overrides in the admin, outside rich-text content and color samples.
const admin = 'body.tina-tailwind';
const content = ':is(.tina-prose *, [data-slate-editor] *, .swatch-inner, .swatch-inner *)';
const actions = ':is(button:not([role="switch"], [role="checkbox"], [role="radio"], :has(.swatch-inner)), a, [role="button"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"])';
const textFields = ':is(input:not([type]), input:is([type="text"], [type="search"], [type="email"], [type="url"], [type="tel"], [type="password"], [type="number"], [type="date"], [type="datetime-local"], [type="time"]), textarea, select)';
const disabled = ':is(:disabled, [aria-disabled="true"], [data-disabled]:not([data-disabled="false"]))';

const styles = `
/* Native Tina uses gray-300/400 for file paths, descriptions, empty lists and action icons. */
${admin} :is(.text-gray-300, .text-gray-400):not(${content}) {
  color: #545d71;
}
${admin} ${actions}:not(${content}) svg.text-gray-200 { color: #545d71; }

/* Restore full contrast to native sidebar links and their icons. */
${admin} :is(button, a).tracking-wide.text-gray-500.opacity-90 {
  opacity: 1;
  color: #545d71;
}
${admin} :is(button, a).tracking-wide.text-gray-500.opacity-90:hover { color: #244f8f; }
${admin} :is(button, a).tracking-wide.text-gray-500.opacity-90 svg.opacity-80 { opacity: 1; }

/* Keep orange, blue and destructive action states distinct, including their hover state. */
${admin} ${actions}:is(.text-blue-300, .text-blue-400, .text-blue-500, .text-blue-600):not(${content}) { color: #244f8f; }
${admin} ${actions}:is(.hover\\:text-blue-400, .hover\\:text-blue-500, .hover\\:text-blue-600):hover:not(${content}) { color: #244f8f; }
${admin} ${actions}.text-white:is(.bg-tina-orange, .bg-orange-400, .bg-orange-500, .bg-orange-600):not(${content}),
${admin} ${actions}.text-white.bg-tina-orange-dark:hover:not(${content}) { background-color: #a53b0c; }
${admin} ${actions}.text-white:is(.bg-blue-400, .bg-blue-500, .bg-blue-600):not(${content}) { background-color: #244f8f; }
${admin} ${actions}.text-white:is(.bg-red-400, .bg-red-500, .bg-red-600):not(${content}),
${admin} ${actions}.bg-destructive:not(${content}) { background-color: #b42318; }
${admin} ${actions}.text-destructive:not(${content}) { color: #9c3030; }
${admin} ${actions}[data-variant="destructive"] svg:not(${content}) { color: #9c3030 !important; }

/* Disabled actions stay neutral and retain their genuine disabled state and behavior. */
${admin} ${actions}${disabled}:not(${content}) {
  opacity: 1;
  color: #43516a;
  background-color: #eef2f7;
  border-color: #77869d;
  cursor: not-allowed;
}
${admin} ${actions}${disabled}:not(${content}) svg { color: inherit; }

/* Placeholder text and genuine read-only/disabled values remain legible. */
${admin} ${textFields}:not(${content})::placeholder { color: #545d71; opacity: 1; }
${admin} ${textFields}:is(.border-gray-100, .border-gray-200, .border-gray-300, .border-input):not(${content}) { border-color: #77869d; }
${admin} ${textFields}:is(:disabled, [readonly], [aria-disabled="true"], .opacity-50.pointer-events-none):not(${content}) {
  opacity: 1;
  color: #43516a;
  -webkit-text-fill-color: currentColor;
  background-color: #eef2f7;
  border-color: #77869d;
}
${admin} select option:disabled { color: #545d71; }

/* Tina draws its off-state toggle thumb in a low-contrast neutral. Keep its state colors. */
${admin} label[role="switch"] > div.border-gray-200 { border-color: #77869d; }
${admin} label[role="switch"] .bg-gray-250 { background-color: #64748b; border-color: #64748b; }
${admin} label[role="switch"][style*="pointer-events: none"] { opacity: 1 !important; }
${admin} div:has(> div > label[role="switch"]) > span.text-blue-500 { color: #244f8f; }
`;

export function installAdminContrastStyles() {
  if (document.head.querySelector('[data-dalayon-admin-contrast-styles]')) return;
  const style = document.createElement('style');
  style.dataset.dalayonAdminContrastStyles = '';
  style.textContent = styles;
  document.head.append(style);
}
