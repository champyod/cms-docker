'use client';

import { SectionCard } from '@/components/core/SectionCard';
import { ToggleSwitch } from '../contest-modal/shared/ToggleSwitch';
import { Settings } from 'lucide-react';

const LABEL_CLASSES = 'mb-1 block text-xs font-bold uppercase tracking-widest text-muted-foreground';
const FIELD_CLASSES = 'w-full rounded-none border border-input bg-transparent px-3 py-2 text-sm shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:outline-[length:var(--focus-ring-width)] focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]';

interface FormState {
  name: string; description: string; timezone: string;
  allow_questions: boolean; allow_user_tests: boolean; submissions_download_allowed: boolean;
  allow_password_authentication: boolean; allow_registration: boolean; analysis_enabled: boolean;
}

interface Props {
  formData: FormState;
  expanded: boolean;
  disabled?: boolean;
  canEdit?: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<FormState>) => void;
}

function ToggleRow({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled: boolean; onChange: (v: boolean) => void }): React.JSX.Element {
  return (
    <div className="flex items-center justify-between">
      <label className="text-sm text-foreground">{label}</label>
      {disabled
        ? <ToggleSwitch checked={checked} onToggle={() => undefined} />
        : <ToggleSwitch checked={checked} onToggle={() => onChange(!checked)} />}
    </div>
  );
}

export function ContestSettingsSection({ formData, expanded, disabled = false, canEdit = true, onToggle, onChange }: Props): React.JSX.Element {
  // Why: a read-only caller must never see an editable form — either flag
  // locks every input so no false save affordance reaches the reader.
  const readOnly = disabled || !canEdit;
  return (
    <SectionCard
      title="Contest Settings"
      icon={<Settings className="h-5 w-5 text-primary" />}
      expanded={expanded}
      onToggle={onToggle}
    >
      <div className="grid grid-cols-1 gap-4 p-4 pt-0 md:grid-cols-2">
        <div className="space-y-4">
          <div>
            <label className={LABEL_CLASSES}>Name</label>
            <input type="text" value={formData.name} disabled={readOnly} onChange={(e) => onChange({ name: e.target.value })} className={FIELD_CLASSES} />
          </div>
          <div>
            <label className={LABEL_CLASSES}>Description</label>
            <textarea value={formData.description} disabled={readOnly} onChange={(e) => onChange({ description: e.target.value })} rows={2} className={FIELD_CLASSES} />
          </div>
          <div>
            <label className={LABEL_CLASSES}>Timezone</label>
            <input type="text" value={formData.timezone} disabled={readOnly} onChange={(e) => onChange({ timezone: e.target.value })} placeholder="Asia/Bangkok" className={FIELD_CLASSES} />
          </div>
        </div>
        <div className="space-y-3">
          <ToggleRow label="Allow Questions" checked={formData.allow_questions} disabled={readOnly} onChange={(v) => onChange({ allow_questions: v })} />
          <ToggleRow label="Allow User Tests" checked={formData.allow_user_tests} disabled={readOnly} onChange={(v) => onChange({ allow_user_tests: v })} />
          <ToggleRow label="Allow Submissions Download" checked={formData.submissions_download_allowed} disabled={readOnly} onChange={(v) => onChange({ submissions_download_allowed: v })} />
          <ToggleRow label="Allow Password Auth" checked={formData.allow_password_authentication} disabled={readOnly} onChange={(v) => onChange({ allow_password_authentication: v })} />
          <ToggleRow label="Allow Registration" checked={formData.allow_registration} disabled={readOnly} onChange={(v) => onChange({ allow_registration: v })} />
          <ToggleRow label="Analysis Mode" checked={formData.analysis_enabled} disabled={readOnly} onChange={(v) => onChange({ analysis_enabled: v })} />
        </div>
      </div>
    </SectionCard>
  );
}
