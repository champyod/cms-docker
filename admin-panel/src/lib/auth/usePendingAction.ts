'use client';

import { useCallback, useState } from 'react';

import { authCoordinator, type DraftPayload, type PendingAction } from '@/lib/auth/authCoordinator';
import { usePrincipal } from '@/lib/auth/principalContext';

export interface PendingActionView<T> {
  readonly pending: DraftPayload<PendingAction<T>> | null;
  clear(): void;
}

/**
 * One record's interrupted write, if the admin that wrote it is signed in again.
 *
 * Why it reads and never executes: the pending action is data, not a queued call, so nothing
 * replays a write until the admin confirms it on the bar.
 */
export function usePendingAction<T>(key: string): PendingActionView<T> {
  const adminId = usePrincipal();
  const [pending, setPending] = useState<DraftPayload<PendingAction<T>> | null>(() =>
    adminId === null ? null : authCoordinator.readPendingAction<T>(key, adminId),
  );

  const clear = useCallback((): void => {
    authCoordinator.clearPendingAction(key);
    setPending(null);
  }, [key]);

  return { pending, clear };
}
