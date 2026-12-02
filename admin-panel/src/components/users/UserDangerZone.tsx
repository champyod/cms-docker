'use client';

import { Trash2 } from 'lucide-react';

import { Button } from '@/components/core/Button';
import { RecordDangerZone } from '@/components/core/RecordDangerZone';
import { useAppRouter } from '@/hooks/useAppRouter';
import { useUserDelete } from '@/components/users/useUserListActions';
import { buildRoute } from '@/lib/navigation/routes';

/**
 * The user record's destructive action.
 *
 * Topics 20 and 20a (2026-11-30) took mutating actions out of the list row and put the one that removes the
 * record in a framed strip at the record's end. Before this, deleting a person was reachable only from a row
 * in a list — one miss-click from opening them.
 *
 * WHY useUserDelete and not a confirm of its own: that hook already owns the panel's destructive dialog, its
 * consequence copy and its snackbar, so the record and the list would ask the same question the same way.
 */
export interface UserDangerZoneProps {
  readonly userId: number;
  readonly canDelete: boolean;
  readonly locale: string;
}

export function UserDangerZone({ userId, canDelete, locale }: UserDangerZoneProps): React.JSX.Element | null {
  const router = useAppRouter();
  const remove = useUserDelete(canDelete, () => router.push(buildRoute(locale, 'people.users')));

  if (!canDelete) return null;

  return (
    <RecordDangerZone
      title="Delete this user"
      description="Removes the account, its team links and its contest participations. This cannot be undone."
      action={
        <Button variant="negative" icon={Trash2} onClick={() => { void remove(userId); }}>
          Delete user
        </Button>
      }
    />
  );
}
