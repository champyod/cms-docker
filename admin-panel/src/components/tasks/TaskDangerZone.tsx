'use client';

import { Trash2 } from 'lucide-react';

import { apiClient } from '@/lib/apiClient';
import { Button } from '@/components/core/Button';
import { RecordDangerZone } from '@/components/core/RecordDangerZone';
import { useActionFeedback } from '@/hooks/useActionFeedback';
import { useAppRouter } from '@/hooks/useAppRouter';
import { useConfirm } from '@/hooks/useConfirm';
import { useConfirmationCopy } from '@/hooks/useConfirmationCopy';
import { buildRoute } from '@/lib/navigation/routes';

/**
 * The task record's destructive action.
 *
 * Topics 20 and 20a (2026-11-30): a list row states what a record is, and the one action that removes the
 * record sits in a framed strip at the record's end. Before this, deleting a task was reachable only from a
 * row, beside the gesture that opens it. The wording is the panel's own destructive confirmation, so the
 * record and the list ask the same question.
 */
export interface TaskDangerZoneProps {
  readonly taskId: number;
  readonly canDelete: boolean;
  readonly locale: string;
}

export function TaskDangerZone({ taskId, canDelete, locale }: TaskDangerZoneProps): React.JSX.Element | null {
  const router = useAppRouter();
  const confirm = useConfirm();
  const { destructiveConfirm } = useConfirmationCopy();
  const runAction = useActionFeedback();

  if (!canDelete) return null;

  const remove = async (): Promise<void> => {
    if (!(await confirm(destructiveConfirm('task')))) return;
    const result = await runAction(
      { pending: 'Deleting task...', success: 'Task deleted', failure: 'Failed to delete task' },
      () => apiClient.delete(`/api/tasks/${taskId}`),
    );
    if (result?.success) router.push(buildRoute(locale, 'tasks.list'));
  };

  return (
    <RecordDangerZone
      title="Delete this task"
      description="Removes the task with its statements, datasets and testcases. This cannot be undone."
      action={
        <Button variant="negative" icon={Trash2} onClick={() => { void remove(); }}>
          Delete task
        </Button>
      }
    />
  );
}
