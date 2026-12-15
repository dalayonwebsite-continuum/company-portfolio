import React, { useEffect, useId, useRef } from 'react';
import { FieldDescription, FieldError, Input, type FieldRenderProps, type TinaField } from 'tinacms';

type SocialProfileUrlProps = {
  field: Pick<TinaField, 'label' | 'description'> & { experimental_focusIntent?: boolean };
  input: Pick<FieldRenderProps<string>['input'], 'name' | 'onChange'> & {
    value: unknown;
    onFocus: () => void;
    onBlur: () => void;
  };
  meta: { error?: unknown; touched?: boolean; dirty?: boolean };
};

export function SocialProfileUrlField({ field, input, meta }: SocialProfileUrlProps) {
  const id = useId();
  const text = useRef<HTMLInputElement>(null);
  const value = typeof input.value === 'string' ? input.value : '';
  const error = (meta.touched || meta.dirty) && typeof meta.error === 'string' ? meta.error : undefined;

  useEffect(() => {
    if (field.experimental_focusIntent) text.current?.focus({ preventScroll: true });
  }, [field.experimental_focusIntent]);

  return (
    <div className="dalayon-setting-row dalayon-setting-row--stacked mb-4 grid gap-2 px-2">
      <div>
        <label htmlFor={id} className="block text-sm font-semibold">{field.label}</label>
        <div id={id + '-help'}>
          <FieldDescription className="dalayon-setting-help">
            {field.description} Use # and a platform name in Link label to show its dimmed icon in the editor preview.
          </FieldDescription>
        </div>
      </div>
      <Input ref={text} id={id} name={input.name} value={value} type="text" inputMode="url" autoCapitalize="none" spellCheck={false}
        aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-help ${id}-error` : id + '-help'}
        onChange={(event) => input.onChange(event.target.value)} onFocus={() => input.onFocus()} onBlur={() => input.onBlur()} />
      {error && <div id={id + '-error'} role="alert"><FieldError>{error}</FieldError></div>}
    </div>
  );
}
