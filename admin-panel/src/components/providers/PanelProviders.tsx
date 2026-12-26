'use client';

import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { authCoordinator } from '@/lib/auth/authCoordinator';
import { PrincipalProvider } from '@/lib/auth/principalContext';
import { createPanelQueryClient } from '@/lib/live/queryClient';

/**
 * The client-side providers the authenticated shell owns: the query cache and the principal the
 * draft registry is bound to. Why the principal is set here: a draft written by one admin must
 * never be offered to the next one on a shared console, and this is the first client component
 * that knows the signed-in admin's id.
 */
export function PanelProviders({ adminId, children }: { adminId: string; children: React.ReactNode }): React.JSX.Element {
  const [queryClient] = useState(createPanelQueryClient);
  useEffect(() => {
    authCoordinator.setPrincipal(adminId);
    return () => authCoordinator.setPrincipal(null);
  }, [adminId]);
  return (
    <PrincipalProvider value={adminId}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </PrincipalProvider>
  );
}
