'use client';

import { Tabs } from '@/components/core/Tabs';
import { useTheme } from '@/hooks/useTheme';
import type { ThemePreference } from '@/lib/theme';

/**
 * The three states topic 10 decided, in one control: System is the default, and an explicit Light or
 * Dark outranks it. The control reads the preference, never the painted class, so "System" stays
 * selected while the OS is deciding the colours.
 */
const THEME_OPTIONS: readonly { readonly key: ThemePreference; readonly label: string }[] = [
  { key: 'light', label: 'Light' },
  { key: 'dark', label: 'Dark' },
  { key: 'system', label: 'System' },
];

export function ThemeControl(): React.JSX.Element {
  const { preference, setPreference } = useTheme();
  return (
    <Tabs
      items={THEME_OPTIONS.map((option) => ({ id: option.key, label: option.label }))}
      activeId={preference}
      ariaLabel="Theme"
      onSelect={(id) => setPreference(id as ThemePreference)}
    />
  );
}
