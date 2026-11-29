'use client';

import { ThemeControl } from '@/components/appearance/ThemeControl';
import { Card } from '@/components/core/Card';
import { Tabs } from '@/components/core/Tabs';
import { useDisplayDensity } from '@/hooks/useDisplayDensity';
import { useHighContrast } from '@/hooks/useHighContrast';
import type { DensityPreference, TextSizePreference } from '@/lib/display-density';
import type { ContrastPreference } from '@/lib/high-contrast';

const DENSITY_OPTIONS: { key: DensityPreference; label: string }[] = [
  { key: 'comfortable', label: 'Comfortable' },
  { key: 'compact', label: 'Compact' },
];

const TEXT_SIZE_OPTIONS: { key: TextSizePreference; label: string }[] = [
  { key: 'small', label: 'Small' },
  { key: 'medium', label: 'Medium' },
  { key: 'large', label: 'Large' },
];

const CONTRAST_OPTIONS: { key: ContrastPreference; label: string }[] = [
  { key: 'standard', label: 'Standard' },
  { key: 'high', label: 'High' },
];

/**
 * Every control here is the same scope: this device, this browser. Topic 16 decided a settings page
 * groups one card per scope, so the four display preferences share one card instead of four cards
 * that each named a slice of the same scope.
 */
export function DisplayTab(): React.JSX.Element {
  const { display, setDisplay } = useDisplayDensity();
  const { highContrast, setHighContrast } = useHighContrast();
  const current = display ?? { density: 'comfortable' as const, textSize: 'medium' as const };
  const contrast: ContrastPreference = highContrast === true ? 'high' : 'standard';
  return (
    <Card className="space-y-6">
      <div className="space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Theme</h2>
          <p className="text-xs text-muted-foreground mt-1">System follows this device. Light or Dark outranks it until you choose System again. Applies instantly.</p>
        </div>
        <ThemeControl />
      </div>
      <div className="space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Density</h2>
          <p className="text-xs text-muted-foreground mt-1">Compact shrinks padding and gaps panel-wide. Applies instantly. (Stored on this device)</p>
        </div>
        <Tabs
          items={DENSITY_OPTIONS.map((option) => ({ id: option.key, label: option.label }))}
          activeId={current.density}
          ariaLabel="Density"
          onSelect={(id) => setDisplay({ ...current, density: id as DensityPreference })}
        />
      </div>
      <div className="space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Text size</h2>
          <p className="text-xs text-muted-foreground mt-1">Spacing follows the font size automatically. Applies instantly. (Stored on this device)</p>
        </div>
        <Tabs
          items={TEXT_SIZE_OPTIONS.map((option) => ({ id: option.key, label: option.label }))}
          activeId={current.textSize}
          ariaLabel="Text size"
          onSelect={(id) => setDisplay({ ...current, textSize: id as TextSizePreference })}
        />
      </div>
      <div className="space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Contrast</h2>
          <p className="text-xs text-muted-foreground mt-1">High outlines every card and field and makes status colours solid. Applies instantly. (Stored on this device)</p>
        </div>
        <Tabs
          items={CONTRAST_OPTIONS.map((option) => ({ id: option.key, label: option.label }))}
          activeId={contrast}
          ariaLabel="Contrast"
          onSelect={(id) => setHighContrast(id as ContrastPreference)}
        />
      </div>
    </Card>
  );
}
