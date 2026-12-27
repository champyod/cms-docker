'use client';

import { useState } from 'react';
import { useStore } from '@tanstack/react-form';

import { updateRankingAppearance } from '@/lib/api/ranking';
import type { AppearanceFields, RankingAppearance } from '@/lib/api/contracts';
import { appearanceFieldsSchema } from '@/lib/api/contracts';
import { Card } from '@/components/core/Card';
import { InlineAlert } from '@/components/core/InlineAlert';
import { Grid } from '@/components/core/Layout';
import { SaveButton } from '@/components/core/SaveButton';
import { Text } from '@/components/core/Typography';
import { useActionFeedback } from '@/hooks/useActionFeedback';
import { useAppRouter } from '@/hooks/useAppRouter';
import { useJustSavedFlag } from '@/hooks/useJustSavedFlag';
import type { Dictionary } from '@/lib/dictionary';
import { useDraftForm } from '@/lib/form/useDraftForm';
import { cn } from '@/lib/utils';

import { AppearanceFieldControl, type AppearanceValue } from './AppearanceFieldControl';
import type { AppearanceSection } from './appearanceSchema';

export type AppearanceCopy = Dictionary['ranking']['appearance'];

const DRAFT_KEY = 'ranking-appearance';

interface AppearanceFormProps {
  readonly copy: AppearanceCopy;
  readonly appearance: RankingAppearance;
  readonly sections: readonly AppearanceSection[];
}

/** The editable subset: the credit list is edited and saved on its own page. */
function toAppearanceFields(appearance: RankingAppearance): AppearanceFields {
  return {
    title: appearance.title,
    subtitle: appearance.subtitle,
    organisation: appearance.organisation,
    displayName: appearance.displayName,
    accessMode: appearance.accessMode,
    showIdColumn: appearance.showIdColumn,
    anonymous: appearance.anonymous,
    footerText: appearance.footerText,
    creditsText: appearance.creditsText,
    theme: appearance.theme,
    scoreFormat: appearance.scoreFormat,
    perspectives: appearance.perspectives,
  };
}

/** The full-width sections share the page grid with the two-column ones. */
function sectionClassName(section: AppearanceSection): string {
  return cn('space-y-4', section.id === 'advanced' && 'md:col-span-full');
}

/**
 * The appearance the operator edits.
 *
 * The editor rides the shared draft-form foundation: its values are a TanStack Form store, a dirty
 * edit is saved as a sanitized per-admin draft until the write succeeds, and a failed write keeps
 * the typed values while stating its error on the page.
 */
export function AppearanceForm({
  copy,
  appearance,
  sections,
}: AppearanceFormProps): React.JSX.Element {
  const [saving, setSaving] = useState(false);
  const { justSaved, flashSaved } = useJustSavedFlag();
  const runAction = useActionFeedback();
  const router = useAppRouter();

  const { form, isDirty, serverMessage } = useDraftForm<AppearanceFields, AppearanceFields>({
    draftKey: DRAFT_KEY,
    schema: appearanceFieldsSchema,
    defaultValues: toAppearanceFields(appearance),
    onSubmit: async (values) => {
      setSaving(true);
      try {
        const result = await runAction(
          { pending: copy.savePending, success: copy.saveSuccess, failure: copy.saveFailed },
          () => updateRankingAppearance(values),
        );
        if (result === null || !result.success) {
          return { success: false, error: result?.error ?? copy.saveFailed };
        }
        const seeded = toAppearanceFields(result.appearance);
        // Re-seed the server row, then re-set each field so the controlled inputs observe the new
        // object reference instead of keeping the pre-reset text.
        form.reset(seeded);
        for (const name of Object.keys(seeded) as (keyof AppearanceFields)[]) {
          form.setFieldValue(name, seeded[name]);
        }
        flashSaved();
        router.refresh();
        return { success: true };
      } finally {
        setSaving(false);
      }
    },
  });

  const values = useStore(form.store, (state) => state.values);
  const changeField = (name: keyof AppearanceFields, value: AppearanceValue): void => {
    form.setFieldValue(name, value as AppearanceFields[typeof name]);
  };

  return (
    <div className="space-y-6">
      <Grid cols={2} gap={6}>
        {sections.map((section) => (
          <Card key={section.id} className={sectionClassName(section)}>
            <Text as="h2" variant="h4">
              {section.title}
            </Text>
            <Grid cols={2} gap={4}>
              {section.fields.map((field) => (
                <div
                  key={field.name}
                  data-field={field.name}
                  data-span={field.span ?? 'half'}
                  className={field.span === 'full' ? 'md:col-span-2' : undefined}
                >
                  <AppearanceFieldControl
                    field={field}
                    value={values[field.name]}
                    disabled={saving}
                    onChange={changeField}
                  />
                </div>
              ))}
            </Grid>
          </Card>
        ))}
      </Grid>
      {serverMessage !== null && <InlineAlert tone="destructive">{serverMessage}</InlineAlert>}
      <div className="flex items-center justify-end gap-3 border-t border-border/80 pt-4">
        <SaveButton
          saving={saving}
          justSaved={justSaved}
          idleLabel={copy.save}
          savingLabel={copy.saveSaving}
          savedLabel={copy.saveDone}
          disabled={saving || !isDirty}
          onClick={() => {
            void form.handleSubmit();
          }}
        />
      </div>
    </div>
  );
}
