import React, { useId } from 'react';
import { FieldDescription, FieldError, Input, type FieldRenderProps, type TinaField } from 'tinacms';
import { internalLinkPath, isSiteLink } from '../src/lib/site-links';
import { useEditorPages } from './editor-pages';

type DestinationProps = {
  field: Pick<TinaField, 'label' | 'description'>;
  input: Pick<FieldRenderProps<string>['input'], 'name' | 'onChange'> & {
    value: unknown;
    onFocus: () => void;
    onBlur: () => void;
  };
  meta: { error?: unknown; touched?: boolean; dirty?: boolean };
};

export function validateLinkDestination(value: unknown) {
  const href = typeof value === 'string' ? value.trim() : '';
  return !href || isSiteLink(href) ? undefined : 'Enter a site path, a full HTTPS address, or an anchor such as #contact.';
}

export function LinkDestination({ field, input, meta }: DestinationProps) {
  const pages = useEditorPages();
  const id = useId();
  const value = typeof input.value === 'string' ? input.value : '';
  const path = internalLinkPath(value.trim());
  const unavailable = path !== undefined && pages && !pages.some((page) => page.publishedUrl === path);
  const error = (meta.touched || meta.dirty) && typeof meta.error === 'string' ? meta.error : undefined;
  const messageId = error || unavailable ? id + '-status' : undefined;

  return (
    <div className="dalayon-setting-row dalayon-setting-row--stacked mb-4 grid gap-2 px-2">
      <div>
        <label htmlFor={id} className="block text-sm font-semibold">{field.label}</label>
        <div id={id + '-help'}>
          <FieldDescription className="dalayon-setting-help">
            {field.description} Use # to jump to the top of the page or #contact to link to a section with that ID.
          </FieldDescription>
        </div>
      </div>
      <div className="grid min-w-0 gap-2">
        <Input id={id} name={input.name} type="text" value={value} aria-invalid={!!error}
          aria-describedby={[id + '-help', messageId].filter(Boolean).join(' ')}
          onChange={(event) => input.onChange(event.target.value)} onFocus={() => input.onFocus()} onBlur={() => input.onBlur()} />
        {error ? <div id={messageId}><FieldError>{error}</FieldError></div> : unavailable && (
          <p id={messageId} role="status" className="whitespace-normal break-words text-sm text-amber-800">
            This destination has no published page. The link stays hidden until the page is available.
          </p>
        )}
        {pages && (
          <select aria-label="Choose a published page" value="" className="w-full min-w-0 rounded border border-gray-200 bg-white px-3 py-2 text-sm"
            onChange={(event) => input.onChange(event.target.value)}
          >
            <option value="" disabled>Choose a published page</option>
            {pages.map(({ name, publishedUrl, path }) => publishedUrl && (
              <option key={path} value={publishedUrl}>{name} ({publishedUrl})</option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}
