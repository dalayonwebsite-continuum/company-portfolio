export function isEditorFormPreview(pathname: string) {
  return pathname.startsWith('/_cms/');
}

export function isContactFormName(name: string) {
  return name === 'contact' || name.startsWith('contact-');
}

export function staticFormAttributes(kind: 'contact' | 'newsletter', pathname: string, index: number, primary: boolean) {
  const pageKey = pathname.split('/').filter(Boolean).join('-');
  return {
    name: [kind, pageKey, primary ? '' : String(index + 1)].filter(Boolean).join('-'),
    method: 'POST',
    'data-netlify': 'true',
    'netlify-honeypot': 'bot-field',
  } as const;
}
