import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { FieldMeta, FieldsBuilder, Input, Select, useCMS, type AnyField, type FieldRenderProps, type Form, type TinaCMS } from 'tinacms';
import { contentPath, footerDocument, headerDocument, homeDocument, policiesEditorRoute, settingsDocument, templatePreviewPath } from '../src/lib/editor-pages';
import { getHeroImagePosition } from '../src/lib/page-sections';
import { normalizeSectionPadding, sectionMarginMax, sectionMarginNames, sectionPaddingMax, sectionPaddingNames, sectionTypographyNames } from '../src/lib/section-layout';
import { sectionImagePath } from '../src/lib/section-media';
import { editorTemplateUrl, navigateEditorPage, useEditorPages } from './editor-pages';
import { getMobileEditorView, showMobileEditorView, watchMobileEditorView } from './mobile-editor-views';
import { sameEditorValue } from './preview-history';
import { VisibilityBadge } from './publishing-status';
import { PublishPanel } from './publish-panel';
import { Chevron, Disclosure, outlineItem, outlineItemLabel, SectionOutline, showSectionField, toggleSelectedOutlineActions, useDisclosureState } from './section-outline';
import { OutlineIcon } from './outline-icons';
import { MenuIcon, type MenuIconName } from './admin-menu-icons';
import { captureSettingsPanel, hasRetainedSettings, holdEditorOutline, revealEditorOutline, revealEditorSettings } from './outline-transition';
import { attachPreviewHover, attachPreviewSelection } from './preview-selection';

const pageGroupLabels = ['Header', 'Template', 'Footer'] as const;
const pageGroupIslands = {
  Header: ['header-group'],
  Template: ['home', 'site-page', 'project', 'blog'],
  Footer: ['footer-group'],
};
const globalSettingsIcons: Partial<Record<string, MenuIconName>> = {
  brand: 'media', seo: 'seo', legal: 'legal', removedArticleCategories: 'categories', theme: 'theme',
  breadcrumbs: 'breadcrumbs', colors: 'colors', typography: 'typography', layout: 'pageLayout',
  buttons: 'buttons', navigation: 'inquiries',
};

export function pageGroupLabel(formId: unknown) {
  const path = typeof formId === 'string' ? contentPath(formId) : undefined;
  if (!path) return undefined;
  if (path === headerDocument) return 'Header';
  if (path === footerDocument) return 'Footer';
  return templatePreviewPath(path) ? 'Template' : undefined;
}

function usePreviewHover(forms: { tinaForm: Form }[]) {
  const currentForms = useRef(forms);
  useLayoutEffect(() => { currentForms.current = forms; }, [forms]);

  useEffect(() => {
    const frame = document.querySelector<HTMLIFrameElement>('#tina-iframe');
    let dispose: (() => void) | undefined;
    const attach = () => {
      dispose?.();
      const doc = frame?.contentDocument;
      if (!doc?.head) return;

      dispose = attachPreviewHover(doc, (element) => {
        const island = element.closest('[data-tina-island]');
        const url = island?.getAttribute('data-tina-island');
        const group = pageGroupLabels.find((label) => pageGroupIslands[label].some((name) => url?.startsWith('/tina-island/' + name)));
        if (!group) return;
        const form = (group === 'Template' ? findTemplateForm(currentForms.current)
          : currentForms.current.find(({ tinaForm }) => pageGroupLabel(tinaForm.id) === group))?.tinaForm;
        if (!form) return;

        for (let target: Element | null = element; target && target !== island; target = target.parentElement) {
          const marker = target.getAttribute('data-dalayon-editor-target') ?? target.getAttribute('data-tina-field');
          const path = marker?.split('---')[1]?.match(/^[^.]+\.(sections\.\d+(?:\.[^.]+\.\d+)*)$/)?.[1];
          if (!path) continue;
          const name = outlineItemLabel(form, path);
          if (!name) continue;
          const editorTarget = target.closest(`[data-dalayon-editor-target=${JSON.stringify(marker)}]`) ?? target;
          return { target: editorTarget, name };
        }
      });
    };
    attach();
    frame?.addEventListener('load', attach);
    return () => {
      frame?.removeEventListener('load', attach);
      dispose?.();
    };
  }, []);
}

type GroupDraft = { values?: Record<string, unknown> };
let previewState: {
  route: string; drafts: Map<string, GroupDraft>; disclosures: Map<string, boolean>; outlineScroll: number;
  initialSettingsGroupApplied?: boolean;
} | undefined;
let lastOutlinePage: string | undefined;

function getPreviewState(route: string) {
  if (previewState?.route !== route) previewState = { route, drafts: new Map(), disclosures: new Map(), outlineScroll: 0 };
  return previewState;
}

function revealPanelContent(content: HTMLElement | null) {
  if (!content || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const animation = content.animate([{ opacity: 0.55 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
  return () => animation.cancel();
}

function useOutlineSlot(state: ReturnType<typeof getPreviewState>, cms: TinaCMS, activeFormId: string | null) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [mounts, setMounts] = useState<{ outline: HTMLDivElement; breadcrumbs?: HTMLDivElement }>();
  const slot = mounts?.outline;

  useLayoutEffect(() => {
    const form = anchor.current?.closest('[data-test^="form:"]');
    const editor = form?.parentElement;
    if (!editor || !state.route.startsWith('#/~/')) return;

    // Keep Tina's form and its field popovers together. Only the outline gets its own scroll area.
    const mount = document.createElement('div');
    mount.className = 'dalayon-outline-slot';
    editor.before(mount);
    editor.classList.add('dalayon-editor-form');

    const nativeBreadcrumb = editor.parentElement?.querySelector(':scope > div > nav[data-slot="breadcrumb"]');
    let breadcrumbs: HTMLDivElement | undefined;
    if (nativeBreadcrumb) {
      breadcrumbs = document.createElement('div');
      breadcrumbs.className = 'dalayon-breadcrumb-slot';
      nativeBreadcrumb.before(breadcrumbs);
    }
    setMounts({ outline: mount, breadcrumbs });
    return () => {
      if (mount.isConnected) {
        state.outlineScroll = mount.scrollTop;
        const nextId = cms.state.activeFormId;
        // Tina's preview inspector can select a group without going through the outline.
        if (nextId && nextId !== activeFormId && state.route === window.location.hash && pageGroupLabel(nextId)) {
          const next = cms.state.forms.find(({ tinaForm }) => tinaForm.id === nextId);
          if (next) prepareGroupSelection(state.route, next.tinaForm, next.activeFieldName, mount);
        }
      }
      editor.classList.remove('dalayon-editor-form');
      mount.remove();
      breadcrumbs?.remove();
    };
  }, [activeFormId, cms, state]);

  useLayoutEffect(() => {
    if (!slot) return;
    slot.scrollTop = state.outlineScroll;
    const scroll = () => { state.outlineScroll = slot.scrollTop; };
    slot.addEventListener('scroll', scroll, { passive: true });
    return () => slot.removeEventListener('scroll', scroll);
  }, [slot, state]);

  return { anchor, slot, breadcrumbSlot: mounts?.breadcrumbs };
}

export function keepGroupDraft(form: Form) {
  if (typeof window === 'undefined' || !window.location.hash.startsWith('#/~/')) return form;
  batchFieldMetadata(form);
  const { drafts } = getPreviewState(window.location.hash);
  const path = String(form.id);
  const previous = drafts.get(path)?.values;
  const draft: GroupDraft = {};
  drafts.set(path, draft);

  // A development reload can recreate Tina's forms for the same page.
  if (previous) {
    const current = form.values ?? {};
    const fields = new Set([...Object.keys(current), ...Object.keys(previous)]);
    form.finalForm.batch(() => {
      for (const field of fields) {
        if (!sameEditorValue(current[field], previous[field])) form.change(field, previous[field]);
      }
    });
  }

  form.subscribe(({ dirty, values }) => {
    if (drafts.get(path) === draft) draft.values = dirty ? values : undefined;
  }, { values: true, dirty: true });
  return form;
}

function sameFieldMetadata(before: unknown, after: unknown): boolean {
  if (Object.is(before, after)) return true;
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return false;
  const prototype = Object.getPrototypeOf(before);
  if (prototype !== Object.getPrototypeOf(after) ||
    (prototype !== Object.prototype && prototype !== Array.prototype && prototype !== null) ||
    React.isValidElement(before) || React.isValidElement(after)) return false;

  const keys = Object.keys(before);
  return keys.length === Object.keys(after).length && keys.every((key) => Object.hasOwn(after, key) &&
    sameFieldMetadata((before as Record<string, unknown>)[key], (after as Record<string, unknown>)[key]));
}

function batchFieldMetadata(form: Form) {
  const finalForm = form.finalForm;
  const setFieldData = form.mutators.setFieldData;
  const pending = new Map<string, Record<string, unknown>>();

  // Final Form revalidates after each metadata mutation, even when the field is unchanged.
  // Nested validation errors can trigger a repaint that queues the same metadata again.
  form.mutators.setFieldData = (name: string, data: Record<string, unknown>) => {
    if (!pending.size) queueMicrotask(() => {
      const updates = Array.from(pending).filter(([field, metadata]) => {
        const state = finalForm.getFieldState(field);
        return state && Object.entries(metadata).some(([key, value]) => !sameFieldMetadata(state.data?.[key], value));
      });
      pending.clear();
      if (!updates.length) return;
      finalForm.batch(() => {
        const wasPaused = finalForm.isValidationPaused();
        if (!wasPaused) finalForm.pauseValidation();
        try {
          for (const [field, metadata] of updates) setFieldData(field, metadata);
        } finally {
          if (!wasPaused) finalForm.resumeValidation();
        }
      });
    });
    pending.set(name, { ...pending.get(name), ...data });
  };
}

function PageControls() {
  const cms = useCMS();
  const { forms, activeFormId } = cms.state;
  usePreviewHover(forms);
  const pages = useEditorPages();
  const state = getPreviewState(window.location.hash);
  const { disclosures } = state;
  const { anchor, slot, breadcrumbSlot } = useOutlineSlot(state, cms, activeFormId);
  const outlineContent = useRef<HTMLDivElement>(null);
  const template = findTemplateForm(forms);
  const templateId = template?.tinaForm.id;
  const templateUrl = editorTemplateUrl(window.location.hash);

  useLayoutEffect(() => {
    const content = outlineContent.current;
    if (!slot?.isConnected || content?.parentElement !== slot) return;
    const revealed = revealEditorOutline(state.route, content, activeFormId, Boolean(templateId));
    if (!templateId) return;
    const changedPage = lastOutlinePage !== undefined && lastOutlinePage !== templateUrl;
    lastOutlinePage = templateUrl;
    if (!revealed && changedPage) return revealPanelContent(content);
  }, [activeFormId, slot, state.route, templateId, templateUrl]);

  const activePage = typeof templateId === 'string' ? contentPath(templateId) : pages?.find(({ url }) => url === templateUrl)?.path;
  const activeForm = forms.find(({ tinaForm }) => tinaForm.id === activeFormId);
  const pageName = pages?.find(({ path }) => path === activePage)?.name;
  const caseStudies = pages?.filter(({ url }) => url.startsWith('/_cms/work/')) ?? [];
  const blogPosts = pages?.filter(({ url }) => url.startsWith('/_cms/blog/')) ?? [];
  const sitePages = pages?.filter(({ url }) => url === '/_cms/home' || url.startsWith('/_cms/pages/')) ?? [];
  const groups = pageGroupLabels.map((label) => {
    const entry = label === 'Template' ? template : forms.find(({ tinaForm }) => pageGroupLabel(tinaForm.id) === label);
    const form = entry?.tinaForm;
    return {
      label, form,
      selectedPath: form && form.id === activeFormId ? sectionPanelPath(editorFieldPath(form, entry?.activeFieldName)) ?? undefined : undefined,
      selectGroup: form ? () => select(form, '') : label === 'Template'
        ? () => navigateEditorPage({ url: templateUrl }, { reloadCurrent: true }) : undefined,
    };
  });
  const publishedPaths = pages && new Set(pages.flatMap(({ publishedUrl }) => publishedUrl ? [publishedUrl] : []));
  const automaticHeaderLinks = sitePages.flatMap(({ name, publishedUrl, showInNavigation }) =>
    publishedUrl && showInNavigation ? [{ label: name, href: publishedUrl }] : []);

  const select = (form: Form, fieldName?: string) => {
    if (fieldName === undefined && activeFormId === form.id) return;
    if (fieldName && /^(sections\.|seo(?:\.|$))/.test(fieldName)) showMobileEditorView('edit');
    if (activeFormId !== form.id) {
      const currentField = forms.find(({ tinaForm }) => tinaForm.id === form.id)?.activeFieldName;
      prepareGroupSelection(state.route, form, fieldName ?? currentField, slot);
    }
    cms.dispatch(fieldName === undefined
      ? { type: 'forms:set-active-form-id', value: form.id }
      : { type: 'forms:set-active-field-name', value: { formId: form.id, fieldName } });
  };

  const outline = (
    <div ref={outlineContent} className="dalayon-page-controls w-full">
      {pages && pages.length > 0 && (
        <label className="dalayon-outline-page w-full">
          Page
          <select className="w-full rounded border border-gray-200 bg-white" value={activePage ?? ''}
            onChange={(event) => {
              const page = pages.find(({ path }) => path === event.target.value);
              if (!page || page.path === activePage) return;
              navigateEditorPage(page);
            }}
          >
            {!pages.some(({ path }) => path === activePage) && <option value="" disabled>Choose a page</option>}
            <optgroup label="Pages">
              {sitePages.map(({ name, path }) => <option key={path} value={path}>{name}</option>)}
            </optgroup>
            {caseStudies.length > 0 && (
              <optgroup label="Case studies">
                {caseStudies.map(({ name, path }) => <option key={path} value={path}>{name}</option>)}
              </optgroup>
            )}
            {blogPosts.length > 0 && (
              <optgroup label="Blogs">
                {blogPosts.map(({ name, path }) => <option key={path} value={path}>{name}</option>)}
              </optgroup>
            )}
          </select>
        </label>
      )}
      {template && (
        <PageSettings key={templateId} form={template.tinaForm} active={activeFormId === templateId} disclosures={disclosures}
          activeFieldName={template.activeFieldName} openTemplate={() => select(template.tinaForm, pageSettingsPath)} />
      )}
      <PublishPanel template={template?.tinaForm} header={groups[0].form} footer={groups[2].form}
        pages={pages} path={activePage} isLocal={cms.api.tina?.isLocalMode ?? true} select={select}
        navigate={(url) => navigateEditorPage({ url })} />
      <SectionOutline key={state.route} groups={groups} activeFormId={activeFormId} publishedPaths={publishedPaths}
        automaticHeaderLinks={automaticHeaderLinks} disclosures={disclosures} select={select} />
    </div>
  );
  return <>
    <span ref={anchor} hidden />
    {slot ? createPortal(outline, slot) : state.route.startsWith('#/~/') ? null : outline}
    {breadcrumbSlot && activeForm && createPortal(
      <EditorBreadcrumbs form={activeForm.tinaForm} fieldName={activeForm.activeFieldName} pageName={pageName} select={select} />,
      breadcrumbSlot,
    )}
  </>;
}

const pageSettingsPath = '_pageSettings';
const pageControlsField: AnyField = { name: '_pageControls', component: PageControls };
const globalSettingsControlsField: AnyField = { name: '_globalSettingsControls', component: GlobalSettingsControls };
const settingsHeaderField: AnyField = { name: '_settingsHeader', component: SettingsHeader };
const settingsPanelField: AnyField = { name: '_settingsPanel', component: SectionSettingsPanel };
const settingsDescriptionField: AnyField = { name: '_settingsDescription', component: ({ field }: { field: AnyField }) => (
  <p className="dalayon-setting-help dalayon-settings-description">{field.description}</p>
) };

type SettingsPanel = { path: string; header: AnyField; fields: AnyField[]; activeFieldName?: string | null };
type SettingsPanelField = AnyField & { panel?: SettingsPanel };

function prepareGroupSelection(route: string, form: Form, fieldName?: string | null, outline?: HTMLElement) {
  if (!route.startsWith('#/~/_cms/')) return;
  const opensSettings = form.getActiveField(fieldName ?? '').fields.some((field) =>
    field.name === settingsPanelField.name && Boolean((field as SettingsPanelField).panel));
  holdEditorOutline(route, { id: form.id, opensSettings }, outline);
}

export function getEditorSettingsFields(form: Form, name: string): AnyField[] {
  const { fields } = form.getActiveField(name);
  const settings = fields.find((field) => field.name === settingsPanelField.name) as SettingsPanelField | undefined;
  return settings?.panel?.fields ?? fields;
}

export function withGlobalSettingsControls(form: Form) {
  const getActiveField = form.getActiveField.bind(form);
  form.getActiveField = (fieldName) => {
    if (typeof window === 'undefined' || !window.location.hash.startsWith('#/~/_cms/settings')) return getActiveField(fieldName);
    const categoryPath = fieldName?.split('.')[0];
    const category = form.fields.find(({ name }) => name === categoryPath);
    if (!category) return { ...form, fields: [globalSettingsControlsField, settingsPanelField] };

    const group = getActiveField(category.name);
    const header = { ...settingsHeaderField, label: category.label, panelPath: null, menuIcon: globalSettingsIcons[category.name] ?? 'generic' };
    const fields = inlineSettingsFields(group.fields, { panelPath: category.name, activePath: fieldName, visualPanel: true });
    if (category.description) fields.unshift({ ...settingsDescriptionField, description: category.description });
    const panel: SettingsPanel = { path: category.name, header, fields, activeFieldName: fieldName };
    return { ...group, fields: [globalSettingsControlsField, { ...settingsPanelField, panel }] };
  };
  return form;
}

function GlobalSettingsControls({ tinaForm }: { tinaForm: Form }) {
  const cms = useCMS();
  const { activeFormId, forms } = cms.state;
  const state = getPreviewState(window.location.hash);
  const { anchor, slot, breadcrumbSlot } = useOutlineSlot(state, cms, activeFormId);
  const content = useRef<HTMLDivElement>(null);
  const fieldName = forms.find(({ tinaForm: form }) => form.id === tinaForm.id)?.activeFieldName;
  const selected = fieldName?.split('.')[0];
  const select = (form: Form, field = '') => {
    cms.dispatch({ type: 'forms:set-active-field-name', value: { formId: form.id, fieldName: field } });
  };

  useEffect(() => {
    if (state.initialSettingsGroupApplied || activeFormId !== tinaForm.id) return;
    state.initialSettingsGroupApplied = true;
    const requested = new URLSearchParams(state.route.split('?')[1]).get('group');
    if (requested === 'legal') {
      cms.dispatch({ type: 'forms:set-active-field-name', value: { formId: tinaForm.id, fieldName: 'legal' } });
    }
  }, [activeFormId, cms, state, tinaForm.id]);

  useLayoutEffect(() => {
    if (slot?.isConnected && content.current?.parentElement === slot) {
      revealEditorOutline(state.route, content.current, activeFormId, true);
    }
  }, [activeFormId, slot, state.route]);

  return <>
    <span ref={anchor} hidden />
    {slot && createPortal(
      <div ref={content} className="dalayon-page-controls w-full">
        <nav className="dalayon-outline" aria-label="Settings categories">
          <div className="dalayon-outline-body dalayon-global-settings-list">
            <ul className="dalayon-outline-list" data-dalayon-menu-list="">
              {tinaForm.fields.map(({ name, label }) => (
                <li key={name}>
                  <button type="button" className="dalayon-outline-edit" data-dalayon-menu-action="" aria-current={selected === name || undefined}
                    onClick={() => select(tinaForm, name)}>
                    <MenuIcon name={globalSettingsIcons[name] ?? 'generic'} />
                    <span>{label || name}</span>
                  </button>
                </li>
              ))}
              <li>
                <button type="button" className="dalayon-outline-edit" data-dalayon-menu-action="" onClick={() => navigateEditorPage({ url: policiesEditorRoute })}>
                  <MenuIcon name="policies" />
                  <span>Policies</span>
                </button>
              </li>
            </ul>
          </div>
        </nav>
      </div>, slot,
    )}
    {breadcrumbSlot && createPortal(<EditorBreadcrumbs form={tinaForm} fieldName={fieldName} select={select} />, breadcrumbSlot)}
  </>;
}

function findTemplateForm<T extends { tinaForm: Form }>(forms: T[]) {
  const { hash } = window.location;
  if (!hash.startsWith('#/~/')) return forms.find(({ tinaForm }) => pageGroupLabel(tinaForm.id) === 'Template');
  const url = editorTemplateUrl(hash);
  return forms.find(({ tinaForm }) => {
    const path = contentPath(String(tinaForm.id));
    return path && templatePreviewPath(path) === url;
  });
}

function isSettingsGroup(field: AnyField): field is AnyField & { fields: AnyField[] } {
  return field.type === 'object' && field.component === 'group' && !field.list && Array.isArray(field.fields);
}

function isWithin(path: string | null | undefined, parent: string) {
  return path === parent || path?.startsWith(parent + '.') === true;
}

function sectionPanelPath(path?: string | null) {
  return path?.match(/^sections\.\d+(?:\.reviewContent(?=\.columns\.\d+))?(?:\.[^.]+\.\d+)*(?=\.|$)/)?.[0] ?? null;
}

function editorFieldPath(form: Form, path: string | null = null) {
  const sections = form.values?.sections;
  if (path === 'body' && form.fields.some(({ name, type }) => name === 'body' && type === 'rich-text')) {
    const index = Array.isArray(sections) ? sections.findIndex((section) => section?._template === 'story') : -1;
    return index < 0 ? null : 'sections.' + index;
  }
  const match = path?.match(/^sections\.(\d+)\.(links|text)$/);
  if (!match) return path;
  const section = sections?.[Number(match[1])];
  if (match[2] === 'links' && section?._template === 'header') return 'sections.' + match[1] + '.menu';
  if (match[2] === 'text' && section?._template === 'announcement' && section.messages?.[0]) {
    return 'sections.' + match[1] + '.messages.0.text';
  }
  return path;
}

function EditorBreadcrumbs({ form, fieldName, pageName, select }: {
  form: Form; fieldName?: string | null; pageName?: string; select: (form: Form, fieldName?: string) => void;
}) {
  const subscribe = useCallback((refresh: () => void) => form.subscribe(refresh, { values: true }), [form]);
  const values = useSyncExternalStore(subscribe, () => form.values);
  const group = pageGroupLabel(form.id);
  const pageTitle = typeof values?.title === 'string' ? values.title.trim() : '';
  const isHome = contentPath(form.id) === homeDocument;
  const isGlobal = contentPath(form.id) === settingsDocument;
  const documentLabel = isHome ? 'Home' : pageTitle || pageName || 'Page';
  const rootLabel = group === 'Template' ? documentLabel : group || (isGlobal ? 'Global Settings' : 'Page');
  const trail = [{ path: '', label: rootLabel }];
  const activePath = editorFieldPath(form, fieldName);
  const itemPath = sectionPanelPath(activePath);

  if (isGlobal) {
    const category = form.fields.find(({ name }) => name === activePath?.split('.')[0]);
    if (category) trail.push({ path: category.name, label: typeof category.label === 'string' ? category.label : category.name });
  } else if (itemPath) {
    const parts = itemPath.split('.');
    for (let depth = 2; depth <= parts.length; depth++) {
      if (!/^\d+$/.test(parts[depth - 1])) continue;
      const path = parts.slice(0, depth).join('.');
      const label = outlineItemLabel(form, path);
      if (label) trail.push({ path, label });
    }
  } else if (isWithin(activePath, 'seo')) {
    const label = form.fields.find(({ name }) => name === 'seo')?.label;
    trail.push({ path: 'seo', label: typeof label === 'string' ? label : 'SEO' });
  } else if (group === 'Template' && activePath && !isWithin(activePath, 'sections')) {
    trail.push({ path: pageSettingsPath, label: 'Page settings' });
  }

  const current = trail[trail.length - 1];
  const currentLabel = useRef<HTMLSpanElement>(null);
  const pendingFocus = useRef<string>(undefined);
  useLayoutEffect(() => {
    if (pendingFocus.current !== current.path) return;
    pendingFocus.current = undefined;
    currentLabel.current?.focus({ preventScroll: true });
  }, [current.path]);

  return (
    <nav className="dalayon-breadcrumbs" data-dalayon-global-settings-breadcrumbs={isGlobal ? '' : undefined} aria-label="Breadcrumb">
      <ol>
        {trail.slice(0, -1).map(({ path, label }, index) => (
          <li key={path}>
            {index > 0 && <span className="dalayon-breadcrumb-separator" aria-hidden="true">/</span>}
            <button type="button" aria-label={'Back to ' + label} onClick={() => {
              pendingFocus.current = path;
              select(form, path);
            }}>{label}</button>
          </li>
        ))}
        <li className="dalayon-breadcrumb-current">
          <span ref={currentLabel} aria-current="location" tabIndex={-1}>{current.label}</span>
        </li>
      </ol>
    </nav>
  );
}

type InlineSettings = {
  panelPath: string;
  activePath?: string | null;
  visualPanel: boolean;
  headerIndex?: number;
  hero?: boolean;
  featuredWork?: boolean;
  blogPosts?: boolean;
  gallery?: boolean;
  slideIndex?: number;
};

function inlineSettingsFields(fields: AnyField[], settings: InlineSettings) {
  return fields.map((field) => isSettingsGroup(field)
    ? { ...field, component: SectionSettingsGroup, settings }
    : settings.visualPanel ? compactSettingsField(field) : field);
}

function needsMountedValidation(field: AnyField): boolean {
  const templates: Record<string, { fields: AnyField[] }> = field.templates ?? {};
  return Boolean(field.required || field.validate || field.fields?.some(needsMountedValidation) ||
    Object.values(templates).some(({ fields }) => fields.some(needsMountedValidation)));
}

export function EditorSettingsFields(props: React.ComponentProps<typeof FieldsBuilder>) {
  const [ready, setReady] = useState(false);

  // The child FieldsBuilder populates its field plugins in its mount effect.
  useEffect(() => { setReady(true); }, []);

  return <>
    {!ready && <p className="dalayon-settings-loading" role="status">Loading settings…</p>}
    <FieldsBuilder {...props} activeFieldName={ready ? props.activeFieldName : undefined} />
  </>;
}

const segmentedSettingNames = new Set([
  'direction', 'horizontal', 'vertical', 'alignment', 'mobileAlignment', 'horizontalPosition', 'verticalPosition',
  'contentPosition', 'controlsPosition', 'headerWidth', 'sectionWidth', 'mobileColumns', 'galleryMobileColumns', 'mode',
]);

type SettingOption = { value: string; label: string };

function compactSettingsField(field: AnyField) {
  const name = field.name.slice(field.name.lastIndexOf('.') + 1);
  if (field.component !== 'select' || field.required || !segmentedSettingNames.has(name) ||
    !Array.isArray(field.options) || field.options.length < 2 || field.options.length > 3) return field;

  const options: SettingOption[] = field.options.map((option) => typeof option === 'string' ? { label: option, value: option } : option);
  if (options.some(({ value, label }) => typeof value !== 'string' || typeof label !== 'string' ||
    label.length > (options.length === 2 ? 12 : 8))) return field;
  return { ...field, component: SegmentedSetting, options };
}

function SegmentedSetting({ field, input, meta, tinaForm }: FieldRenderProps<string, HTMLInputElement> & {
  field: AnyField & { options: SettingOption[] }; tinaForm: Form;
}) {
  const labelId = useId();
  const descriptionId = useId();
  const choices = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!field.experimental_focusIntent) return;
    const radio = choices.current?.querySelector<HTMLInputElement>('input:checked') ?? choices.current?.querySelector('input');
    radio?.focus();
  }, [field.experimental_focusIntent]);

  return (
    <FieldMeta name={input.name} tinaForm={tinaForm} field={field} label={false} error={meta.error} margin={false}>
      <div className="dalayon-setting-row">
        <span id={labelId} className="dalayon-setting-label">{field.label || input.name}</span>
        <div className="dalayon-setting-segments" ref={choices} role="radiogroup" aria-labelledby={labelId}
          aria-describedby={field.description ? descriptionId : undefined}>
          {field.options.map(({ label, value }) => (
            <label key={value}>
              <input type="radio" name={input.name} value={value} checked={input.value === value}
                onFocus={input.onFocus} onBlur={input.onBlur} onChange={() => input.onChange(value)} />
              <span>{label}</span>
            </label>
          ))}
        </div>
        {field.description && <p id={descriptionId} className="dalayon-setting-help">{field.description}</p>}
      </div>
    </FieldMeta>
  );
}

function editorSettingsGroup(panelPath: string, name: string, label: string, leadingFields: AnyField[]) {
  return { name: panelPath + '._' + name, label, type: 'object', component: 'group', fields: [], leadingFields } satisfies AnyField;
}

function sectionSpacingSource(template: string) {
  return template === 'footer' || template === 'utilities' ? 'spacing' : 'layout';
}

function sectionPaddingFields(fields: AnyField[], sectionPath: string, template: string) {
  const paddingSource = sectionSpacingSource(template);
  const source = fields.find((field) => field.name === sectionPath + '.' + paddingSource);
  if (!source || !isSettingsGroup(source)) return fields;

  const paddingFields = source.fields.filter((field) => sectionPaddingNames.some((name) => field.name === name || field.name === name + 'Pixels'));
  if (!paddingFields.length) return fields;
  const controls = paddingFields.map((field) => ({
    ...field, name: source.name + '.' + field.name,
    component: field.name.endsWith('Pixels') ? PaddingRange : field.component,
  }));
  const padding = { ...editorSettingsGroup(sectionPath, 'padding', 'Padding', controls), paddingSource };
  const remaining = source.fields.filter((field) => !paddingFields.includes(field));
  return fields.flatMap((field) => field !== source ? [field] : [...(remaining.length ? [{ ...field, fields: remaining }] : []), padding]);
}

function slideshowSettingsFields(fields: AnyField[], sectionPath: string) {
  const layout = fields.find((field) => field.name === sectionPath + '.layout');
  const navigation = fields.find((field) => field.name === sectionPath + '.playback');
  const spacing = fields.filter((field) => field.name === sectionPath + '._padding' || field.name === sectionPath + '._margin');
  if (!layout || !navigation || !isSettingsGroup(layout) || !isSettingsGroup(navigation)) return fields;

  const typography = (field: AnyField) => sectionTypographyNames.includes(field.name);
  return [
    ...layout.fields.filter((field) => !typography(field)).map((field) => ({ ...field, name: layout.name + '.' + field.name })),
    { ...navigation, fields: navigation.fields.map((field) => field.name === 'navigation'
      ? { ...field, component: SlideshowNavigation } : field) },
    { ...layout, fields: layout.fields.filter(typography) },
    ...spacing,
    ...fields.filter((field) => field !== layout && field !== navigation && !spacing.includes(field)),
  ];
}

function orderSettings(fields: AnyField[], order: string[]) {
  const rank = (field: AnyField) => {
    const index = order.indexOf(field.name.slice(field.name.lastIndexOf('.') + 1));
    return index === -1 ? order.length : index;
  };
  return [...fields].sort((a, b) => rank(a) - rank(b));
}

function splitSettingsGroup(fields: AnyField[], panelPath: string, source: string, name: string, label: string,
  names: readonly string[], options?: { description: string; component: AnyField['component'] }) {
  return fields.flatMap((field) => {
    if (field.name !== panelPath + '.' + source || !isSettingsGroup(field)) return [field];
    const moved = field.fields.filter((child) => names.includes(child.name));
    if (!moved.length) return [field];
    const remaining = field.fields.filter((child) => !moved.includes(child));
    const controls = moved.map((child) => ({
      ...child, name: field.name + '.' + child.name, component: options?.component ?? child.component,
    }));
    const group = { ...editorSettingsGroup(panelPath, name, label, controls), description: options?.description };
    return [...(remaining.length ? [{ ...field, fields: remaining }] : []), group];
  });
}

function appearanceSettings(fields: AnyField[], panelPath: string, announcement: boolean) {
  const names = announcement ? ['layout', 'colors'] : ['layout', 'spacing', 'colors'];
  const groups = fields.filter((field) => names.some((name) => field.name === panelPath + '.' + name)).filter(isSettingsGroup);
  if (!groups.length) return fields;
  const all = groups.flatMap((group) => group.fields.map((field) => ({ ...field, name: group.name + '.' + field.name })));
  const layout = announcement ? [] : all.filter((field) => /\.(sectionWidth|contentGap)$/.test(field.name));
  const appearance = orderSettings(all.filter((field) => !layout.includes(field)),
    ['headerWidth', 'background', 'customBackground', 'divider', 'dividerStyle', 'text', 'customText', 'columns']);
  return [...fields.filter((field) => !groups.some((group) => group === field)), ...orderSettings(layout, ['sectionWidth', 'contentGap']),
    editorSettingsGroup(panelPath, 'appearance', 'Appearance', appearance)];
}

const spacingSettingsOrder = ['_padding', '_margin'];
const sectionSettingsOrder: Record<string, string[]> = {
  hero: ['media', '_mobileMedia', 'secondaryMedia', '_content', 'buttons', 'partnerStrip', 'layout', '_typography', 'colors', ...spacingSettingsOrder],
  jumplinks: ['layout', '_typography', 'colors', ...spacingSettingsOrder],
  slide: ['_image', '_content', '_button', '_buttonColors', 'position', 'typography', 'colors', 'overlay'],
  header: ['logo', 'menu', 'layout', '_typography', 'colors', ...spacingSettingsOrder],
  announcement: ['rotation', '_appearance', '_typography', ...spacingSettingsOrder],
  footer: ['_content', '_links', 'sectionWidth', 'contentGap', '_appearance', '_typography', ...spacingSettingsOrder],
  contact: ['_content', 'form', '_links', 'layout', '_typography', ...spacingSettingsOrder],
  newsletter: ['_content', 'signup', '_button', 'layout', '_typography', 'colors', ...spacingSettingsOrder],
  posts: ['blogCategoryFilter', '_content', 'layout', 'blogCard', '_typography', 'colors', ...spacingSettingsOrder],
  video: ['video', 'videoCaption', '_content', 'layout', '_typography', 'colors', ...spacingSettingsOrder],
  multicolumn: ['media', '_content', 'eyebrowStyle', 'reviewContent', '_button', '_links', 'layout', 'cardAppearance', '_typography', 'colors', ...spacingSettingsOrder],
  work: ['projectCategoryFilter', '_content', 'layout', '_typography', ...spacingSettingsOrder],
  listing: ['projectCategoryFilter', '_content', 'layout', '_typography', ...spacingSettingsOrder],
};
const defaultSettingsOrder = ['_image', 'video', '_content', 'eyebrowStyle', '_button', '_links', 'layout', '_typography', 'colors', ...spacingSettingsOrder];

function organizeEditorFields(fields: AnyField[], panelPath: string, template?: string) {
  const typographyNames = template === 'hero' ? [...sectionTypographyNames, 'italicHeadingFont']
    : template === 'header' || template === 'announcement' ? ['fontFamily', ...sectionTypographyNames] : sectionTypographyNames;
  fields = splitSettingsGroup(fields, panelPath, 'layout', 'typography', 'Typography', typographyNames);
  if (template === 'hero') {
    fields = splitSettingsGroup(fields, panelPath, 'media', 'mobileMedia', 'Mobile media', ['mobileImage']);
  }
  if (template === 'slide') {
    fields = splitSettingsGroup(fields, panelPath, 'colors', 'buttonColors', 'Button colors',
      ['buttonBackground', 'buttonText', 'buttonBorder', 'buttonHoverBackground', 'buttonHoverText', 'buttonHoverBorder']);
  }
  if (template === 'announcement' || template === 'footer' || template === 'utilities') {
    fields = appearanceSettings(fields, panelPath, template === 'announcement');
  }
  fields = fields.map((field) => field.name === panelPath + '.layout' && isSettingsGroup(field)
    ? { ...field, fields: orderSettings(field.fields,
      ['galleryLayout', 'galleryDesktopColumns', 'galleryMobileColumns', 'galleryColumnGap', 'galleryImageRatio', 'galleryIcon', 'galleryIconShape',
        'projectLayout', 'blogLayout', 'blogMobileCarousel', 'desktopColumns', 'laptopColumns', 'tabletColumns', 'mobileColumns', 'projectLimit',
        'showColumnHeading', 'columnAlignment', 'mobileColumnAlignment', 'columnVerticalAlignment', 'columnGap', 'columnRowGap', 'columnAppearance',
        'blogMobileCardSize', 'blogColumnGap', 'blogRowGap', 'blogCarouselIcon', 'blogCarouselIconShape',
        'showRowHeading', 'rowOrder', 'rowMobileOrder', 'rowImageWidth', 'rowImageRatio', 'rowAlignment',
        'mobileRowAlignment', 'rowVerticalAlignment', 'rowGap', 'rowMediaGap',
        'newsletterLayout', 'newsletterAlignment', 'mobileNewsletterAlignment', 'newsletterGap',
        'marqueeDirection', 'marqueeSpeed', 'marqueeGap', 'showMarqueeHeading', 'openFirstQuestion', 'showQuestionBorders',
        'imagePosition', 'mobileImagePosition', 'direction', 'fullWidthButtonsMobile', 'alignment', 'mobileAlignment', 'imageRatio', 'columnContentGap', 'horizontalPosition',
        'verticalPosition', 'mediaWidth', 'contentGap', 'sectionWidth', 'minimumHeight']) } : field);

  const priorityLists = ['slides', 'messages', 'photos', 'blocks', 'marqueeBlocks', 'questions', 'columns', 'rows', 'principles', 'highlights', 'metrics'];
  const groups = [
    { name: 'image', label: 'Image', fields: ['image', 'mobileImage', 'imageRatio', 'mapDecorative', 'alt', 'caption', 'mapPreviewOnly', 'showIconPlaceholder'] },
    { name: 'icon', label: 'Icon', fields: ['processIcon', 'iconImage', 'iconDecorative', 'iconAlt'] },
    ...(panelPath.includes('.metrics.') ? [{ name: 'content', label: 'Metric', fields: ['value', 'label', 'previewOnly'] }] : []),
    { name: 'content', label: 'Content', fields: ['heading', 'eyebrow', 'body', 'text', 'supportingText', 'reviewPreviewOnly', 'question', 'answer', 'hideLogo'] },
    { name: 'button', label: 'Button', fields: ['buttonLabel', 'label', 'primaryHref', 'href', 'buttonStyle', 'linkSlide'] },
    { name: 'links', label: 'Links', fields: ['label', 'href', 'email', 'links', 'socialLinks'] },
  ];
  const editing = (field: AnyField, names: string[]) => field.component !== 'hidden' &&
    (field.name === 'body' && names.includes('body') || names.some((name) => field.name === panelPath + '.' + name));
  const lists = fields.filter((field) => field.list && (editing(field, priorityLists) || field.label === 'Menu'));
  let remaining = fields.filter((field) => !lists.includes(field));
  const hasButton = remaining.some((field) => editing(field, ['buttonLabel', 'buttonStyle']));
  const grouped = groups.flatMap(({ name, label, fields: names }) => {
    if (name === 'button' && !hasButton) return [];
    const controls = remaining.filter((field) => editing(field, names));
    remaining = remaining.filter((field) => !controls.includes(field));
    return controls.length ? [editorSettingsGroup(panelPath, name, label, orderSettings(controls, names))] : [];
  });
  const visibility = remaining.find((field) => field.name === panelPath + '.hidden');
  const settings = [...grouped, ...remaining.filter((field) => field !== visibility)];
  const order = sectionSettingsOrder[template === 'utilities' ? 'footer' : template ?? ''] ?? defaultSettingsOrder;
  return [...lists, ...(template === 'slideshow' ? settings : orderSettings(settings, order)), ...(visibility ? [visibility] : [])];
}

function MarginInput({ field, input, meta, tinaForm }: FieldRenderProps<number | undefined, HTMLInputElement> & {
  field: AnyField; tinaForm: Form;
}) {
  return (
    <FieldMeta name={input.name} label={field.label} field={field} error={meta.error} tinaForm={tinaForm}>
      <div className="dalayon-margin-value">
        <Input {...input} id={input.name} type="number" value={input.value ?? ''} min={0} max={sectionMarginMax} step={1}
          onChange={({ currentTarget }) => input.onChange(currentTarget.value === '' ? undefined : currentTarget.valueAsNumber)} />
        <span aria-hidden="true">px</span>
      </div>
    </FieldMeta>
  );
}

function PaddingRange({ field, input }: FieldRenderProps<number, HTMLInputElement> & { field: AnyField }) {
  const [draft, setDraft] = useState<string | null>(null);
  const label = typeof field.label === 'string' ? field.label : 'Padding';
  const pixels = normalizeSectionPadding(input.value);
  const bounds = { min: 0, max: sectionPaddingMax, step: 1 };
  const rangeId = input.name + '.range';

  return (
    <div className="dalayon-setting-row dalayon-padding-field">
      <label className="dalayon-setting-label" htmlFor={rangeId}>{label}</label>
      <div className="dalayon-padding-range">
        <input type="range" {...bounds} id={rangeId} name={rangeId} value={pixels}
          aria-valuetext={pixels + ' pixels'} onFocus={input.onFocus} onBlur={input.onBlur}
          onChange={(event) => input.onChange(event.currentTarget.valueAsNumber)} />
        <div className="dalayon-padding-value">
          <Input type="number" {...bounds} name={input.name} value={draft ?? pixels} aria-label={label + ' in pixels'}
            onFocus={input.onFocus} onBlur={(event) => { setDraft(null); input.onBlur(event); }}
            onChange={(event) => {
              const { value, valueAsNumber } = event.currentTarget;
              setDraft(value);
              if (Number.isFinite(valueAsNumber)) input.onChange(normalizeSectionPadding(valueAsNumber));
            }} />
          <span aria-hidden="true">px</span>
        </div>
      </div>
    </div>
  );
}

const slideshowNavigationValues = {
  arrows: { none: 'arrows', dots: 'both', counter: 'arrows-counter' },
  none: { none: 'none', dots: 'dots', counter: 'counter' },
} as const;

function SlideshowNavigation({ input }: FieldRenderProps<string, HTMLSelectElement>) {
  const value = input.value || 'both';
  const icons = ['arrows', 'both', 'arrows-counter'].includes(value) ? 'arrows' : 'none';
  const pagination = ['both', 'dots'].includes(value) ? 'dots' : ['arrows-counter', 'counter'].includes(value) ? 'counter' : 'none';
  const iconsName = input.name + '.icons';
  const paginationName = input.name + '.pagination';

  return (
    <div className="w-full px-2 mb-5 grid gap-4">
      <div className="dalayon-setting-row">
        <label htmlFor={iconsName} className="block mb-2 text-xs font-semibold text-gray-700">Icons</label>
        <Select name={iconsName} options={[{ value: 'arrows', label: 'Chevrons' }, { value: 'none', label: 'None' }]}
          input={{ name: iconsName, value: icons, onFocus: input.onFocus, onBlur: input.onBlur,
            onChange: (event) => input.onChange(slideshowNavigationValues[event.target.value === 'arrows' ? 'arrows' : 'none'][pagination]) }} />
      </div>
      <div className="dalayon-setting-row">
        <label htmlFor={paginationName} className="block mb-2 text-xs font-semibold text-gray-700">Pagination</label>
        <Select name={paginationName} options={[{ value: 'none', label: 'None' }, { value: 'dots', label: 'Dots' }, { value: 'counter', label: 'Counter' }]}
          input={{ name: paginationName, value: pagination, onFocus: input.onFocus, onBlur: input.onBlur,
            onChange: ({ target: { value } }) => input.onChange(slideshowNavigationValues[icons][value === 'dots' || value === 'counter' ? value : 'none']) }} />
      </div>
    </div>
  );
}

export function withPageControls(form: Form) {
  const sectionIndex = form.fields.findIndex(({ name }) => name === 'sections');
  if (sectionIndex === -1) return form;

  // The custom outline edits this array even when Tina is showing no registered section fields.
  form.finalForm.registerField('sections', () => {}, {}, {
    isEqual: sameEditorValue,
  });

  const bodyField = form.fields.find(({ name, type }) => name === 'body' && type === 'rich-text');
  const getActiveField = form.getActiveField.bind(form);
  // Tina uses the resolved field group for its fields, focus, and breadcrumbs.
  form.getActiveField = (fieldName) => {
    const sections = form.values?.sections;
    const visualEditor = typeof window !== 'undefined' && window.location.hash.startsWith('#/~/');
    const activePath = editorFieldPath(form, fieldName);
    const sectionPath = activePath?.match(/^sections\.(\d+)(?:\.|$)/);
    const sectionRoot = sectionPath ? 'sections.' + sectionPath[1] : null;
    const section = sectionPath && sections?.[Number(sectionPath[1])];
    const headerPath = section?._template === 'header' ? sectionRoot : null;
    const heroPath = section?._template === 'hero' ? sectionRoot : null;
    const heroButtonPaths = heroPath ? ['buttonLabel', 'primaryHref', 'buttonStyle'].map((name) => heroPath + '.' + name) : [];
    const panelPath = sectionPanelPath(activePath);
    const blockRoot = panelPath !== sectionRoot ? panelPath : null;
    // A click in the preview can target a field inside an accordion.
    const panel = panelPath && activePath !== panelPath ? getActiveField(panelPath) : null;
    const showPanel = heroButtonPaths.includes(activePath ?? '') ||
      panel?.fields.some((field) => isSettingsGroup(field) && isWithin(activePath, field.name));
    const group = showPanel && panel ? panel : getActiveField(activePath === pageSettingsPath ? '' : activePath);
    const fieldRoot = activePath?.split('.')[0];
    if ((fieldRoot === 'sections' || fieldRoot === 'seo') && group !== form) {
      let fields: AnyField[] = bodyField && section?._template === 'story' && activePath === sectionRoot ? [bodyField, ...group.fields] : group.fields;
      if (section?._template === 'multicolumn') {
        const style = section.layout?.columnAppearance;
        const hasHighlights = style === 'editorialService' || style === 'editorialGoals';
        const hasIndividualAppearance = style === 'editorialGoals';
        const technical = style === 'editorialTechnical';
        const process = style === 'editorialProcess';
        const team = style === 'editorialTeam';
        const hasEditorialColors = ['editorialService', 'editorialWork', 'editorialGoals', 'editorialTeam'].includes(style);
        fields = fields.filter((field) => (hasHighlights || !field.name.endsWith('.highlights')) &&
          (hasIndividualAppearance || !field.name.endsWith('.appearance')) &&
          (hasIndividualAppearance || technical || !field.name.endsWith('.showIconPlaceholder')) &&
          (technical || process || !['.iconImage', '.iconAlt', '.iconDecorative'].some((suffix) => field.name.endsWith(suffix))) &&
          (process || !field.name.endsWith('.processIcon')) &&
          (!(technical || process || team) || !field.name.includes('.columns.') || !['.buttonLabel', '.primaryHref', '.buttonStyle', '.eyebrow'].some((suffix) => field.name.endsWith(suffix))) &&
          (!process || !field.name.includes('.columns.') || !['.image', '.mobileImage', '.alt', '.caption'].some((suffix) => field.name.endsWith(suffix))) &&
          (!team || !field.name.includes('.columns.') || !['.body', '.caption'].some((suffix) => field.name.endsWith(suffix))) &&
          (!(process || team) || field.name !== sectionRoot + '.reviewContent'))
          .map((field) => {
            if (!isSettingsGroup(field)) return field;
            if (field.name === sectionRoot + '.colors') return { ...field, fields: field.fields.filter((child) =>
                (hasEditorialColors || process && child.name === 'primaryButton' || !['emphasis', 'primaryButton'].includes(child.name)) &&
                (hasIndividualAppearance || process || child.name !== 'customGradientColor')) };
            if (field.name === sectionRoot + '.cardAppearance') return { ...field, fields: field.fields.filter((child) => technical || process || team || child.name !== 'customText') };
            if (field.name === sectionRoot + '.layout') return { ...field, fields: field.fields.map((child) => {
              if (technical || process || team || !['desktopColumns', 'laptopColumns', 'tabletColumns'].includes(child.name) || !Array.isArray(child.options)) return child;
              return { ...child, options: child.options.filter((option) => !['5', '6'].includes(typeof option === 'string' ? option : option.value)) };
            }).filter((child) => (!process || !['frame', 'columnAlignment', 'mobileColumnAlignment', 'columnVerticalAlignment'].includes(child.name)) &&
              (!team || child.name !== 'frame')) };
            if (process && field.name.endsWith('.layout') && field.name.includes('.columns.')) return { ...field,
              fields: field.fields.filter((child) => !['alignment', 'mobileAlignment', 'imageRatio'].includes(child.name)) };
            if (team && field.name.endsWith('.layout') && field.name.includes('.columns.')) return { ...field,
              fields: field.fields.filter((child) => !['textSize', 'mobileTextSize', 'buttonTextSize', 'mobileButtonTextSize', 'columnContentGap'].includes(child.name)) };
            return field;
          });
      }
      if (headerPath && panelPath === headerPath) {
        const linksPath = headerPath + '.links';
        const links = fields.find(({ name }) => name === linksPath);
        fields = fields.filter(({ name }) => name !== linksPath).map((field) =>
          links && field.name === headerPath + '.menu' ? { ...field, leadingFields: [links] } : field);
      }
      if (heroPath && panelPath === heroPath) {
        const leadingFields = fields.filter(({ name }) => heroButtonPaths.includes(name));
        fields = fields.filter(({ name }) => !heroButtonPaths.includes(name)).map((field) =>
          field.name === heroPath + '.buttons' ? { ...field, leadingFields } : field);
      }
      if (section && sectionRoot && panelPath === sectionRoot) {
        fields = fields.filter(({ name, type, list }) => showSectionField(section, name.slice(sectionRoot.length + 1)) &&
          !(visualEditor && type === 'object' && list));
        fields = splitSettingsGroup(fields, sectionRoot, sectionSpacingSource(section._template), 'margin', 'Margin', sectionMarginNames, {
          description: `Use 0 to ${sectionMarginMax} px. Blank desktop fields use 0 px. Blank mobile fields use the matching desktop value.`,
          component: MarginInput,
        });
        fields = sectionPaddingFields(fields, sectionRoot, section._template);
        if (section._template === 'slideshow') fields = slideshowSettingsFields(fields, sectionRoot);
      }
      const slide = blockRoot?.match(/^sections\.(\d+)\.(messages|slides)\.(\d+)$/);
      const carousel = slide?.[2] === 'messages' && section?._template === 'announcement' ? 'announcement'
        : slide?.[2] === 'slides' && section?._template === 'slideshow' ? 'slideshow' : undefined;
      const slideSelection = carousel && slide ? slide[1] + '.' + slide[3] : undefined;
      const template = panelPath === sectionRoot ? section?._template : carousel === 'slideshow' ? 'slide' : undefined;
      if (panelPath) fields = inlineSettingsFields(organizeEditorFields(fields, panelPath, template), {
        panelPath, activePath, visualPanel: visualEditor, headerIndex: headerPath && sectionPath ? Number(sectionPath[1]) : undefined,
        hero: heroPath === panelPath,
        featuredWork: template === 'work',
        blogPosts: template === 'posts',
        gallery: template === 'gallery',
        slideIndex: carousel === 'slideshow' && slide ? Number(slide[3]) : undefined,
      });
      const header = { ...settingsHeaderField, label: group.label, panelPath, carousel, slideSelection };
      if (!visualEditor) return { ...group, fields: [header, ...fields] };
      const panel: SettingsPanel = { path: panelPath ?? fieldRoot, header, fields, activeFieldName: fieldName };
      return { ...group, fields: [pageControlsField, { ...settingsPanelField, panel }] };
    }
    const fields = group === form ? group.fields.slice(sectionIndex + 1).filter((field) => field !== bodyField) : group.fields;
    return { ...group, fields: visualEditor ? [pageControlsField, settingsPanelField, ...fields] : [pageControlsField, ...fields] };
  };
  return form;
}

function SectionSettingsGroup({ tinaForm, field }: {
  tinaForm: Form;
  field: AnyField & { settings: InlineSettings; leadingFields?: AnyField[]; paddingSource?: 'layout' | 'spacing' };
}) {
  const cms = useCMS();
  const id = useId();
  const { settings } = field;
  const { panelPath, activePath, headerIndex, slideIndex, visualPanel } = settings;
  const secondRowField = field.name === panelPath + '.layout' ? 'rowDivider'
    : field.name === panelPath + '.colors' ? 'secondRow' : undefined;
  const watchSecondRow = headerIndex !== undefined && secondRowField !== undefined;
  const watchDisplay = field.name === panelPath + '.rotation';
  const watchPlayback = field.name === panelPath + '.playback';
  const { paddingSource } = field;
  const relativeName = field.name.slice(panelPath.length + 1);
  const watchVideo = relativeName === 'video';
  const heroAccordion = settings.hero ? relativeName : '';
  const watchHero = ['layout', 'media', 'secondaryMedia', 'partnerStrip', '_content', 'colors', 'colors.overlay'].includes(heroAccordion);
  const watchFeaturedWork = settings.featuredWork && relativeName === 'layout';
  const watchBlogLayout = settings.blogPosts && relativeName === 'layout';
  const watchGalleryLayout = settings.gallery && relativeName === 'layout';
  const slideOverlay = slideIndex !== undefined && relativeName === 'overlay';
  const sectionIndex = Number(panelPath.split('.')[1]);
  const { disclosures } = getPreviewState(window.location.hash);
  const targeted = isWithin(activePath, field.name) || field.leadingFields?.some(({ name }) => isWithin(activePath, name)) === true;
  const [open, setOpen] = useDisclosureState(disclosures, 'settings:' + tinaForm.id + ':' + field.name, true);
  const [hasOpened, setHasOpened] = useState(open);
  const subscribe = useCallback((refresh: () => void) => watchSecondRow || watchDisplay || watchPlayback || paddingSource || watchHero || watchFeaturedWork || watchBlogLayout || watchGalleryLayout || watchVideo || slideOverlay
    ? tinaForm.subscribe(refresh, { values: true })
    : () => {}, [watchSecondRow, watchDisplay, watchPlayback, paddingSource, watchHero, watchFeaturedWork, watchBlogLayout, watchGalleryLayout, watchVideo, slideOverlay, tinaForm]);
  const selection = useSyncExternalStore(subscribe, () => {
    const section = tinaForm.values?.sections?.[sectionIndex];
    if (watchVideo) return section?.video?.source ?? 'auto';
    if (watchDisplay) return section?.rotation?.display;
    if (watchPlayback) {
      const playback = section?.playback;
      return [playback?.autoRotate ? 'on' : 'off', playback?.navigation || 'both', playback?.controlsPosition || 'overlay',
        playback?.hidePlayPause ? 'hidden' : 'shown'].join(':');
    }
    if (paddingSource) return sectionPaddingNames.filter((name) => section?.[paddingSource]?.[name] === 'custom').join(' ');
    if (watchSecondRow) return tinaForm.values?.sections?.[headerIndex]?.menu?.row;
    if (watchFeaturedWork) return section?.layout?.projectLayout ?? 'grid';
    if (watchBlogLayout) return [section?.layout?.blogLayout || 'grid', section?.layout?.blogMobileCarousel ? 'on' : 'off',
      section?.layout?.blogCarouselIcon || 'chevrons'].join(':');
    if (watchGalleryLayout) return [section?.layout?.galleryLayout || 'grid', section?.layout?.galleryIcon || 'chevrons'].join(':');
    if (['layout', 'media', 'secondaryMedia', 'partnerStrip', '_content'].includes(heroAccordion)) return getHeroImagePosition(section?.layout?.imagePosition);
    if (heroAccordion === 'colors') {
      const position = getHeroImagePosition(section?.layout?.imagePosition);
      if (position === 'editorial') return 'editorial';
      return position === 'banner' && Boolean(sectionImagePath(section?.media?.image) || sectionImagePath(section?.media?.mobileImage)) ? 'banner' : 'default';
    }
    if (heroAccordion === 'colors.overlay') return section?.colors?.overlay?.mode ?? 'off';
    if (slideOverlay) return section?.slides?.[slideIndex]?.overlay?.mode ?? 'default';
    return undefined;
  });

  useEffect(() => {
    if (targeted) {
      setHasOpened(true);
      setOpen(true);
    }
  }, [activePath, targeted, setOpen]);

  const [autoRotate, navigation, controlsPosition, playPause] = watchPlayback ? String(selection).split(':') : [];
  const [blogLayout, blogMobile, blogIcon] = watchBlogLayout ? String(selection).split(':') : [];
  const [galleryLayout, galleryIcon] = watchGalleryLayout ? String(selection).split(':') : [];
  const blogCarousel = blogLayout === 'carousel' || blogMobile === 'on';
  const customPadding = paddingSource ? String(selection).split(' ') : [];
  const fields = (field.fields ?? []).filter(({ name }) => {
    if (watchVideo && name === 'file') return selection === 'file';
    if (watchVideo && name === 'captions') return selection !== 'embed';
    if (watchSecondRow && name === secondRowField) return selection === 'bottom';
    if (watchDisplay && name === 'columns') return selection === 'grid';
    if (watchDisplay && (name === 'autoRotate' || name === 'interval' || name === 'hideArrows')) return selection !== 'grid';
    if (watchPlayback && (name === 'interval' || name === 'hidePlayPause')) return autoRotate === 'on';
    if (watchPlayback && name === 'controlsPosition') return navigation !== 'none' || (autoRotate === 'on' && playPause === 'shown');
    if (watchPlayback && name === 'arrowVisibility') {
      return controlsPosition !== 'below' && ['both', 'arrows', 'arrows-counter'].includes(navigation);
    }
    if (watchFeaturedWork && (name === 'desktopColumns' || name === 'mobileColumns')) return selection !== 'list';
    if (watchGalleryLayout && name.startsWith('gallery') && name !== 'galleryLayout') {
      return galleryLayout === 'carousel' && (name !== 'galleryIconShape' || galleryIcon !== 'none');
    }
    if (watchBlogLayout) {
      if (name === 'desktopColumns') return blogLayout !== 'editorial';
      if (name === 'mobileColumns') return blogLayout === 'grid' && !blogCarousel;
      if (name === 'blogMobileCarousel' || name === 'blogRowGap') return blogLayout !== 'carousel';
      if (name === 'blogMobileCardSize' || name === 'blogCarouselIcon') return blogCarousel;
      if (name === 'blogCarouselIconShape') return blogCarousel && blogIcon !== 'none';
    }
    if (heroAccordion === 'layout' && ['minimumHeight', 'horizontalPosition', 'verticalPosition'].includes(name)) return selection === 'banner';
    if ((heroAccordion === 'layout' && name === 'alignment') || (heroAccordion === 'media' && name === 'ratio')) return selection !== 'banner' && selection !== 'editorial';
    if (heroAccordion === 'layout' && name === 'frame') return selection !== 'editorial';
    if (['secondaryMedia', 'partnerStrip'].includes(heroAccordion)) return selection === 'editorial';
    if (heroAccordion === 'colors' && ['emphasis', 'customGradientColor', 'primaryButton'].includes(name)) return selection === 'editorial';
    if (heroAccordion === 'colors' && name === 'overlay') return selection === 'banner';
    if (heroAccordion === 'colors.overlay' || slideOverlay) {
      if (name === 'direction') return selection === 'gradient';
      if (name === 'color' || name === 'opacity') return selection === 'solid' || selection === 'gradient';
    }
    return true;
  });
  const leadingFields = (field.leadingFields ?? []).filter(({ name }) => {
    if (heroAccordion === '_content' && name.endsWith('.reviewPreviewOnly')) return selection === 'editorial';
    return !paddingSource || !name.endsWith('Pixels') || customPadding.includes(name.slice(name.lastIndexOf('.') + 1, -'Pixels'.length));
  });
  const children = [...leadingFields, ...fields.map((nested) => ({ ...nested, name: field.name + '.' + nested.name }))];
  // Keep validators registered and preserve fields once used, including their local editing state.
  const mountFields = !visualPanel || hasOpened || children.some(needsMountedValidation);

  if (visualPanel && children.length === 0) return null;

  return (
    <div className={visualPanel ? 'dalayon-settings-accordion dalayon-settings-accordion--panel' : 'dalayon-settings-accordion'}>
      <button type="button" className="dalayon-outline-toggle dalayon-settings-accordion-toggle"
        aria-expanded={open} aria-controls={id} onClick={() => {
          if (!open) setHasOpened(true);
          setOpen(!open);
          if (open && targeted) cms.dispatch({
            type: 'forms:set-active-field-name', value: { formId: tinaForm.id, fieldName: panelPath },
          });
        }}>
        <Chevron /> <strong>{field.label}</strong>
      </button>
      <Disclosure id={id} open={open}>
        {mountFields && (
          <div className={'dalayon-settings-accordion-fields dalayon-section-settings-fields' + (visualPanel ? ' dalayon-panel-group-fields' : '')}>
            {field.description && <p className="dalayon-setting-help">{field.description}</p>}
            <EditorSettingsFields form={tinaForm} fields={inlineSettingsFields(children, settings)}
              activeFieldName={open ? activePath ?? undefined : undefined} />
          </div>
        )}
      </Disclosure>
    </div>
  );
}

type SettingsContentsProps = React.PropsWithChildren<{
  active: boolean; path: string; formId: string; panel: React.RefObject<HTMLDivElement | null>;
}>;
type SettingsSnapshot = ReturnType<typeof captureSettingsPanel> | null;

class SettingsContents extends React.Component<SettingsContentsProps, unknown, SettingsSnapshot> {
  private outgoing?: HTMLElement;

  getSnapshotBeforeUpdate(previous: SettingsContentsProps) {
    const { active, path, formId, panel } = this.props;
    if (!active || !previous.active || previous.path === path || hasRetainedSettings(formId) || this.outgoing?.isConnected) return null;
    return captureSettingsPanel(panel.current) ?? null;
  }

  componentDidUpdate(_previous: SettingsContentsProps, _state: unknown, reveal?: SettingsSnapshot) {
    if (!this.props.active) this.outgoing?.remove();
    else if (reveal) this.outgoing = reveal();
  }

  componentWillUnmount() { this.outgoing?.remove(); }

  render() { return this.props.children; }
}

function SectionSettingsPanel({ tinaForm, field }: { tinaForm: Form; field: SettingsPanelField }) {
  const active = field.panel;
  const open = Boolean(active);
  const lastPanel = useRef<SettingsPanel>(undefined);
  const marker = useRef<HTMLDivElement>(null);
  const [entered, setEntered] = useState(false);
  const panel = active ?? (entered ? lastPanel.current : undefined);

  useLayoutEffect(() => {
    if (active?.path && getMobileEditorView() === 'outline') showMobileEditorView('edit');
  }, [active?.path, tinaForm.id]);

  useLayoutEffect(() => {
    if (active) lastPanel.current = active;
  }, [active]);

  useLayoutEffect(() => {
    const content = marker.current;
    if (!content) return;
    content.inert = !open;
    const pane = content.closest('[data-test^="form:"]')?.parentElement;
    if (!pane) return;

    if (open && !entered) {
      if (hasRetainedSettings(tinaForm.id) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        setEntered(true);
        return;
      }
      // Set the starting position before transitioning Tina's fixed form into view.
      pane.getBoundingClientRect();
      const frame = requestAnimationFrame(() => setEntered(true));
      return () => cancelAnimationFrame(frame);
    }

    if (open) revealEditorSettings(tinaForm.id);
    if (!open && entered) {
      // Keep the outgoing fields in place until the pane finishes moving.
      const animations = pane.getAnimations();
      let cancelled = false;
      void Promise.allSettled(animations.map(({ finished }) => finished)).then(() => {
        if (cancelled) return;
        lastPanel.current = undefined;
        setEntered(false);
      });
      return () => { cancelled = true; };
    }
  }, [open, entered, tinaForm.id]);

  if (!panel) return null;

  return (
    <div ref={marker} className="dalayon-settings-panel" data-dalayon-settings-panel={open ? entered ? 'open' : 'opening' : 'closing'}>
      <SettingsContents active={open && entered} path={panel.path} formId={tinaForm.id} panel={marker}>
        <EditorSettingsFields form={tinaForm} fields={[{ ...panel.header, panelActive: open }, ...panel.fields]}
          activeFieldName={active?.activeFieldName ?? undefined} />
      </SettingsContents>
    </div>
  );
}

function SettingsHeader({ tinaForm, field }: { tinaForm: Form; field: AnyField }) {
  const cms = useCMS();
  const titleId = useId();
  const header = useRef<HTMLDivElement>(null);
  const panelPath: string | null = field.panelPath;
  const group = pageGroupLabel(tinaForm.id);
  const visualEditor = window.location.hash.startsWith('#/~/');
  const panelActive = field.panelActive !== false;
  const carousel: 'announcement' | 'slideshow' | undefined = field.carousel;
  const slideSelection: string | undefined = field.slideSelection;
  const subscribe = useCallback((refresh: () => void) => tinaForm.subscribe(refresh, { values: true }), [tinaForm]);
  const name = useSyncExternalStore(subscribe, () => {
    return (panelPath && outlineItemLabel(tinaForm, panelPath)) || (typeof field.label === 'string' ? field.label : 'Settings');
  });
  const icon = panelPath ? outlineItem(tinaForm, panelPath)?.icon ?? 'section' : field.icon ?? 'document';
  const previewName = useRef(name);
  const preview = useRef<ReturnType<typeof attachPreviewSelection>>(undefined);

  useEffect(() => {
    previewName.current = name;
    preview.current?.setLabel(name);
  }, [name]);

  useLayoutEffect(() => {
    const form = header.current?.closest('[data-test^="form:"]');
    const editor = form?.parentElement;
    if (!editor) return;
    editor.setAttribute('role', 'complementary');
    editor.setAttribute('aria-labelledby', titleId);
    return () => {
      editor.removeAttribute('role');
      editor.removeAttribute('aria-labelledby');
    };
  }, [titleId]);

  useLayoutEffect(() => {
    const fields = header.current?.closest('[data-test^="form:"]');
    if (fields) fields.scrollTop = 0;
  }, [panelPath]);

  useEffect(() => {
    if (!panelActive || !panelPath || !group) return;
    const frame = document.querySelector<HTMLIFrameElement>('#tina-iframe');
    const scope = pageGroupIslands[group].map((name) => `[data-tina-island^="/tina-island/${name}"]`).join(',');
    const suffix = JSON.stringify('.' + panelPath);
    const target = `[data-dalayon-editor-target$=${suffix}]`;
    const selector = `:is(${scope}) :is(${target}, [data-tina-field$=${suffix}]:not(${target} *))`;
    const selectionKey = carousel && carousel + 'Selection';
    const selectionEvent = 'dalayon:' + carousel + '-selection';
    const select = () => {
      const doc = frame?.contentDocument;
      if (!doc?.head) return;
      preview.current?.dispose();
      if (selectionKey && slideSelection) {
        doc.documentElement.dataset[selectionKey] = slideSelection;
        doc.dispatchEvent(new Event(selectionEvent));
      }
      const element = doc.querySelector(selector);
      const box = element?.getBoundingClientRect();
      if (box && (box.bottom <= 0 || box.top >= doc.documentElement.clientHeight)) {
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        element?.scrollIntoView({ block: 'center', behavior: reducedMotion ? 'auto' : 'smooth' });
      }
      preview.current = attachPreviewSelection(doc, selector, previewName.current);
    };
    select();
    frame?.addEventListener('load', select);
    return () => {
      frame?.removeEventListener('load', select);
      preview.current?.dispose();
      preview.current = undefined;
      const doc = frame?.contentDocument;
      if (!selectionKey || !slideSelection || doc?.documentElement.dataset[selectionKey] !== slideSelection) return;
      delete doc.documentElement.dataset[selectionKey];
      doc.dispatchEvent(new Event(selectionEvent));
    };
  }, [carousel, group, panelActive, panelPath, slideSelection, tinaForm.id]);

  return (
    <div ref={header} data-section-settings-header="" data-dalayon-global-settings-header={field.menuIcon ? '' : undefined} className="dalayon-settings-header">
      {field.menuIcon ? <MenuIcon name={field.menuIcon} /> : <OutlineIcon name={icon} />}
      <h2 id={titleId} title={name}>{name}</h2>
      {visualEditor && panelPath && !panelPath.includes('.reviewContent.columns.') &&
        <button type="button" data-dalayon-settings-actions="" aria-label="Settings actions" title="Settings actions"
          onClick={(event) => toggleSelectedOutlineActions(event.currentTarget)}>⋯</button>}
      <button type="button" aria-label="Close settings" title="Close settings" onClick={() => {
        const selected = document.querySelector<HTMLButtonElement>('.dalayon-outline-edit[aria-current="true"]');
        cms.dispatch({ type: 'forms:set-active-field-name', value: { formId: tinaForm.id, fieldName: '' } });
        showMobileEditorView('outline');
        selected?.focus({ preventScroll: true });
      }}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="m4 4 8 8m0-8-8 8" />
        </svg>
      </button>
    </div>
  );
}

function PageSettings({ form, active, activeFieldName, openTemplate, disclosures }: {
  form: Form; active: boolean; activeFieldName?: string | null; openTemplate: () => void; disclosures: Map<string, boolean>;
}) {
  const id = useId();
  const helpId = useId();
  const [helpOpen, setHelpOpen] = useState(false);
  const mobileView = useSyncExternalStore(watchMobileEditorView, getMobileEditorView, () => null);
  const fields = form.fields.slice(0, form.fields.findIndex(({ name }) => name === 'sections'));
  const showsVisibility = fields.some(({ name }) => name === 'draft');
  const subscribe = useCallback((refresh: () => void) => showsVisibility
    ? form.subscribe(refresh, { values: true, initialValues: true }) : () => {}, [form, showsVisibility]);
  const visibility = useSyncExternalStore(subscribe, () => {
    const published = form.values?.draft === false;
    const saved = form.initialValues?.draft === false;
    const status = published ? 'published' : 'draft';
    return published === saved ? status : status + '-unsaved';
  });
  const isArticle = fields.some(({ name }) => name === 'category');
  const settingsFocus = active && (activeFieldName === pageSettingsPath || fields.some(({ name }) => name === activeFieldName));
  const [open, setOpen] = useDisclosureState(disclosures, pageSettingsPath, settingsFocus);

  useEffect(() => {
    if (settingsFocus) setOpen(true);
  }, [activeFieldName, settingsFocus, setOpen]);

  if (fields.length === 0) return null;
  const expanded = active && open;

  return (
    <section className="dalayon-page-settings w-full">
      <div className="dalayon-page-settings-heading">
        <button type="button" className="dalayon-outline-toggle dalayon-page-settings-toggle"
          aria-expanded={mobileView ? undefined : expanded} aria-controls={id} onClick={() => {
            if (mobileView === 'edit' && expanded) showMobileEditorView('outline');
            else if (showMobileEditorView('edit')) openTemplate();
            else if (active) setOpen(!open);
            else openTemplate();
          }}>
          <Chevron /> <strong>Page settings</strong>
        </button>
        {showsVisibility && <VisibilityBadge published={visibility.startsWith('published')} pending={visibility.endsWith('-unsaved')} />}
        <button type="button" className="dalayon-page-settings-info" aria-label="About Page settings" aria-expanded={helpOpen}
          aria-controls={helpId} onClick={() => setHelpOpen(!helpOpen)}>i</button>
      </div>
      <p id={helpId} className="dalayon-page-settings-help" hidden={!helpOpen}>
        {isArticle ? 'Edit the title, content, visibility, author, category, and search listing here. Use Template to edit the page layout.'
          : 'Edit this page’s title and search settings, along with its visibility and navigation when available. Use Template to edit its sections.'}
      </p>
      <Disclosure id={id} open={expanded}>
        {active && (
          <div className="dalayon-settings-accordion-fields">
            <EditorSettingsFields form={form} fields={fields} activeFieldName={expanded ? activeFieldName ?? undefined : undefined} />
          </div>
        )}
      </Disclosure>
    </section>
  );
}
