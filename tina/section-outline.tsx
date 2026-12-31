import React, { useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore, type DragEvent, type RefObject } from 'react';
import { useFormPortal, type AnyField, type Form } from 'tinacms';
import { copyText as text } from '../src/lib/rich-copy';
import { getAutomaticHeaderLinks, internalLinkPath, type SiteLink } from '../src/lib/site-links';
import { getSocialProfileLabel, isSocialProfileList } from '../src/lib/social-profiles';
import { blockIcon, OutlineIcon, sectionIcon, type OutlineIconName } from './outline-icons';
import { sectionPickerDetails, startingLayout } from './section-picker';
import { SectionPickerSketch } from './section-picker-preview';
import { getMobileEditorView } from './mobile-editor-views';

type Group = { label: string; form?: Form; selectedPath?: string; selectGroup?: () => void };
type SelectField = (form: Form, path?: string) => void;
type Item = Record<string, unknown> & { _template?: string };
type SectionTemplate = { label?: string; fields: AnyField[]; defaultItem?: Item | (() => Item) };
type Location = { formId: string; list: string; index: number };
type Drag = RefObject<Location | null>;
type PublishedPaths = ReadonlySet<string>;
type InsertSection = (index: number, anchor: HTMLButtonElement) => void;

export function useDisclosureState(states: Map<string, boolean>, key: string, initial: boolean) {
  const [open, setOpen] = useState(() => states.get(key) ?? initial);
  const toggle = useCallback((value: boolean) => {
    states.set(key, value);
    setOpen(value);
  }, [states, key]);
  return [open, toggle] as const;
}

export function Disclosure({ id, open, children }: { id: string; open: boolean; children: React.ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (panel.current) panel.current.inert = !open;
  }, [open]);

  return (
    <div ref={panel} id={id} className="dalayon-outline-disclosure" data-open={open} aria-hidden={!open}>
      <div>{children}</div>
    </div>
  );
}

export function Chevron() {
  return (
    <svg className="dalayon-outline-chevron" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="m6 4 4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function items(value: unknown): (Item | null)[] {
  return Array.isArray(value) ? value : [];
}

function blockKind(field: string) {
  if (field === 'photos') return 'Image';
  if (field === 'messages') return 'Announcement';
  if (field === 'slides') return 'Slide';
  if (field === 'questions') return 'Question';
  if (field === 'columns') return 'Column';
  if (field === 'rows') return 'Row';
  if (field === 'principles') return 'Principle';
  if (field === 'metrics') return 'Metric';
  if (field === 'highlights') return 'Highlight';
  return 'Link';
}

function isMulticolumnStyle(section: Item, style: string) {
  const layout = section.layout;
  return section._template === 'multicolumn' && Boolean(layout && typeof layout === 'object' &&
    'columnAppearance' in layout && layout.columnAppearance === style);
}

function nestedBlockFields(field: AnyField, parent: Item, block: Item): AnyField[] {
  return field.templates?.[block._template ?? '']?.fields ??
    (field.name === 'columns' && (isMulticolumnStyle(parent, 'editorialService') || isMulticolumnStyle(parent, 'editorialGoals'))
      ? field.fields?.filter((child) => child.name === 'highlights') : undefined) ?? [];
}

function blockLabel(field: AnyField, index: number, block: Item, parent: Item) {
  if (isSocialProfileList(field.name, parent._template)) {
    return getSocialProfileLabel({ label: block.label, href: block.href }) || 'Profile ' + (index + 1);
  }
  if (field.name === 'marqueeBlocks' && block._template === 'text') {
    return text(block.text).slice(0, 60) || 'Text';
  }
  if (field.templates) return text(block.heading) || text(block.label) || field.templates[block._template ?? '']?.label || 'Block ' + (index + 1);
  if (field.name === 'slides') return text(block.heading) || text(block.alt) || 'Slide ' + (index + 1);
  return text(block.label) || text(block.heading) || text(block.question) || text(block.text) || text(block.caption) || text(block.alt) || blockKind(field.name) + ' ' + (index + 1);
}

function sectionSummary(section: Item) {
  return section._template === 'text' && Array.isArray(section.blocks)
    ? text(items(section.blocks).find((block) => block?._template === 'heading' && !block?.hidden)?.heading)
    : text(section.heading) || text(section.text);
}

function useOutlineValues(form?: Form) {
  const subscribe = useCallback((refresh: () => void) => form
    ? form.subscribe(refresh, { values: true, dirty: true }) : () => {}, [form]);
  return useSyncExternalStore(subscribe, () => form?.values);
}

export function outlineItem(form: Form, path: string) {
  const parts = path.split('.');
  let fields = form.fields;
  let parent = form.values;
  let result: { label: string; icon: OutlineIconName } | undefined;
  for (let offset = 0; offset < parts.length;) {
    const field = fields.find(({ name }) => name === parts[offset]);
    if (!field) return undefined;
    if (!field.list && field.fields) {
      fields = field.fields;
      parent = parent?.[field.name];
      offset++;
      continue;
    }
    const index = Number(parts[offset + 1]);
    const item = items(parent?.[field.name])[index];
    if (!item) return undefined;
    const template = field.templates?.[item._template ?? ''];
    result = offset === 0
      ? { label: template?.label ?? 'Section ' + (index + 1), icon: sectionIcon(item._template) }
      : { label: blockLabel(field, index, item, parent), icon: blockIcon(item._template ?? field.name) };
    fields = template?.fields ?? field.fields ?? [];
    parent = item;
    offset += 2;
  }
  return result;
}

export function outlineItemLabel(form: Form, path: string) {
  return outlineItem(form, path)?.label;
}

export function toggleSelectedOutlineActions(source: HTMLButtonElement) {
  const trigger = document.querySelector<HTMLButtonElement>('.dalayon-outline-row[data-selected="true"] > button[popovertarget]');
  const menu = trigger?.popoverTargetElement;
  if (!(menu instanceof HTMLElement)) return;
  if (menu.matches(':popover-open')) menu.hidePopover();
  else {
    menu.dataset.dalayonSettingsMenu = '';
    menu.showPopover({ source });
  }
}

export function showSectionField(section: Item, name: string) {
  if (section._template === 'marquee' && name === 'marqueeItems') return false;
  if (section._template === 'multicolumn') {
    if (name === 'media') return isMulticolumnStyle(section, 'editorialService');
    if (['buttonLabel', 'primaryHref', 'buttonStyle'].includes(name)) {
      return ['editorialService', 'editorialWork', 'editorialGoals', 'editorialProcess', 'editorialTeam'].some((style) => isMulticolumnStyle(section, style));
    }
  }
  if (section._template !== 'footer' || !['text', 'links', 'socialLinks'].includes(name)) return true;
  const value = section[name];
  return Array.isArray(value) ? value.length > 0 : Boolean(text(value));
}

function move(form: Form, path: string, from: number, to: number, count: number) {
  if (from >= 0 && from < count && to >= 0 && to < count && from !== to) form.mutators.move(path, from, to);
}

function useFloatingPopover(align: 'start' | 'end', ready = true, besideSidebar = false) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLButtonElement | null>(null);

  const close = useCallback(() => {
    if (popover.current?.matches(':popover-open')) popover.current.hidePopover();
  }, []);
  const openAt = useCallback((button: HTMLButtonElement) => {
    const menu = popover.current;
    if (!menu) return;
    anchor.current = button;
    button.focus({ preventScroll: true });
    menu.showPopover({ source: button });
  }, []);

  useLayoutEffect(() => {
    const menu = popover.current;
    if (!menu) return;
    const sync = (event: ToggleEvent) => {
      const shown = menu.matches(':popover-open');
      if (!shown) {
        anchor.current = null;
        delete menu.dataset.dalayonSettingsMenu;
      } else if (event.source instanceof HTMLButtonElement) anchor.current = event.source;
      setOpen(shown);
    };
    menu.addEventListener('toggle', sync);
    return () => menu.removeEventListener('toggle', sync);
  }, [ready]);

  useLayoutEffect(() => {
    const menu = popover.current;
    const settingsTrigger = menu?.hasAttribute('data-dalayon-settings-menu')
      ? document.querySelector<HTMLButtonElement>('[data-dalayon-settings-actions]') : null;
    const button = settingsTrigger ?? anchor.current ?? trigger.current;
    if (!open || !button || !menu) return;

    const position = () => {
      const gap = 6;
      const edge = 8;
      const { clientHeight, clientWidth } = document.documentElement;
      const { top, bottom, left, right } = button.getBoundingClientRect();
      if (bottom <= 0 || top >= clientHeight) {
        close();
        return;
      }
      const sidebarRight = besideSidebar
        ? button.closest('.dalayon-outline-slot, [data-test^="form:"]')?.getBoundingClientRect().right : undefined;
      if (sidebarRight !== undefined && sidebarRight + gap + menu.offsetWidth <= clientWidth - edge) {
        menu.style.maxHeight = (clientHeight - edge * 2) + 'px';
        menu.style.top = Math.max(edge, Math.min(top, clientHeight - menu.offsetHeight - edge)) + 'px';
        menu.style.left = (sidebarRight + gap) + 'px';
        menu.style.visibility = 'visible';
        return;
      }
      const above = top - gap - edge;
      const below = clientHeight - bottom - gap - edge;
      const list = besideSidebar ? menu.querySelector('.dalayon-section-picker-list') : null;
      const listOverflow = list ? list.scrollHeight - list.clientHeight : 0;
      const naturalHeight = menu.scrollHeight + menu.offsetHeight - menu.clientHeight + listOverflow;
      const showBelow = naturalHeight <= below || below >= above;

      menu.style.maxHeight = Math.max(0, showBelow ? below : above) + 'px';
      menu.style.top = (showBelow ? bottom + gap : top - gap - menu.offsetHeight) + 'px';
      const menuLeft = align === 'end' ? right - menu.offsetWidth : left;
      menu.style.left = Math.max(edge, Math.min(menuLeft, clientWidth - menu.offsetWidth - edge)) + 'px';
      menu.style.visibility = 'visible';
    };
    const followScroll = (event: Event) => {
      if (event.target instanceof Node && event.target.contains(button)) position();
    };
    let anchorWasVisible = false;
    const visibility = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) anchorWasVisible = true;
      else if (anchorWasVisible) close();
    });
    visibility.observe(button);
    position();
    const resize = besideSidebar ? new ResizeObserver(position) : undefined;
    resize?.observe(menu);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', followScroll, true);
    window.addEventListener('blur', close);
    return () => {
      visibility.disconnect();
      resize?.disconnect();
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', followScroll, true);
      window.removeEventListener('blur', close);
      menu.style.removeProperty('visibility');
    };
  }, [align, besideSidebar, close, open]);

  return { id, trigger, popover, open, close, openAt };
}

interface RowProps {
  form: Form;
  path: string;
  index: number;
  count: number;
  label: string;
  icon: OutlineIconName;
  subtitle?: string;
  warning?: string;
  select: SelectField;
  drag: Drag;
  editable?: boolean;
  hidden?: boolean;
  selected?: boolean;
  duplicate?: Item;
  insertSection?: InsertSection;
  disclosure?: { id: string; open: boolean; toggle: () => void };
  children?: React.ReactNode;
}

function OutlineRow({ form, path, index, count, label, icon, subtitle, warning, select, drag, editable = true, hidden = false, selected = false,
  duplicate, insertSection, disclosure, children }: RowProps) {
  const [isTarget, setTarget] = useState(false);
  const actions = useFloatingPopover('end');
  const row = useRef<HTMLDivElement>(null);
  const warningId = useId();
  const itemPath = path + '.' + index;
  const itemLabel = subtitle ? label + ' ' + subtitle : label;
  const isSameList = () => drag.current?.formId === form.id && drag.current?.list === path;
  const moveTo = (from: number, to: number) => {
    if (from === to) return;
    actions.close();
    move(form, path, from, to, count);
    select(form, '');
  };
  const addAt = (position: number) => {
    const button = actions.trigger.current;
    actions.close();
    if (button) insertSection?.(position, button);
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setTarget(false);
    if (isSameList() && drag.current) moveTo(drag.current.index, index);
    drag.current = null;
  };

  return (
    <li className="dalayon-outline-item">
      <div ref={row} className="dalayon-outline-row" data-kind={path === 'sections' ? 'section' : 'block'}
        data-drop-target={isTarget} data-hidden={hidden} data-selected={selected}
        onDragOver={(event) => {
          if (!isSameList()) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          if (drag.current?.index !== index) setTarget(true);
        }}
        onDragLeave={() => setTarget(false)}
        onDrop={onDrop}
      >
        {disclosure ? (
          <button type="button" className="dalayon-outline-expander" aria-label={(disclosure.open ? 'Collapse ' : 'Expand ') + itemLabel}
            aria-expanded={disclosure.open} aria-controls={disclosure.id} onClick={disclosure.toggle}>
            <Chevron />
          </button>
        ) : <span className="dalayon-outline-expander" aria-hidden="true" />}
        {count > 1 && (
          <span draggable aria-hidden="true" title="Drag to reorder" className="dalayon-outline-grip"
            onDragStart={(event) => {
              drag.current = { formId: form.id, list: path, index };
              event.dataTransfer.setData('text/plain', itemLabel);
              event.dataTransfer.effectAllowed = 'move';
              if (row.current) {
                const { left, top } = row.current.getBoundingClientRect();
                event.dataTransfer.setDragImage(row.current, event.clientX - left, event.clientY - top);
              }
            }}
            onDragEnd={() => { drag.current = null; setTarget(false); }}
          >⠿</span>
        )}
        <button type="button" disabled={!editable} aria-label={'Edit ' + itemLabel} className="dalayon-outline-edit"
          aria-current={selected ? 'true' : undefined}
          aria-describedby={warning ? warningId : undefined}
          title={warning ? itemLabel + ' · ' + warning : itemLabel}
          onClick={() => select(form, itemPath)}
        >
          <OutlineIcon name={icon} />
          <span>{label}</span>
          {subtitle && <small className="dalayon-outline-subtitle">{subtitle}</small>}
          {warning && <small id={warningId} className="dalayon-outline-warning">{warning}</small>}
        </button>
        <button type="button" className="dalayon-outline-actions dalayon-outline-visibility"
          aria-label={(hidden ? 'Show ' : 'Hide ') + itemLabel} title={hidden ? 'Show on site' : 'Hide on site'}
          onClick={() => { form.change(itemPath + '.hidden', !hidden); select(form); }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12Z" />
            <circle cx="12" cy="12" r="2.5" />
            {hidden && <path d="m3 3 18 18" />}
          </svg>
        </button>
        <button type="button" ref={actions.trigger} className="dalayon-outline-actions" aria-label={'Actions for ' + itemLabel}
          aria-expanded={actions.open} aria-controls={actions.id} popoverTarget={actions.id}
        >⋯</button>
      </div>
      <div id={actions.id} ref={actions.popover} popover="auto" className="dalayon-outline-row-menu" role="group"
        aria-label={'Actions for ' + itemLabel}>
        {duplicate && <button type="button" onClick={() => {
          actions.close();
          form.mutators.insert(path, index + 1, structuredClone(duplicate));
          select(form, path + '.' + (index + 1));
        }}>Duplicate</button>}
        {insertSection && <>
          <button type="button" onClick={() => addAt(index)}>Add above</button>
          <button type="button" onClick={() => addAt(index + 1)}>Add below</button>
        </>}
        <button type="button" disabled={index === 0} onClick={() => { moveTo(index, index - 1); actions.trigger.current?.focus(); }}>Move up</button>
        <button type="button" disabled={index === count - 1} onClick={() => { moveTo(index, index + 1); actions.trigger.current?.focus(); }}>Move down</button>
        <button type="button" className="dalayon-outline-remove" onClick={() => {
          actions.close();
          form.mutators.remove(path, index);
          select(form, '');
        }}>Remove</button>
      </div>
      {children}
    </li>
  );
}

function NestedList({ parent, parentPath, field, form, select, drag, publishedPaths, automaticHeaderLinks, disclosures, selectedPath, showHeading = true }: {
  parent: Item; parentPath: string; field: AnyField; form: Form; select: SelectField; drag: Drag; publishedPaths?: PublishedPaths;
  automaticHeaderLinks?: readonly SiteLink[]; disclosures: Map<string, boolean>; selectedPath?: string; showHeading?: boolean;
}) {
  const id = useId();
  const path = parentPath + '.' + field.name;
  const templates: Record<string, SectionTemplate> | undefined = field.templates;
  const [open, setOpen] = useDisclosureState(disclosures, form.id + ':' + path, Boolean(templates) || ['slides', 'questions', 'columns', 'rows', 'principles', 'highlights', 'metrics'].includes(field.name));
  useEffect(() => {
    if (showHeading && selectedPath?.startsWith(path + '.')) setOpen(true);
  }, [path, selectedPath, setOpen, showHeading]);
  const blocks = items(parent[field.name]);
  const label = typeof field.label === 'string' ? field.label : field.name;
  const socialProfiles = isSocialProfileList(field.name, parent._template);
  const singular = socialProfiles ? 'Profile' : blockKind(field.name);
  const automaticLinks = automaticHeaderLinks
    ? getAutomaticHeaderLinks(blocks.map(block => ({ label: text(block?.label), href: text(block?.href) })), automaticHeaderLinks)
    : [];
  const contents = (
    <>
      {templates ? (
        <AddOutlineItemPicker kind="block" path={path} label={label} form={form} templates={templates} values={blocks} select={select} />
      ) : <button type="button" className="dalayon-outline-add" aria-label={'Add ' + singular.toLowerCase() + ' to ' + label}
        onClick={() => {
          form.mutators.push(path, {});
          select(form, path + '.' + blocks.length + (socialProfiles ? '.href' : ''));
        }}><OutlineIcon name="add" /> Add {singular.toLowerCase()}</button>}
      <ol className="dalayon-outline-list">
        {blocks.map((block, index) => {
          if (!block) return null;
          const destination = internalLinkPath(text(block.href));
          const unavailable = !socialProfiles && ['links', 'messages', 'slides'].includes(field.name) &&
            destination && publishedPaths && !publishedPaths.has(destination);
          return (
            <OutlineRow key={index} form={form} path={path} index={index} count={blocks.length}
              label={blockLabel(field, index, block, parent)} icon={blockIcon(block._template ?? field.name)}
              warning={unavailable ? 'Page unavailable' : undefined} select={select} drag={drag} hidden={block.hidden === true}
              selected={selectedPath === path + '.' + index} duplicate={block}
            >
              {nestedBlockFields(field, parent, block).filter((child) => child.type === 'object' && child.list).map((child) => (
                <NestedList key={child.name} field={child} parent={block} parentPath={path + '.' + index}
                  form={form} select={select} drag={drag} publishedPaths={publishedPaths}
                  disclosures={disclosures} selectedPath={selectedPath} />
              ))}
            </OutlineRow>
          );
        })}
        {automaticLinks.map((link) => (
          <li key={link.href} className="dalayon-outline-row">
            <span className="dalayon-outline-expander" aria-hidden="true" />
            <div className="dalayon-outline-edit" title={link.label}>
              <OutlineIcon name="link" />
              <span>{link.label}</span>
              <small>Automatic</small>
            </div>
            <button type="button" className="dalayon-outline-select" aria-label={'Add ' + link.label + ' to editable header links'}
              onClick={() => {
                form.mutators.push(path, link);
                select(form, path + '.' + blocks.length);
              }}
            >Add to list</button>
          </li>
        ))}
      </ol>
    </>
  );
  return (
    <div className="dalayon-outline-nested">
      {showHeading ? (
        <>
          <button type="button" className="dalayon-outline-toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
            <Chevron /> <OutlineIcon name={blockIcon(field.name)} /> {label} <small>{blocks.length + automaticLinks.length}</small>
          </button>
          <Disclosure id={id} open={open}>{contents}</Disclosure>
        </>
      ) : contents}
    </div>
  );
}

function AddOutlineItemPicker({ kind, path, label, form, templates, values, select, insertionRef }: {
  kind: 'section' | 'block'; path: string; label: string;
  form: Form; templates: Record<string, SectionTemplate>; values: (Item | null)[]; select: SelectField;
  insertionRef?: RefObject<InsertSection | null>;
}) {
  const FormPortal = useFormPortal();
  const [ready, setReady] = useState(false);
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [previewType, setPreviewType] = useState<string>();
  const sectionPicker = kind === 'section';
  const picker = useFloatingPopover('start', ready, sectionPicker);
  const insertionIndex = useRef<number | undefined>(undefined);
  const search = useRef<HTMLInputElement>(null);
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const options = (picker.open ? Object.entries(templates) : []).map(([type, template]) => {
    const [category, description] = sectionPicker ? sectionPickerDetails(type, label) : ['', ''];
    return { type, template, category, description, name: template.label ?? type };
  });
  const matching = options.filter(({ name, category, description }) =>
    terms.every((word) => [name, category, description].join(' ').toLowerCase().includes(word)));
  if (sectionPicker) matching.sort((a, b) => a.name.localeCompare(b.name));
  const categories = [...new Set(matching.map(({ category }) => category))].sort();
  const visible = matching.filter(({ category }) => !collapsed.includes(category));
  const firstOpenCategory = categories.find((category) => !collapsed.includes(category));
  const preview = visible.find(({ type }) => type === previewType) ??
    visible.find(({ category }) => category === firstOpenCategory);

  function isUnavailable(type: string) {
    return type === 'story' && values.some((section) => section?._template === 'story');
  }

  function choose(type: string, template: SectionTemplate) {
    const defaults = typeof template.defaultItem === 'function' ? template.defaultItem() : template.defaultItem;
    const index = insertionIndex.current ?? values.length;
    picker.close();
    form.mutators.insert(path, index, { ...defaults, _template: type });
    select(form, path + '.' + index);
  }

  const resetPicker = useCallback(() => {
    setQuery('');
    setCollapsed([]);
    setPreviewType(undefined);
  }, []);
  useImperativeHandle(insertionRef, () => (index, anchor) => {
    insertionIndex.current = index;
    resetPicker();
    picker.openAt(anchor);
  }, [picker.openAt, resetPicker]);
  useLayoutEffect(() => { setReady(true); }, []);
  useEffect(() => { if (picker.open) search.current?.focus({ preventScroll: true }); }, [picker.open]);

  return (
    <>
      <button type="button" ref={picker.trigger} className="dalayon-outline-add" aria-label={'Add ' + kind + ' to ' + label}
        aria-expanded={picker.open && insertionIndex.current === undefined} aria-controls={picker.id} popoverTarget={picker.id} onClick={() => {
          if (picker.open) return;
          insertionIndex.current = undefined;
          resetPicker();
        }}>
        <OutlineIcon name="add" /> Add {kind}
      </button>
      {ready && (
        <FormPortal>{() => (
          <div id={picker.id} ref={picker.popover} popover="auto" className="dalayon-outline-section-menu" data-kind={kind} role="group"
            aria-label={(kind === 'section' ? 'Section' : 'Block') + ' types for ' + label}>
            {picker.open && (sectionPicker ? (
              <>
                <input ref={search} type="search" aria-label="Search sections" placeholder="Search sections"
                  value={query} onChange={(event) => { setQuery(event.target.value); setCollapsed([]); }} />
                <div className="dalayon-section-picker-list">
                  {!matching.length && <p role="status">No sections found.</p>}
                  {categories.map((category, index) => {
                    const expanded = !collapsed.includes(category);
                    const id = picker.id + '-category-' + index;
                    return (
                      <div className="dalayon-section-picker-group" key={category}>
                        {category && <button type="button" className="dalayon-section-picker-category"
                          aria-expanded={expanded} aria-controls={id}
                          onClick={() => setCollapsed(expanded ? [...collapsed, category] : collapsed.filter((name) => name !== category))}>
                          {category}<Chevron />
                        </button>}
                        <div id={id} hidden={!expanded}>
                          {matching.filter((option) => option.category === category).map(({ type, template, name, description }) => (
                            <button key={type} type="button" className="dalayon-section-picker-option"
                              data-previewing={preview?.type === type || undefined} disabled={isUnavailable(type)}
                              title={isUnavailable(type) ? 'This page already includes its story section.' : description || undefined}
                              onPointerEnter={() => setPreviewType(type)} onFocus={() => setPreviewType(type)}
                              onClick={() => choose(type, template)}><OutlineIcon name={sectionIcon(type)} /> <span>{name}</span></button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <aside className="dalayon-section-picker-preview" aria-label="Section preview">
                  {preview ? (
                    <>
                      <SectionPickerSketch type={preview.type} />
                      <div><strong>{preview.name}</strong>{preview.description && <p>{preview.description}</p>}</div>
                    </>
                  ) : matching.length > 0 && <p>Expand a category to preview a section.</p>}
                </aside>
              </>
            ) : matching.map(({ type, template, name }) => (
              <button key={type} type="button" className="dalayon-section-picker-option" disabled={isUnavailable(type)} onClick={() => choose(type, template)}>
                <OutlineIcon name={blockIcon(type)} /> <span>{name}</span>
              </button>
            )))}
          </div>
        )}</FormPortal>
      )}
    </>
  );
}

function SectionRow({ section, template, index, count, form, select, drag, publishedPaths, automaticHeaderLinks, disclosures,
  selectedPath, insertSection }: {
  section: Item; template?: SectionTemplate; index: number; count: number; form: Form; select: SelectField; drag: Drag;
  publishedPaths?: PublishedPaths; automaticHeaderLinks?: readonly SiteLink[]; disclosures: Map<string, boolean>;
  selectedPath?: string; insertSection: InsertSection;
}) {
  const id = useId();
  const path = 'sections.' + index;
  const title = template?.label ?? 'Section ' + (index + 1);
  const summary = sectionSummary(section);
  const lists = template?.fields.filter((field) => field.type === 'object' && field.list && showSectionField(section, field.name)) ?? [];
  const [open, setOpen] = useDisclosureState(disclosures, form.id + ':' + path, false);
  useEffect(() => {
    if (selectedPath?.startsWith(path + '.')) setOpen(true);
  }, [path, selectedPath, setOpen]);

  return (
    <OutlineRow form={form} path="sections" index={index} count={count}
      label={title} icon={sectionIcon(section._template)} subtitle={summary === title ? undefined : summary} select={select} drag={drag}
      editable={!!template} hidden={section.hidden === true} selected={selectedPath === path}
      duplicate={template && section._template !== 'story' ? section : undefined} insertSection={insertSection}
      disclosure={lists.length ? { id, open, toggle: () => setOpen(!open) } : undefined}
    >
      {lists.length > 0 && (
        <Disclosure id={id} open={open}>
          {lists.map((field) => (
            <NestedList key={field.name} field={field} parent={section} parentPath={path} form={form} select={select}
              drag={drag} publishedPaths={publishedPaths} disclosures={disclosures} selectedPath={selectedPath}
              showHeading={lists.length > 1} automaticHeaderLinks={field.name === 'links' ? automaticHeaderLinks : undefined} />
          ))}
        </Disclosure>
      )}
    </OutlineRow>
  );
}

function GroupOutline({ group, active, select, drag, publishedPaths, automaticHeaderLinks, disclosures }: {
  group: Group; active: boolean; select: SelectField; drag: Drag; publishedPaths?: PublishedPaths;
  automaticHeaderLinks: readonly SiteLink[]; disclosures: Map<string, boolean>;
}) {
  const { form, label, selectedPath, selectGroup } = group;
  const insertSection = useRef<InsertSection | null>(null);
  const values = useOutlineValues(form);
  const sections = items(values?.sections);
  const field = form?.fields.find(({ name }) => name === 'sections');
  const templates: Record<string, SectionTemplate> = field?.templates ?? {};
  const isGlobal = label !== 'Template';
  const preset = form && !isGlobal ? startingLayout(form.id, sections) : undefined;
  const addSection = form && <AddOutlineItemPicker kind="section" path="sections" label={label} form={form} templates={templates}
    values={sections} select={select} insertionRef={insertSection} />;

  return (
    <section className="dalayon-outline-group">
      <div className="dalayon-outline-heading">
        <h3>
          {label}
          {form?.dirty && <span className="sr-only">Unsaved changes</span>}
        </h3>
        <button type="button" className="dalayon-outline-select" disabled={!selectGroup} aria-label={'Select ' + label}
          aria-current={active ? 'true' : undefined}
          onClick={selectGroup}
        >{active ? 'Selected' : 'Select'}</button>
      </div>
      <div className="dalayon-outline-body">
        {!form && selectGroup && <p className="dalayon-outline-empty" role="status">Loading page sections…</p>}
        {form && (
          <>
            {label === 'Footer' && addSection}
            {sections.length === 0 && <p className="dalayon-outline-empty">No sections</p>}
            {preset && form && (
              <div className="dalayon-starting-layout">
                <strong>Starting layout</strong>
                <p>Add editable sections and fill in your content before publishing.</p>
                <button type="button" className="dalayon-outline-add" onClick={() => {
                  form.finalForm.batch(() => {
                    for (const section of preset.sections) form.mutators.push('sections', section);
                  });
                  select(form, 'sections.' + sections.length);
                }}>Use {preset.label}</button>
              </div>
            )}
            <ol className="dalayon-outline-list">
              {sections.map((section, index) => {
                if (!section) return null;
                const template = section._template ? templates[section._template] : undefined;
                return (
                  <SectionRow key={index} section={section} template={template} form={form} index={index} count={sections.length}
                    select={select} drag={drag} publishedPaths={publishedPaths} disclosures={disclosures} selectedPath={selectedPath}
                    automaticHeaderLinks={label === 'Header' && section._template === 'header' ? automaticHeaderLinks : undefined}
                    insertSection={(position, anchor) => insertSection.current?.(position, anchor)} />
                );
              })}
            </ol>
            {label !== 'Footer' && addSection}
          </>
        )}
      </div>
    </section>
  );
}

function OutlineSearchGroup({ group, terms, select }: { group: Group; terms: string[]; select: SelectField }) {
  const { form, label } = group;
  const values = useOutlineValues(form);
  if (!form) return null;
  const templates: Record<string, SectionTemplate> = form.fields.find(({ name }) => name === 'sections')?.templates ?? {};
  const matches: { path: string; name: string; detail: string; icon: OutlineIconName }[] = [];

  function addMatch(path: string, name: string, icon: OutlineIconName, parents: string[], description = '') {
    const ownText = [name, description].join(' ').toLowerCase();
    const context = parents.join(' / ');
    const searchable = `${ownText} ${label} ${context}`.toLowerCase();
    if (terms.some((term) => ownText.includes(term)) && terms.every((term) => searchable.includes(term))) {
      matches.push({ path, name, icon, detail: context || (description !== name ? description : '') });
    }
  }

  function findBlocks(parent: Item, parentPath: string, fields: AnyField[], parents: string[]) {
    for (const field of fields) {
      if (field.type !== 'object' || !field.list || !showSectionField(parent, field.name)) continue;
      items(parent[field.name]).forEach((block, index) => {
        if (!block) return;
        const path = `${parentPath}.${field.name}.${index}`;
        const name = blockLabel(field, index, block, parent);
        addMatch(path, name, blockIcon(block._template ?? field.name), parents, blockKind(field.name));
        findBlocks(block, path, nestedBlockFields(field, parent, block), [...parents, name]);
      });
    }
  }

  items(values?.sections).forEach((section, index) => {
    if (!section) return;
    const template = templates[section._template ?? ''];
    if (!template) return;
    const path = `sections.${index}`;
    const name = template.label ?? `Section ${index + 1}`;
    addMatch(path, name, sectionIcon(section._template), [], sectionSummary(section));
    findBlocks(section, path, template.fields, [name]);
  });

  if (!matches.length) return null;
  return (
    <section className="dalayon-outline-search-group">
      <h3>{label}</h3>
      <ul>
        {matches.map(({ path, name, detail, icon }) => (
          <li key={path}>
            <button type="button" onClick={() => select(form, path)}>
              <OutlineIcon name={icon} />
              <span>{name}{detail && <small>{detail}</small>}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SectionOutline({ groups, activeFormId, select, publishedPaths, automaticHeaderLinks, disclosures }: {
  groups: Group[]; activeFormId: string | null; select: SelectField; publishedPaths?: PublishedPaths;
  automaticHeaderLinks: readonly SiteLink[]; disclosures: Map<string, boolean>;
}) {
  const drag = useRef<Location | null>(null);
  const [query, setQuery] = useState('');
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const searching = terms.length > 0;
  const resultId = useId();
  const search = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  return (
    <nav className="dalayon-outline" aria-label="Page outline">
      <div className="dalayon-outline-search">
        <input ref={search} type="search" aria-label="Find a section" placeholder="Find a section"
          aria-controls={searching ? resultId : undefined} value={query} onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && query) { event.preventDefault(); setQuery(''); }
            if (event.key === 'Enter' && searching) {
              event.preventDefault();
              results.current?.querySelector('button')?.click();
            }
          }} />
      </div>
      {searching ? <>
        <div className="dalayon-outline-search-results" id={resultId} ref={results}>
          {groups.map((group) => <OutlineSearchGroup key={group.label} group={group} terms={terms} select={(form, path) => {
            if (!getMobileEditorView()) search.current?.focus({ preventScroll: true });
            setQuery('');
            select(form, path);
          }} />)}
        </div>
        <p className="dalayon-outline-empty dalayon-outline-no-matches" role="status">No matching sections or blocks.</p>
      </> : groups.map((group) => (
        <GroupOutline key={group.label} group={group} active={!!group.form && group.form.id === activeFormId}
          select={select} drag={drag} publishedPaths={publishedPaths} automaticHeaderLinks={automaticHeaderLinks} disclosures={disclosures} />
      ))}
    </nav>
  );
}
