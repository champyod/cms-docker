'use client';

import { useSyncExternalStore } from 'react';

function subscribe(): () => void {
  return () => undefined;
}

function clientSnapshot(): boolean {
  return true;
}

function serverSnapshot(): boolean {
  return false;
}

/**
 * Whether the component has finished hydrating on the client.
 *
 * Why this is an external store instead of a mount effect: React uses the server snapshot during
 * hydration, so browser-only state can be applied after hydration without a state update effect.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
}
