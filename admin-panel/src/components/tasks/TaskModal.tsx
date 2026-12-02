'use client';

import { createContext, useContext, useMemo, useState } from 'react';
import { FileCode, Clock, Cpu, FileType, FileText, CheckSquare } from 'lucide-react';
import { toast } from 'sonner';
import type { TaskData } from '@/app/actions/tasks';
import { apiClient } from '@/lib/apiClient';
import { useActionFeedback } from '@/hooks/useActionFeedback';
import { Dialog } from '@/components/core/Dialog';
import { ResponsiveModalShell } from '@/components/core/ResponsiveModalShell';
import { ModalFooter } from '@/components/core/ModalFooter';
import { InlineAlert } from '@/components/core/InlineAlert';
import { cn } from '@/lib/utils';
import { parseIntervalToSeconds } from '@/lib/task-intervals';
import { getFieldAccess, type FieldAccess } from '@/lib/field-permissions';
import { hasEffectivePermission } from '@/lib/permission-engine';
import { uploadStatements, type QueuedStatement } from '@/lib/statement-upload';
import { StatementQueueField } from './StatementQueueField';
import { GeneralTab, GradingTab, LimitsTab, TokensTab, LanguagesTab } from './task-modal-sections';

// Why: child tab components can consume this context to wrap individual fields with RestrictedField.
export const FieldAccessContext = createContext<Record<string, FieldAccess>>({});
export function useFieldAccess(): Record<string, FieldAccess> {
  return useContext(FieldAccessContext);
}

interface TaskRecord {
  id: number;
  name: string;
  title: string;
  score_mode: string;
  feedback_level: string;
  score_precision: number | null;
  allowed_languages: string[];
  submission_format: string[];
  token_mode: string;
  token_max_number: number | null;
  token_min_interval: unknown;
  token_gen_initial: number | null;
  token_gen_number: number | null;
  token_gen_interval: unknown;
  token_gen_max: number | null;
  max_submission_number: number | null;
  max_user_test_number: number | null;
  min_submission_interval: unknown;
  min_user_test_interval: unknown;
  evaluation_throttle_delay_s: number | null;
}

interface TaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  task?: TaskRecord | null;
  onSuccess: (createdTaskId?: number) => void;
  permissionKeys?: readonly string[];
}

type Tab = 'general' | 'grading' | 'limits' | 'tokens' | 'languages' | 'statements';

const TAB_CONFIG: Array<{ id: Tab; label: string; icon: typeof FileCode }> = [
  { id: 'general', label: 'General', icon: FileCode },
  { id: 'grading', label: 'Grading', icon: CheckSquare },
  { id: 'limits', label: 'Limits', icon: Clock },
  { id: 'tokens', label: 'Tokens', icon: Cpu },
  { id: 'languages', label: 'Files & Languages', icon: FileType },
  { id: 'statements', label: 'Statements', icon: FileText },
];

const EMPTY_FORM: TaskData = {
  name: '',
  title: '',
  score_mode: 'max',
  feedback_level: 'restricted',
  score_precision: 0,
  allowed_languages: [],
  submission_format: [],
  token_mode: 'disabled',
  token_max_number: null,
  token_min_interval: null,
  token_gen_initial: null,
  token_gen_number: null,
  token_gen_interval: null,
  token_gen_max: null,
  max_submission_number: null,
  max_user_test_number: null,
  min_submission_interval: null,
  min_user_test_interval: null,
  // null is the tri-state's "inherit the contest's delay"; the create then writes a NULL.
  evaluation_throttle_delay_s: null,
};

function mapTaskToForm(task: TaskRecord): TaskData {
  const name = task.name;
  const formats = (task.submission_format ?? []).map((fmt: string) =>
    name ? fmt.replace(new RegExp(`^${name}(\\.|$)`), '%s$1') : fmt
  );
  return {
    name: task.name,
    title: task.title,
    score_mode: task.score_mode,
    feedback_level: task.feedback_level,
    score_precision: task.score_precision,
    allowed_languages: task.allowed_languages,
    submission_format: formats,
    token_mode: task.token_mode,
    token_max_number: task.token_max_number,
    token_gen_initial: task.token_gen_initial,
    token_gen_number: task.token_gen_number,
    token_gen_max: task.token_gen_max,
    max_submission_number: task.max_submission_number,
    max_user_test_number: task.max_user_test_number,
    token_min_interval: parseIntervalToSeconds(task.token_min_interval) ?? null,
    token_gen_interval:
      parseIntervalToSeconds(task.token_gen_interval) !== undefined
        ? Math.floor(parseIntervalToSeconds(task.token_gen_interval)! / 60)
        : null,
    min_submission_interval: parseIntervalToSeconds(task.min_submission_interval) ?? null,
    min_user_test_interval: parseIntervalToSeconds(task.min_user_test_interval) ?? null,
    evaluation_throttle_delay_s: task.evaluation_throttle_delay_s,
  };
}

export function TaskModal({ isOpen, onClose, task, onSuccess, permissionKeys }: TaskModalProps): React.JSX.Element | null {
  const [activeTab, setActiveTab] = useState<Tab>('general');
  const [formData, setFormData] = useState<TaskData>(EMPTY_FORM);
  const [statementQueue, setStatementQueue] = useState<QueuedStatement[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const fieldAccess = useMemo(() => {
    const perms = new Set(permissionKeys ?? []);
    return getFieldAccess('tasks', perms);
  }, [permissionKeys]);

  const canCreateStatement = useMemo(
    () => hasEffectivePermission(new Set(permissionKeys ?? []), 'statement:create'),
    [permissionKeys],
  );

  const [prevTask, setPrevTask] = useState<TaskRecord | null | undefined>(undefined);
  const [prevOpen, setPrevOpen] = useState(isOpen);
  if (task !== prevTask || isOpen !== prevOpen) {
    setPrevTask(task);
    setPrevOpen(isOpen);
    setFormData(task ? mapTaskToForm(task) : EMPTY_FORM);
    setStatementQueue([]);
    setError('');
  }

  const runAction = useActionFeedback();

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const result = await runAction(
        {
          pending: task ? 'Updating task...' : 'Creating task...',
          success: task ? 'Task updated' : 'Task created',
          failure: 'Save failed',
          description: task ? 'Task updated successfully' : 'Task created successfully',
        },
        () =>
          task
            ? apiClient.put(`/api/tasks/${task.id}`, formData)
            : apiClient.post('/api/tasks', formData)
      );
      if (!result) return;
      if (!result.success) {
        setError(result.error ?? 'An error occurred');
        return;
      }
      const savedTaskId = task ? task.id : (typeof result.id === 'number' ? result.id : undefined);
      // The task is already saved, so a statement failure is reported without
      // blocking the close — the file can be re-added from the Overview tab.
      if (savedTaskId !== undefined && statementQueue.length > 0) {
        const { failed } = await uploadStatements(savedTaskId, statementQueue);
        if (failed.length > 0) toast.error(`Task saved, but these statements failed: ${failed.join(', ')}`);
      }
      onSuccess(savedTaskId);
      onClose();
    } finally {
      setLoading(false);
    }
  };

  const handleLanguageToggle = (lang: string): void => {
    const current = formData.allowed_languages ?? [];
    const updated = current.includes(lang) ? current.filter((l) => l !== lang) : [...current, lang];
    setFormData({ ...formData, allowed_languages: updated });
  };

  const handleFormatToggle = (fmt: string): void => {
    const current = formData.submission_format ?? [];
    const updated = current.includes(fmt) ? current.filter((f) => f !== fmt) : [...current, fmt];
    setFormData({ ...formData, submission_format: updated });
  };

  if (!isOpen) return null;

  // Why the guard: a submit already in flight cannot be recalled, so cancelling
  // through it would close the dialog over an unresolved save.
  const cancel = (): void => {
    if (!loading) onClose();
  };

  return (
    <FieldAccessContext.Provider value={fieldAccess}>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        title={task ? 'Edit Task' : 'Create New Task'}
        footer={
          <ModalFooter
            formId="task-form"
            cancelLabel="Cancel"
            confirmLabel={task ? 'Save Changes' : 'Create Task'}
            onCancel={cancel}
            confirmLoading={loading}
            confirmDisabled={loading}
          />
        }
        width="editor"
      className="flex w-full flex-col gap-0 p-0 sm:max-h-[70vh]"
      >
        <ResponsiveModalShell
          sidebar={
            <>
              {TAB_CONFIG.filter((tab) => tab.id !== 'statements' || canCreateStatement).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-none px-4 py-3 text-sm font-medium transition-colors max-sm:flex-1 max-sm:justify-center max-sm:rounded-none max-sm:border max-sm:border-border max-sm:px-3 max-sm:py-2',
                    activeTab === tab.id
                      ? 'border-b-2 border-foreground text-foreground'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  )}
                >
                  <tab.icon className="h-4 w-4" />
                  {tab.label}
                </button>
              ))}
            </>
          }
        >
          <div className="p-8">
            <form id="task-form" onSubmit={handleSubmit} className="space-y-6 max-w-2xl">
              {error && <InlineAlert tone="destructive" className="rounded-none border-destructive/20 text-destructive">{error}</InlineAlert>}
              {activeTab === 'general' && (
                <div className="space-y-6">
                  {/* The type lives on the task's dataset, so a task dialog cannot show
                      it as a field, say where the decision is made instead. */}
                  <p className="text-xs text-muted-foreground">
                    Task type is set on the task&apos;s dataset, not here, the dataset chooses Batch, Communication or TwoSteps.
                  </p>
                  <GeneralTab formData={formData} onChange={setFormData} />
                </div>
              )}
              {activeTab === 'grading' && <GradingTab formData={formData} onChange={setFormData} />}
              {activeTab === 'limits' && <LimitsTab formData={formData} onChange={setFormData} />}
              {activeTab === 'tokens' && <TokensTab formData={formData} onChange={setFormData} />}
              {activeTab === 'languages' && (
                <LanguagesTab formData={formData} onChange={setFormData} onToggleLanguage={handleLanguageToggle} onToggleFormat={handleFormatToggle} />
              )}
              {activeTab === 'statements' && (
                <StatementQueueField queue={statementQueue} onChange={setStatementQueue} disabled={loading} />
              )}
            </form>
          </div>
        </ResponsiveModalShell>
      </Dialog>
    </FieldAccessContext.Provider>
  );
}
