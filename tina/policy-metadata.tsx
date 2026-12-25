import React, { useId } from 'react';
import type { FieldRenderProps, Form, TinaField } from 'tinacms';
import { contentPath } from '../src/lib/editor-pages';
import { getPolicyDefinition } from '../src/lib/policies';

type PolicyDates = { effectiveDate?: string | null; lastReviewedDate?: string | null };
type PolicyMetadataProps = {
  tinaForm?: Form;
  input: Pick<FieldRenderProps<PolicyDates>['input'], 'name' | 'onChange'> & {
    value?: unknown;
    onFocus(): void;
    onBlur(): void;
  };
};

const dates = [
  { name: 'effectiveDate', label: 'Effective date' },
  { name: 'lastReviewedDate', label: 'Last reviewed date' },
] as const;

function isPolicyForm(form?: Form) {
  if (!form || form.crudType === 'create') return false;
  const document = contentPath(String(form.id)) ?? String(form.id);
  return Boolean(getPolicyDefinition(document));
}

function PolicyMetadata({ tinaForm, input }: PolicyMetadataProps) {
  const id = useId();
  if (!isPolicyForm(tinaForm)) return null;
  const values: PolicyDates = input.value && typeof input.value === 'object' ? input.value as PolicyDates : {};

  return (
    <fieldset data-dalayon-policy-metadata className="mb-4 grid min-w-0 gap-2 rounded border border-gray-200 p-3 text-sm text-gray-900">
      <legend className="font-semibold">Policy information</legend>
      <style>{`[data-dalayon-policy-metadata] input:focus-visible { outline: 2px solid #2c6cc0; outline-offset: 2px; }`}</style>
      <p className="text-gray-600">Enter the confirmed dates before approving this policy.</p>
      {dates.map(({ name, label }) => (
        <label key={name} htmlFor={id + '-' + name} className="grid gap-1 font-medium">
          {label}
          <input id={id + '-' + name} type="date" name={`${input.name}.${name}`}
            className="w-full min-w-0 rounded border bg-white px-3 py-2 font-normal text-gray-900"
            style={{ borderColor: '#7b8ba3' }}
            value={values[name] ?? ''}
            onChange={(event) => input.onChange({ ...values, [name]: event.currentTarget.value || null })}
            onFocus={() => input.onFocus()} onBlur={() => input.onBlur()} />
        </label>
      ))}
    </fieldset>
  );
}

export const policyMetadataField: TinaField = {
  type: 'object', name: 'policy', label: 'Policy information',
  // Calendar dates are deliberately stored as ISO day strings without timezone conversion.
  fields: dates.map(({ name, label }) => ({ type: 'string', name, label })),
  ui: { component: PolicyMetadata },
};
