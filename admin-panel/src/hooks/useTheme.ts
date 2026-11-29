'use client';

import { useCallback, useSyncExternalStore } from 'react';

import {
  getAppliedPreference,
  getAppliedTheme,
  getSystemPrefersDark,
  readThemePreference,
  resolveTheme,
  setThemePreference,
  subscribeToTheme,
  type ResolvedTheme,
  type ThemePreference,
} from '@/lib/theme';

export interface UseThemeResult {
  /** The stored preference; system when the operator never chose one. */
  preference: ThemePreference;
  /** The class the page actually paints, or null before the first client paint. */
  theme: ResolvedTheme | null;
  setPreference: (preference: ThemePreference) => void;
  /** Cycles light, dark, system: the header's one-control path to all three states. */
  toggleTheme: () => void;
}

const SERVER_THEME = (): ResolvedTheme | null => null;
const SERVER_PREFERENCE = (): ThemePreference => 'system';
const MOUNTED_CLIENT_SNAPSHOT = (): boolean => true;
const MOUNTED_SERVER_SNAPSHOT = (): boolean => false;
function subscribeMount(): () => void {
  return () => undefined;
}

export function useTheme(): UseThemeResult {
  const storeTheme = useSyncExternalStore(subscribeToTheme, getAppliedTheme, SERVER_THEME);
  const storePreference = useSyncExternalStore(subscribeToTheme, getAppliedPreference, SERVER_PREFERENCE);
  const mounted = useSyncExternalStore(subscribeMount, MOUNTED_CLIENT_SNAPSHOT, MOUNTED_SERVER_SNAPSHOT);
  const theme = mounted ? storeTheme : null;
  const preference = mounted ? storePreference : SERVER_PREFERENCE();

  const setPreference = useCallback((next: ThemePreference) => {
    setThemePreference(next);
  }, []);

  const toggleTheme = useCallback(() => {
    const current = getAppliedPreference();
    const order: readonly ThemePreference[] = ['light', 'dark', 'system'];
    const index = order.indexOf(current);
    setThemePreference(order[(index + 1) % order.length]);
  }, []);

  // Kept in the module so a served page without the attribute still resolves the OS setting.
  void readThemePreference;
  void resolveTheme;
  void getSystemPrefersDark;

  return { preference, theme, setPreference, toggleTheme };
}
