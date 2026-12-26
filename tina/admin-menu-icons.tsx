import React from 'react';

const iconPaths = {
  homepage: 'M3 11 12 3.5 21 11M5.5 10v10.5h13V10M10 20.5v-6h4v6',
  pages: 'M8 3h7l4 4v12H8zM15 3v5h4M5 5H3.5v16H16v-1M11 12h5m-5 3.5h5',
  caseStudies: 'M3 8h18v12H3zM8 8V5h8v3M3 12l7 2h4l7-2M10 12.5v3h4v-3',
  blogs: 'M5 3h14v18H5zM8 6.5h8v4H8zM8 14h8m-8 3h5',
  header: 'M3 5h18v14H3zM3 9.5h18M6 7.3h3m2.5 0H18M6.5 13.5h7',
  footer: 'M3 5h18v14H3zM3 14.5h18M6.5 10.5h7M6 16.7h3m2.5 0H18',
  settings: 'M9 4h6l.6 2.5 2 .9 2.2-1.2 2 3.5-2 1.8v2.4l2 1.8-2 3.5-2.2-1.2-2 .9-.6 2.5H9l-.6-2.5-2-.9-2.2 1.2-2-3.5 2-1.8v-2.4l-2-1.8 2-3.5 2.2 1.2 2-.9L9 4ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  policies: 'M5 3h10l4 4v14H5zM15 3v5h4M8.5 12l2.2 2.2 4.8-5M8.5 17.5h7',
  privacy: 'M12 3 20 6v6c0 4.2-3.1 7-8 9-4.9-2-8-4.8-8-9V6l8-3ZM9.5 11V9a2.5 2.5 0 0 1 5 0v2M8.5 11h7v5h-7zM12 13v1',
  updates: 'M20.5 10A8.7 8.7 0 0 0 5.7 5.8L4 7.5m0-4v4h4M3.5 14a8.7 8.7 0 0 0 14.8 4.2l1.7-1.7m0 4v-4h-4',
  inquiries: 'M3 5.5h18v13H3zM3 6l9 7 9-7M3 18.5l6-5m12 5-6-5',
  klaviyo: 'M4 11.5 20.5 4l-4.8 17-4.3-7.2L4 11.5ZM11.4 13.8 20.5 4M3 17h4m-2 4h5',
  forms: 'M8 5H4v16h16V5h-4M9 3h6l1 4H8l1-4ZM8 12h2v2H8zM8 17h2m3-5h4m-4 5h4',
  bookings: 'M3.5 6h17v15h-17zM7 3v5m10-5v5M3.5 10h17M9 15l2 2 4-4',
  site: 'M3 5h18v14H3zM3 9h18M6 7h.1M9 7h.1M7 13h10m-10 3h6',
  viewSite: 'M12.5 4a8 8 0 1 0 7.5 10M4 12h15M12 4c-2.5 3-3.4 5.6-3.4 8s.9 5 3.4 8M15 4h5v5m0-5-6 6',
  media: 'M3 4h18v16H3zM6 16l4-5 4 4 2.5-3L21 17M16.5 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z',
  mediaUsage: 'M3 3h18v18H3zM7 16v2m5-6v6m5-10v10',
  password: 'M14 9a4 4 0 1 1 4 4h-2l-2 2h-2v2h-2v2H6v-4l8-6ZM17.5 9h.1',
  projectConfig: 'M5 4v16m7-16v16m7-16v16M3 8h4v4H3zM10 13h4v4h-4zM17 6h4v4h-4z',
  users: 'M11 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM3.5 20v-2a5 5 0 0 1 5-5h5a5 5 0 0 1 5 5v2ZM19 6a3 3 0 0 1 0 5m1 3a4 4 0 0 1 2 3.5V20',
  support: 'M20 11.5a8 8 0 1 0-15.5 2.8L3 21l6-2a8 8 0 0 0 11-7.5ZM9.5 8.5a2.5 2.5 0 1 1 4 2c-1 .8-1.5 1.2-1.5 3M12 16h.1',
  eventLog: 'M5 4h14v16H5zM8 8h8m-8 4h8m-8 4h5M3 4h2M3 20h2',
  releases: 'M11 4H4v16h16v-9M14 4h6v6m0-6-8 8M7.5 10h2m-2 4h5m-5 3h8',
  logout: 'M12 4H4v16h8M9 12h12m-4-4 4 4-4 4',
  cloud: 'M7 18H5a4 4 0 0 1-.2-8 6 6 0 0 1 11-2.9A5.5 5.5 0 1 1 18.5 18H17M12 11v8m-3-3 3 3 3-3',
  seo: 'M10 3.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13ZM15 15l5.5 5.5M7 10h6m-3-3v6',
  legal: 'M3 8l9-5 9 5H3ZM5 10v8m5-8v8m4-8v8m5-8v8M3 21h18',
  categories: 'M3 4h8l10 10-7 7L3 10V4ZM7 8h.1',
  theme: 'M4 4h16v13H4zM8 21h8m-4-4v4M16 7a3.5 3.5 0 1 0 0 7 3.9 3.9 0 0 1 0-7Z',
  breadcrumbs: 'M4 5h4v4H4zM10 10h4v4h-4zM16 15h4v4h-4zM8 7h4v3m2 2h4v3',
  colors: 'M12 3a9 9 0 1 0 0 18h2.5a2 2 0 0 0 1.5-3.3 1.5 1.5 0 0 1 1.1-2.5H19A3 3 0 0 0 22 12c0-5-4.5-9-10-9ZM6.5 10h.1M10 6.5h.1M15 6.5h.1M18 9.5h.1',
  typography: 'M4 5h12M10 5v14m-4 0h8M15 12h6m-3 0v7m-2 0h4',
  pageLayout: 'M3 4h18v16H3zM3 9h18M9 9v11M12 13h6m-6 3h4',
  buttons: 'M5 5h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-3M9 13H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM11 11l3 10 2.3-4.3 4.2-1.7-9.5-4Z',
  generic: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
} as const;

export type MenuIconName = keyof typeof iconPaths;

const collectionIcons: Record<string, MenuIconName | undefined> = {
  page: 'homepage',
  sitePage: 'pages',
  project: 'caseStudies',
  blog: 'blogs',
  headerGroup: 'header',
  footerGroup: 'footer',
  siteSettings: 'settings',
  policies: 'policies',
  privacyRetention: 'privacy',
  systemUpdates: 'updates',
  websiteActivityApp: 'inquiries',
  klaviyoApp: 'klaviyo',
  netlifyFormsApp: 'forms',
  bookingsApp: 'bookings',
};

const labelIcons: Record<string, MenuIconName | undefined> = {
  'home': 'homepage',
  'homepage': 'homepage',
  'pages': 'pages',
  'case studies': 'caseStudies',
  'blog': 'blogs',
  'blogs': 'blogs',
  'header': 'header',
  'footer': 'footer',
  'global settings': 'settings',
  'policies': 'policies',
  'privacy & retention': 'privacy',
  'privacy and retention': 'privacy',
  'system updates': 'updates',
  'inquiries': 'inquiries',
  'klaviyo': 'klaviyo',
  'netlify forms': 'forms',
  'bookings': 'bookings',
  'site': 'site',
  'view site': 'viewSite',
  'view website': 'viewSite',
  'visit site': 'viewSite',
  'media': 'media',
  'media manager': 'media',
  'media usage': 'mediaUsage',
  'change password': 'password',
  'project config': 'projectConfig',
  'user management': 'users',
  'support': 'support',
  'event log': 'eventLog',
  'see latest releases': 'releases',
  'latest releases': 'releases',
  'log out': 'logout',
  'logout': 'logout',
  'sign out': 'logout',
  'setup cloud': 'cloud',
};

export function nativeMenuIconName(label: string): MenuIconName | undefined {
  const normalized = label.trim().replace(/\s+/g, ' ').toLowerCase();
  return Object.hasOwn(labelIcons, normalized) ? labelIcons[normalized] : undefined;
}

export function menuIconName(collectionId: string | undefined, label?: string): MenuIconName {
  if (collectionId && Object.hasOwn(collectionIcons, collectionId)) return collectionIcons[collectionId] ?? 'generic';
  return (label && nativeMenuIconName(label)) || 'generic';
}

export function MenuIcon({ name }: { name: MenuIconName }) {
  return (
    <svg data-dalayon-menu-icon={name} width="18" height="18" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" focusable="false">
      <path d={iconPaths[name]} />
    </svg>
  );
}

export function createMenuIcon(name: MenuIconName): SVGSVGElement {
  const namespace = 'http://www.w3.org/2000/svg';
  const icon = document.createElementNS(namespace, 'svg');
  icon.setAttribute('data-dalayon-menu-icon', name);
  icon.setAttribute('width', '18');
  icon.setAttribute('height', '18');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('fill', 'none');
  icon.setAttribute('stroke', 'currentColor');
  icon.setAttribute('stroke-width', '1.8');
  icon.setAttribute('stroke-linecap', 'round');
  icon.setAttribute('stroke-linejoin', 'round');
  icon.setAttribute('aria-hidden', 'true');
  icon.setAttribute('focusable', 'false');
  const path = document.createElementNS(namespace, 'path');
  path.setAttribute('d', iconPaths[name]);
  icon.append(path);
  return icon;
}
