import React from 'react';

const shapes = {
  section: 'M4 4.5h12v4H4zM4 11v3h2m2-3h4m2 0h2v3h-2m-2 0H8',
  article: 'M10 4H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-4m-9 2h3m0-3 5.5-5.5a1.4 1.4 0 0 1 2 2L12 12l-2 .5z',
  document: 'M6 3.5h8a2.5 2.5 0 0 1 2.5 2.5v8a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 14V6A2.5 2.5 0 0 1 6 3.5zM7 7h6m-6 3h6m-6 3h4',
  block: 'M7 4H5a1 1 0 0 0-1 1v2m9-3h2a1 1 0 0 1 1 1v2m0 6v2a1 1 0 0 1-1 1h-2m-6 0H5a1 1 0 0 1-1-1v-2',
  text: 'M4 5h12M4 10h8m-8 5h10',
  heading: 'M4 6V4.5h12V6m-6-1.5V16m-2 0h4',
  button: 'M8 13.5H5a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v1M10 10l1.3 6.5 1.7-2.1 2.8-.6z',
  image: 'M5.5 4h9A1.5 1.5 0 0 1 16 5.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 4 14.5v-9A1.5 1.5 0 0 1 5.5 4zM7.5 8h.01M4 13l3.5-3 2.3 2 2.8-3 3.4 4',
  link: 'M9 13.5 7.5 15a2.5 2.5 0 0 1-3.5-3.5l3-3a2.5 2.5 0 0 1 3.5 0m.5-2L12.5 5A2.5 2.5 0 0 1 16 8.5l-3 3a2.5 2.5 0 0 1-3.5 0',
  mail: 'M4 5h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM3.5 6l6.5 5 6.5-5',
  question: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM8 8a2 2 0 1 1 2.8 1.8c-.8.4-.8.9-.8 1.7m0 2h.01',
  columns: 'M4 4h12v12H4zm6 0v12',
  rows: 'M4 4h12v12H4zm0 6h12',
  icon: 'm10 3 1.8 4.9 5.2 2.1-5.2 2.1L10 17l-1.8-4.9L3 10l5.2-2.1z',
  divider: 'M3.5 10h13',
  copyright: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm2.2 4.7a3 3 0 1 0 0 4.6',
  add: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm-3 7h6m-3-3v6',
} as const;

export type OutlineIconName = keyof typeof shapes;

const sectionIcons = new Map<string, OutlineIconName>([
  ['posts', 'article'], ['story', 'article'], ['text', 'document'],
  ['contact', 'mail'], ['newsletter', 'mail'], ['jumplinks', 'link'],
]);

const blockIcons = new Map<string, OutlineIconName>([
  ['heading', 'heading'], ['eyebrow', 'heading'], ['text', 'text'], ['button', 'button'],
  ['logo', 'image'], ['brand', 'image'], ['icon', 'icon'], ['divider', 'divider'],
  ['contact', 'mail'], ['menu', 'text'], ['policies', 'link'], ['social', 'link'], ['copyright', 'copyright'],
  ['photos', 'image'], ['slides', 'image'], ['messages', 'text'], ['questions', 'question'],
  ['columns', 'columns'], ['rows', 'rows'], ['principles', 'rows'], ['highlights', 'text'], ['metrics', 'text'], ['links', 'link'],
]);

export function sectionIcon(template?: string) {
  return sectionIcons.get(template ?? '') ?? 'section';
}

export function blockIcon(type: string) {
  return blockIcons.get(type) ?? 'block';
}

export function OutlineIcon({ name }: { name: OutlineIconName }) {
  return (
    <svg className="dalayon-outline-icon" data-outline-icon={name} width="15" height="15" viewBox="0 0 20 20"
      fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" focusable="false">
      <path d={shapes[name]} />
    </svg>
  );
}
