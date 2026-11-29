'use client';

import { Monitor, Moon, Sun } from 'lucide-react';

import { Button } from '@/components/core/Button';
import { useTheme } from '@/hooks/useTheme';

const NEXT_PREFERENCE = { light: 'Dark', dark: 'System', system: 'Light' } as const;
const CURRENT_LABEL = { light: 'Light', dark: 'Dark', system: 'System' } as const;

/**
 * One header control, three states. It cycles light, dark, system, and its tooltip names both where
 * the theme is and where the next press goes, because a cycle with an unstated order is a guess.
 * The full three-option control lives on the display settings page.
 */
export function ThemeToggle(): React.JSX.Element {
  const { preference, theme, toggleTheme } = useTheme();
  const Icon = preference === 'system' ? Monitor : preference === 'dark' ? Moon : Sun;
  const label = 'Theme: ' + CURRENT_LABEL[preference] + '. Switch to ' + NEXT_PREFERENCE[preference];

  // Placeholder while the preference is unresolved; the real icon renders after mount.
  if (theme === null) {
    return (
      <Button variant="ghost" size="sm" iconOnly tooltip="Switch theme" onClick={toggleTheme}>
        <span className="flex" suppressHydrationWarning>
          <Monitor className="size-4" aria-hidden />
        </span>
      </Button>
    );
  }

  return (
    <Button variant="ghost" size="sm" iconOnly tooltip={label} onClick={toggleTheme}>
      <span className="flex" suppressHydrationWarning>
        <Icon className="size-4" aria-hidden />
      </span>
    </Button>
  );
}
