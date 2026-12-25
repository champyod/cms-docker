'use client';

import { useEffect, useRef, useState } from 'react';
import { useForm, useStore, type DeepKeys } from '@tanstack/react-form';
import type { ZodType } from 'zod';

import { authCoordinator } from '@/lib/auth/authCoordinator';
import { usePrincipal } from '@/lib/auth/principalContext';

export interface DraftFormServerFieldErrors {
  readonly fields?: Readonly<Record<string, string | readonly string[]>>;
  readonly form?: string;
}

export interface DraftFormSubmitResult {
  readonly success: boolean;
  readonly error?: string;
  readonly fieldErrors?: DraftFormServerFieldErrors;
}

export interface UseDraftFormOptions<TForm extends Record<string, unknown>, TOutput extends Record<string, unknown> = TForm> {
  readonly draftKey: string;
  readonly schema: ZodType<TOutput, TForm>;
  readonly defaultValues: TForm;
  readonly onSubmit: (values: TOutput) => Promise<DraftFormSubmitResult> | DraftFormSubmitResult;
  readonly route?: string;
}

function mergeDraft<TForm extends Record<string, unknown>>(defaults: TForm, draft: unknown): TForm {
  if (typeof draft !== 'object' || draft === null || Array.isArray(draft)) return defaults;
  return { ...defaults, ...(draft as Partial<TForm>) };
}

function errorMessageOf(raw: string | readonly string[]): string {
  return Array.isArray(raw) ? raw.join(', ') : String(raw);
}

/**
 * The shared form foundation: TanStack Form with a Zod contract, per-admin draft snapshots,
 * and 422 server-field-error mapping that lands on the named fields.
 *
 * Why the restored draft becomes the form's initial values: the fields must show the restored
 * work on the first render, and the snapshot stays in storage until the admin edits or submits.
 * Why the schema is parsed again on submit: inputs produce strings and Standard Schema validation
 * only reports issues; the coerced value is what the API must receive.
 */
export function useDraftForm<TForm extends Record<string, unknown>, TOutput extends Record<string, unknown> = TForm>(
  options: UseDraftFormOptions<TForm, TOutput>,
) {
  const { draftKey, schema, defaultValues, onSubmit, route } = options;
  const adminId = usePrincipal();
  const [initial] = useState<{ values: TForm; restored: boolean }>(() => {
    if (adminId === null) return { values: defaultValues, restored: false };
    const draft = authCoordinator.readDraft<TForm>(draftKey, adminId);
    return draft === null
      ? { values: defaultValues, restored: false }
      : { values: mergeDraft(defaultValues, draft.data), restored: true };
  });
  const [serverMessage, setServerMessage] = useState<string | null>(null);
  const wasDirtyRef = useRef(false);

  const form = useForm({
    defaultValues: initial.values,
    validators: { onSubmit: schema },
    onSubmit: async ({ value, formApi }) => {
      setServerMessage(null);
      const parsed = schema.safeParse(value);
      if (!parsed.success) return;
      const outcome = await onSubmit(parsed.data);
      if (outcome.success) {
        authCoordinator.clearDraft(draftKey);
        wasDirtyRef.current = false;
        return;
      }
      if (outcome.error !== undefined) setServerMessage(outcome.error);
      const fieldErrors = outcome.fieldErrors?.fields;
      if (fieldErrors !== undefined) {
        for (const [field, raw] of Object.entries(fieldErrors)) {
          const message = errorMessageOf(raw);
          formApi.setFieldMeta(field as DeepKeys<TForm>, (meta) => ({
            ...meta,
            errorMap: { ...meta.errorMap, onServer: message },
          }));
        }
      }
    },
  });

  const values = useStore(form.store, (state) => state.values);
  const isDirty = useStore(form.store, (state) => state.isDirty);

  useEffect(() => {
    if (isDirty) {
      authCoordinator.saveDraft(draftKey, values, route);
      wasDirtyRef.current = true;
      return;
    }
    if (wasDirtyRef.current) {
      authCoordinator.clearDraft(draftKey);
      wasDirtyRef.current = false;
    }
  }, [draftKey, isDirty, route, values]);

  function clearDraft(): void {
    authCoordinator.clearDraft(draftKey);
    wasDirtyRef.current = false;
    form.reset();
  }

  return {
    form,
    isDirty,
    restored: initial.restored,
    serverMessage,
    clearDraft,
  };
}
