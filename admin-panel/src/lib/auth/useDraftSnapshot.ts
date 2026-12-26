'use client';

import { useCallback, useState } from 'react';

import { authCoordinator, type DraftPayload } from '@/lib/auth/authCoordinator';
import { usePrincipal } from '@/lib/auth/principalContext';

export interface DraftSnapshot<T> {
  readonly draft: DraftPayload<T> | null;
  save(data: T): void;
  clear(): void;
}

/**
 * One form's draft, bound to the signed-in admin and the current tab.
 *
 * Why the first read uses the principal from the context: the coordinator's own principal is set
 * in an effect that runs after a child's first render, and a first render that raced it would
 * miss a draft the admin wrote on a previous visit.
 */
export function useDraftSnapshot<T>(key: string, route?: string): DraftSnapshot<T> {
  const adminId = usePrincipal();
  const [draft, setDraft] = useState<DraftPayload<T> | null>(() =>
    adminId === null ? null : authCoordinator.readDraft<T>(key, adminId),
  );

  const save = useCallback(
    (data: T): void => {
      authCoordinator.saveDraft(key, data, route);
      setDraft(adminId === null ? null : authCoordinator.readDraft<T>(key, adminId));
    },
    [adminId, key, route],
  );

  const clear = useCallback((): void => {
    authCoordinator.clearDraft(key);
    setDraft(null);
  }, [key]);

  return { draft, save, clear };
}
