'use client';

import { useState, useEffect, useCallback } from 'react';
import { Save } from 'lucide-react';
import { useActionFeedback } from '@/hooks/useActionFeedback';
import { Dialog } from '@/components/core/Dialog';
import { ResponsiveModalShell } from '@/components/core/ResponsiveModalShell';
import { ModalFooter } from '@/components/core/ModalFooter';
import { apiClient } from '@/lib/apiClient';
import { bytesToMebibytes } from '@/lib/dataset-limits';
import { DatasetGeneralForm } from './DatasetGeneralForm';
import { DatasetManagersTab } from './DatasetManagersTab';
import { DatasetModalTabs } from './DatasetModalTabs';

interface Manager {
  id: number;
  filename: string;
  digest: string;
}

interface DatasetRecord {
  id: number;
  description: string;
  time_limit: number | null;
  memory_limit: bigint | number | string | null;
  task_type: string;
  score_type: string;
  task_type_parameters?: unknown;
  score_type_parameters?: unknown;
  testcases?: Array<{ id: number; codename: string; public: boolean }>;
}

interface DatasetModalProps {
  isOpen: boolean;
  onClose: () => void;
  taskId: number;
  dataset?: DatasetRecord | null;
  onSuccess: () => void;
  permissionKeys?: readonly string[];
}

interface DatasetFormData {
  description: string;
  time_limit: number | null;
  memory_limit: number | null;
  task_type: string;
  score_type: string;
  score_type_parameters: unknown;
  task_type_parameters_text: string;
}

/** A new dataset starts on the classic's own positive defaults, not on "no limit": the operator
 *  clears a box for that, and a blank create is then stored as NULL all the way down. */
const DEFAULT_FORM: DatasetFormData = {
  description: '',
  time_limit: 1,
  memory_limit: 256,
  task_type: 'Batch',
  score_type: 'Sum',
  score_type_parameters: [],
  task_type_parameters_text: '',
};

function taskParamsToText(params: unknown): string {
  if (params === null || params === undefined) return '';
  if (Array.isArray(params) && params.length === 0) return '';
  try {
    return JSON.stringify(params);
  } catch {
    return '';
  }
}

export function DatasetModal({ isOpen, onClose, taskId, dataset, onSuccess, permissionKeys = [] }: DatasetModalProps): React.JSX.Element | null {
  const [activeTab, setActiveTab] = useState<'general' | 'managers'>('general');
  const [formData, setFormData] = useState<DatasetFormData>(DEFAULT_FORM);
  const [error, setError] = useState('');
  const [scoreParamsError, setScoreParamsError] = useState('');
  const [taskParamsError, setTaskParamsError] = useState('');
  const [loading, setLoading] = useState(false);
  const [managers, setManagers] = useState<Manager[]>([]);
  const [loadingManagers, setLoadingManagers] = useState(false);

  const loadManagers = useCallback(async (): Promise<void> => {
    if (!dataset?.id) return;
    setLoadingManagers(true);
    try {
      const res = await apiClient.get(`/api/datasets/${dataset.id}/managers`);
      const list: unknown = (res as { data?: unknown }).data;
      if (res.success) setManagers(Array.isArray(list) ? (list as Manager[]) : []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingManagers(false);
    }
  }, [dataset]);

  const [prevTrigger, setPrevTrigger] = useState<{ isOpen: boolean; dataset?: DatasetRecord | null } | null>(null);
  if (prevTrigger === null || prevTrigger.isOpen !== isOpen || prevTrigger.dataset !== dataset) {
    setPrevTrigger({ isOpen, dataset });
    if (dataset) {
      setFormData({
        description: dataset.description,
        // Why no substitution: the classic stores "no limit" as SQL NULL and shows it as a blank
        // box, so a NULL record opens blank and stays NULL unless the operator types a number.
        time_limit: dataset.time_limit ?? null,
        memory_limit: bytesToMebibytes(dataset.memory_limit),
        task_type: dataset.task_type,
        score_type: dataset.score_type,
        score_type_parameters: dataset.score_type_parameters ?? [],
        task_type_parameters_text: taskParamsToText(dataset.task_type_parameters),
      });
    } else {
      setFormData(DEFAULT_FORM);
      setManagers([]);
    }
    setScoreParamsError('');
    setTaskParamsError('');
    setError('');
    setActiveTab('general');
  }

  useEffect(() => {
    if (dataset) queueMicrotask(() => void loadManagers());
  }, [dataset, isOpen, loadManagers]);

  const runAction = useActionFeedback();

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (scoreParamsError || taskParamsError) {
      setError(scoreParamsError || taskParamsError);
      return;
    }
    let taskTypeParameters: unknown = [];
    if (formData.task_type_parameters_text.trim() !== '') {
      try {
        taskTypeParameters = JSON.parse(formData.task_type_parameters_text) as unknown;
      } catch {
        setError('Task type parameters must be valid JSON.');
        return;
      }
    }
    setError('');
    setLoading(true);
    try {
      const payload = {
        ...formData,
        // Why megabytes here: the datasets routes validate 1-4096 MB and
        // convert to bytes themselves, so sending bytes fails validation.
        memory_limit: formData.memory_limit,
        task_type_parameters: taskTypeParameters,
        task_type_parameters_text: undefined,
      };
      const result = await runAction(
        {
          pending: dataset ? 'Updating dataset...' : 'Creating dataset...',
          success: dataset ? 'Dataset updated' : 'Dataset created',
          failure: 'Save failed',
          description: `${formData.description} saved successfully.`,
        },
        () =>
          dataset
            ? apiClient.put(`/api/datasets/${dataset.id}`, { action: 'update', ...payload })
            : apiClient.post('/api/datasets', { taskId, ...payload })
      );
      if (!result) return;
      if (result.success) {
        onSuccess();
        onClose();
      } else {
        setError(result.error ?? 'Operation failed');
      }
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  // Why the guard: a submit already in flight cannot be recalled, so cancelling
  // through it would close the dialog over an unresolved save.
  const cancel = (): void => {
    if (!loading) onClose();
  };

  // Why requestSubmit rather than a form id on the footer: the form only exists on
  // the general tab, so the association is resolved at click time.
  const submitFromFooter = (): void => {
    (document.getElementById('dataset-form') as HTMLFormElement | null)?.requestSubmit();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={dataset ? `Edit Dataset: ${dataset.description}` : 'Create New Dataset'}
      description="Configure dataset parameters and managers"
      footer={
        <ModalFooter
          cancelLabel="Close"
          confirmLabel={activeTab === 'general' ? (dataset ? 'Save Changes' : 'Create Dataset') : undefined}
          onCancel={cancel}
          onConfirm={submitFromFooter}
          confirmIcon={Save}
          confirmLoading={loading}
          confirmDisabled={loading}
        />
      }
      width="editor"
      className="flex w-full flex-col gap-0 p-0 sm:max-h-[70vh]"
    >
      <ResponsiveModalShell
        sidebarWidthClass="sm:w-48"
        sidebar={
          <DatasetModalTabs
            activeTab={activeTab}
            hasDataset={Boolean(dataset)}
            onSelectTab={setActiveTab}
          />
        }
      >
        <div className="p-6">
          {activeTab === 'general' && (
            <>
              {!dataset && (
                <p className="mb-4 text-xs text-muted-foreground">
                  Managers are uploaded to a saved dataset, so save this one first, then reopen the Managers tab to add them.
                </p>
              )}
              <DatasetGeneralForm
                formData={formData}
                testcases={dataset?.testcases?.map((testcase) => testcase.codename) ?? []}
                onChange={setFormData}
                onSubmit={handleSubmit}
                error={error}
                scoreParamsError={scoreParamsError}
                taskParamsError={taskParamsError}
                onScoreParamsChange={(scoreParams) => setFormData((prev) => ({ ...prev, score_type_parameters: scoreParams }))}
                onScoreParamsError={setScoreParamsError}
                onTaskParamsTextChange={(text, paramsError) => {
                  setFormData((prev) => ({ ...prev, task_type_parameters_text: text }));
                  setTaskParamsError(paramsError);
                }}
              />
            </>
          )}
          {activeTab === 'managers' && dataset && (
            <DatasetManagersTab datasetId={dataset.id} managers={managers} loadingManagers={loadingManagers} onReload={loadManagers} permissionKeys={permissionKeys} />
          )}
        </div>
      </ResponsiveModalShell>
    </Dialog>
  );
}
