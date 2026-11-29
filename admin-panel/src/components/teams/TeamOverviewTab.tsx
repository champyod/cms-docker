'use client';

import { useState } from 'react';
import { Trash2 } from 'lucide-react';

import { deleteTeam, updateTeam } from '@/app/actions/teams';
import { Button } from '@/components/core/Button';
import { Card } from '@/components/core/Card';
import { RestrictedField } from '@/components/core/RestrictedField';
import { SaveButton } from '@/components/core/SaveButton';
import { useActionFeedback } from '@/hooks/useActionFeedback';
import { useAppRouter } from '@/hooks/useAppRouter';
import { useConfirm } from '@/hooks/useConfirm';
import { useConfirmationCopy } from '@/hooks/useConfirmationCopy';
import { useJustSavedFlag } from '@/hooks/useJustSavedFlag';
import type { Dictionary } from '@/lib/dictionary';
import { getFieldAccess, type FieldAccess } from '@/lib/field-permissions';
import { buildRoute } from '@/lib/navigation/routes';
import { ACTION_PERMISSIONS, hasEffectivePermission } from '@/lib/permission-engine';
import type { TeamSummary } from '@/lib/people-read-model-types';

export interface TeamOverviewTabProps {
  readonly team: TeamSummary;
  readonly permissionKeys: readonly string[];
  readonly navigation: Dictionary['navigation'];
  readonly copy: Dictionary['teams'];
  readonly locale: 'en' | 'th';
}

interface TeamFormData {
  readonly code: string;
  readonly name: string;
  readonly registerable: boolean;
}

interface TeamFormFieldProps {
  readonly id: keyof TeamFormData;
  readonly label: string;
  readonly access: FieldAccess;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly lockHint: string;
}

function TeamFormField({ id, label, access, value, onChange, lockHint }: TeamFormFieldProps): React.JSX.Element {
  return (
    <RestrictedField canRead={access.canRead} canUpdate={access.canUpdate} label={label} lockHint={lockHint}>
      <input
        id={id}
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="w-full px-3 py-2 bg-background/60 border border-border rounded-none text-foreground text-sm focus:outline-none focus:border-ring focus:outline-[length:var(--focus-ring-width)] outline-offset-2 outline-[var(--ring)] focus:ring-ring/30 transition-colors"
      />
    </RestrictedField>
  );
}

// Why: the editable fields and the two mutations share one permission set, so
// they live beside the form they drive instead of inside the render path.
function useTeamOverviewForm(team: TeamSummary, canUpdateTeam: boolean, refresh: () => void): {
  readonly formData: TeamFormData;
  readonly saving: boolean;
  readonly justSaved: boolean;
  readonly changeField: (id: 'code' | 'name', value: string) => void;
  readonly setRegisterable: (value: boolean) => void;
  readonly save: () => Promise<void>;
} {
  const runAction = useActionFeedback();
  const { justSaved, flashSaved } = useJustSavedFlag();
  const [saving, setSaving] = useState(false);
  // Why the empty seed: the overview route requires team:read, so both values are
  // present there, and an unreadable field stays empty rather than showing a
  // value the caller was never given.
  const [formData, setFormData] = useState<TeamFormData>({ code: team.code ?? '', name: team.name ?? '', registerable: team.registerable ?? true });

  const changeField = (id: 'code' | 'name', value: string): void => {
    setFormData((previous) => ({ ...previous, [id]: value }));
  };

  const setRegisterable = (value: boolean): void => {
    setFormData((previous) => ({ ...previous, registerable: value }));
  };

  const save = async (): Promise<void> => {
    if (!canUpdateTeam) return;
    setSaving(true);
    try {
      const result = await runAction(
        { pending: 'Saving team...', success: 'Team saved', failure: 'Save failed', description: `${team.name} updated successfully.` },
        () => updateTeam(team.id, formData),
      );
      if (result?.success) { flashSaved(); refresh(); }
    } finally {
      setSaving(false);
    }
  };

  return { formData, saving, justSaved, changeField, setRegisterable, save };
}

function useTeamDeletion(team: TeamSummary, locale: 'en' | 'th', push: (href: string) => void): () => Promise<void> {
  const confirm = useConfirm();
  const { destructiveConfirm } = useConfirmationCopy();
  const runAction = useActionFeedback();

  return async (): Promise<void> => {
    if (!(await confirm(destructiveConfirm('team')))) return;
    const result = await runAction(
      { pending: 'Deleting team...', success: 'Team deleted', failure: 'Delete failed' },
      () => deleteTeam(team.id),
    );
    if (result?.success) push(buildRoute(locale, 'people.teams'));
  };
}

export function TeamOverviewTab({ team, permissionKeys, navigation, copy, locale }: TeamOverviewTabProps): React.JSX.Element {
  const router = useAppRouter();
  const effective = new Set(permissionKeys);
  const fieldAccess = getFieldAccess('teams', effective);
  const canUpdateTeam = hasEffectivePermission(effective, ACTION_PERMISSIONS.updateTeam);
  const canDeleteTeam = hasEffectivePermission(effective, ACTION_PERMISSIONS.deleteTeam);
  const { formData, saving, justSaved, changeField, setRegisterable, save } = useTeamOverviewForm(team, canUpdateTeam, router.refresh);
  const removeTeam = useTeamDeletion(team, locale, router.push);
  const fields = copy.overview;
  return (
    <Card className="p-4 space-y-4">
      <h2 className="font-bold">{navigation.people['team-tabs'].overview.label}</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <TeamFormField id="code" label={fields.code} access={fieldAccess.code} value={formData.code} onChange={(value) => changeField('code', value)} lockHint={fields.readOnlyHint} />
        <TeamFormField id="name" label={fields.name} access={fieldAccess.name} value={formData.name} onChange={(value) => changeField('name', value)} lockHint={fields.readOnlyHint} />
      </div>
      <RestrictedField canRead={fieldAccess.registerable.canRead} canUpdate={fieldAccess.registerable.canUpdate} label={fields.registerable} lockHint={fields.readOnlyHint}>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={formData.registerable}
            onChange={(event) => setRegisterable(event.target.checked)}
          />
          {fields.registerableHint}
        </label>
      </RestrictedField>
      <div className="flex items-center justify-end gap-3">
        {canDeleteTeam && (
          <Button variant="negativeOutline" icon={Trash2} iconOnly tooltip={copy.deleteTeamTooltip} onClick={() => { void removeTeam(); }} />
        )}
        {canUpdateTeam && (
          <SaveButton saving={saving} justSaved={justSaved} idleLabel={fields.saveChanges} disabled={saving} onClick={() => { void save(); }} />
        )}
      </div>
    </Card>
  );
}
