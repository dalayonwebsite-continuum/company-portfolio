import React from 'react';

import { iconPaths } from './admin-menu-icon-paths';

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
