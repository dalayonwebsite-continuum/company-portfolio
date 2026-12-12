export function calBookingLink(value?: string | null) {
  const url = value && URL.parse(value.trim());
  if (!url || (url.origin !== 'https://cal.com' && url.origin !== 'https://app.cal.com')) return undefined;
  if (url.username || url.password || !/^\/(?:team\/)?[\w-]+\/[\w-]+\/?$/i.test(url.pathname)) return undefined;

  const calLink = url.pathname.replace(/^\/|\/$/g, '');
  return { calLink, href: `https://cal.com/${calLink}` };
}
