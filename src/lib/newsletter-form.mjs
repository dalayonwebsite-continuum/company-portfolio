/** @param {unknown} name */
export function isNewsletterFormName(name) {
  return typeof name === 'string' && /^newsletter(?:-[a-z0-9]+)*$/.test(name);
}
