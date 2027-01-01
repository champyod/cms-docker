'use client';

import { hasEffectivePermission, ACTION_PERMISSIONS } from '@/lib/permission-engine';
import { useRegisterContestSave } from './ContestSaveContext';
import type { ContestData } from '@/lib/contest-validation';
import type { ContestOverviewData } from '@/lib/api/contracts';
import { ContestStatusCard } from './ContestStatusCard';
import {
  toOverviewFormState,
  useContestSettingsState,
  type ContestSettingsFormState,
} from './useContestSettingsState';

export type ContestOverviewTabProps = { data: ContestOverviewData };

// Why: the overview owns only timing — sending the full form would clobber
// settings fields this reader never loads, so the payload is picked narrowly.
function buildOverviewPayload(form: ContestSettingsFormState): Partial<ContestData> {
  return {
    start: form.start,
    stop: form.stop,
    analysis_start: form.analysis_start,
    analysis_stop: form.analysis_stop,
  };
}

export function ContestOverviewTab({ data }: ContestOverviewTabProps): React.JSX.Element {
  const canEdit = hasEffectivePermission(new Set(data.permissionKeys), ACTION_PERMISSIONS.updateContest);
  const { formData, updateForm, saving, timeErrors, dirty, handleSave, discard } = useContestSettingsState(
    data.contest.id,
    toOverviewFormState(data.contest),
    buildOverviewPayload,
  );
  useRegisterContestSave(canEdit ? { dirty, saving, save: handleSave, discard } : null);
  return (
    <div className="space-y-6">
      <ContestStatusCard
        contest={data.contest}
        formData={{ start: formData.start, stop: formData.stop, analysis_start: formData.analysis_start, analysis_stop: formData.analysis_stop }}
        onChange={(patch) => updateForm(patch)}
        timeErrors={timeErrors}
      />
    </div>
  );
}
