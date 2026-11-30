'use client';

import { Trash2 } from 'lucide-react';

import { Button } from '@/components/core/Button';
import { RecordDangerZone } from '@/components/core/RecordDangerZone';
import { useActionFeedback } from '@/hooks/useActionFeedback';
import { useConfirm } from '@/hooks/useConfirm';
import { useConfirmationCopy } from '@/hooks/useConfirmationCopy';
import { useRecordTabRefresh } from '@/hooks/useRecordTabRefresh';
import { useAppRouter } from '@/hooks/useAppRouter';
import { apiClient } from '@/lib/apiClient';
import { ACTION_PERMISSIONS, hasEffectivePermission } from '@/lib/permission-engine';
import { useDictionary } from '@/hooks/useDictionary';

/**
 * The contest's destructive action, in the record where topic 20a put it.
 *
 * WHY the flow lives here and not in the list: the row no longer carries a mutating control (topic 20),
 * so the confirmation, the request and the refresh all moved with the verb.
 */
export function ContestDangerZone({
  contestId,
  name,
  permissionKeys,
}: {
  readonly contestId: number;
  readonly name: string;
  readonly permissionKeys: readonly string[];
}): React.JSX.Element | null {
  const router = useAppRouter();
  const confirm = useConfirm();
  const { destructiveConfirm } = useConfirmationCopy();
  const runAction = useActionFeedback();
  const dict = useDictionary();
  if (!hasEffectivePermission(new Set(permissionKeys), ACTION_PERMISSIONS.deleteContest)) return null;

  const handleDelete = async (): Promise<void> => {
    if (!(await confirm(destructiveConfirm('contest')))) return;
    const result = await runAction(
      { pending: 'Deleting contest...', success: 'Contest deleted', failure: 'Failed to delete contest' },
      () => apiClient.delete('/api/contests/' + contestId),
    );
    if (result?.success) router.push('/' + window.location.pathname.split('/')[1] + '/contests');
  };

  return (
    <RecordDangerZone
      title={'Delete ' + name}
      description={dict.contests.deleteConsequence}
      action={
        <Button variant="negativeOutline" size="sm" icon={Trash2} onClick={() => { void handleDelete(); }}>
          Delete contest
        </Button>
      }
    />
  );
}
