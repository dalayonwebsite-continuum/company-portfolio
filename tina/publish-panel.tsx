import React, { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { Form } from 'tinacms';
import { homeDocument, type EditorPage } from '../src/lib/editor-pages';
import { getPublishIssues, type PublishIssue } from '../src/lib/publish-readiness';
import { getPolicyDefinition } from '../src/lib/policies';
import { outlineItemLabel } from './section-outline';

const priorities = [
  { priority: 'fix', label: 'Fix before publishing', countLabel: 'to fix' },
  { priority: 'review', label: 'Review before publishing', countLabel: 'to review' },
] as const;

function issueSection(issue: PublishIssue, scope: string, form?: Form) {
  const section = issue.path.match(/^sections\.(\d+)/);
  const name = form && section ? outlineItemLabel(form, section[0]) : undefined;
  return name && section ? `${scope} / ${name} (section ${Number(section[1]) + 1})` : scope;
}

function issueLocation(issue: PublishIssue, form?: Form) {
  const section = issue.path.match(/^sections\.(\d+)/);
  const itemPath = issue.path.match(/^sections\.\d+(?:\.[^.]+\.\d+)*/)?.[0];
  const item = form && itemPath && itemPath !== section?.[0] ? outlineItemLabel(form, itemPath) : undefined;
  const name = issue.asset?.split(/[?#]/, 1)[0].split('/').pop();
  return [item, name].filter(Boolean).join(' / ');
}

function usePublishForm(form: Form | undefined) {
  const subscribe = useCallback((refresh: () => void) => form
    ? form.subscribe(refresh, { values: true, dirty: true, initialValues: true }) : () => {}, [form]);
  const values = useSyncExternalStore(subscribe, () => form?.values);
  const dirty = useSyncExternalStore(subscribe, () => Boolean(form?.dirty));
  const savedDraft = useSyncExternalStore(subscribe, () => form?.initialValues?.draft !== false);
  return { values, dirty, savedDraft };
}

function useReferencedFilesSlot() {
  const anchor = useRef<HTMLSpanElement>(null);
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    // Tina renders the native Referenced Files banner outside the form fields.
    const form = anchor.current?.closest('[data-test^="form:"]');
    const sidebar = anchor.current?.closest('.dalayon-outline-slot')?.parentElement ?? form?.parentElement?.parentElement;
    if (!sidebar) return;

    const mount = document.createElement('div');
    mount.className = 'dalayon-publish-panel-slot';
    const position = () => {
      const banner = Array.from(sidebar.children).find((child) =>
        child.querySelector(':scope > button')?.textContent?.trim() === 'Referenced Files');
      if (!banner) {
        mount.remove();
        setSlot(null);
        return;
      }
      if (banner.nextElementSibling !== mount) banner.after(mount);
      setSlot(mount);
    };

    position();
    const observer = new MutationObserver(position);
    observer.observe(sidebar, { childList: true });
    return () => {
      observer.disconnect();
      mount.remove();
    };
  }, []);

  return { anchor, slot };
}

export function PublishPanel({ template, header, footer, pages, path, isLocal, select, navigate }: {
  template?: Form; header?: Form; footer?: Form; pages?: EditorPage[]; path?: string;
  isLocal: boolean;
  select: (form: Form, field?: string) => void; navigate: (url: string) => void;
}) {
  const { anchor, slot } = useReferencedFilesSlot();
  const templateState = usePublishForm(template);
  const headerState = usePublishForm(header);
  const footerState = usePublishForm(footer);
  const checksReady = Boolean(pages && templateState.values && 'title' in templateState.values && headerState.values && footerState.values);
  const sources = [
    { label: 'Template', form: template, dirty: templateState.dirty, issues: getPublishIssues(templateState.values, pages, path, true) },
    { label: 'Header', form: header, dirty: headerState.dirty, issues: getPublishIssues(headerState.values, pages) },
    { label: 'Footer', form: footer, dirty: footerState.dirty, issues: getPublishIssues(footerState.values, pages, undefined, false, true) },
  ];
  const issues = sources.flatMap(({ label, form, issues }) => issues.map((issue) => ({ issue, label, form })));
  const groups = priorities.map((group) => {
    const items = issues.filter(({ issue }) => issue.priority === group.priority);
    return { ...group, items, sections: Object.groupBy(items, ({ issue, label, form }) => issueSection(issue, label, form)) };
  })
    .filter(({ items }) => items.length > 0);
  const summary = groups.map(({ countLabel, items }) => items.length + ' ' + countLabel).join(' · ');
  const unsaved = sources.filter(({ dirty }) => dirty).map(({ label }) => label);
  const saveStatus = unsaved.length ? 'Unsaved in ' + unsaved.join(', ') : isLocal ? 'Saved locally' : 'Saved to GitHub';
  const savedVisibility = path === homeDocument ? 'Ready to publish' : templateState.savedDraft ? 'Draft'
    : getPolicyDefinition(path) && !pages?.find((page) => page.path === path)?.publishedUrl ? 'Needs review' : 'Ready to publish';

  const panel = (
    <details className="dalayon-publish-panel">
      <summary>Publish readiness <span>{summary || (checksReady ? 'No issues found' : 'Checking…')}</span></summary>
      <div className="dalayon-publish-panel__body">
        <dl>
          <div><dt>Editor changes</dt><dd>{saveStatus}</dd></div>
          <div><dt>Saved visibility</dt><dd>{template ? savedVisibility : 'Loading'}</dd></div>
          <div><dt>Public deployment</dt><dd>{isLocal ? 'Push your saved changes, then check Netlify Deploys.' : 'Check Netlify Deploys for the build from your latest save.'}</dd></div>
        </dl>
        {!checksReady && <p>Page and link checks are waiting for site content.</p>}
        {issues.length === 0 ? checksReady && <p>No issues found in the available checks.</p> : groups.map(({ label, priority, items, sections }) => (
          <details key={priority} open={priority === 'fix'} className="dalayon-publish-panel__issues" data-priority={priority}>
            <summary>{label} <span>{items.length}</span></summary>
            {Object.entries(sections).map(([section, findings]) => (
              <div className="dalayon-publish-panel__section" key={section}>
                <h4>{section}</h4>
                <ul>{findings?.map(({ issue, form }) => (
                  <li key={[issue.path, issue.url, issue.message].join('|')}>
                    <button type="button" onClick={() => issue.url ? navigate(issue.url) : form && select(form, issue.path)}>
                      <span>{issue.message}</span>
                      {issueLocation(issue, form) && <small>{issueLocation(issue, form)}</small>}
                    </button>
                  </li>
                ))}</ul>
              </div>
            ))}
          </details>
        ))}
      </div>
    </details>
  );
  return (
    <>
      <span ref={anchor} hidden />
      {slot ? createPortal(panel, slot) : panel}
    </>
  );
}
