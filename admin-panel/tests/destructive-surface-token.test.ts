// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The two button surfaces have to exist as Tailwind colours, not only as palette values.
 *
 * WHY: the palette carried --primary-surface and --destructive-surface with their foregrounds, but the theme
 * map never registered them, so bg-primary-surface and bg-destructive-surface emitted no CSS at all. Both
 * variants then drew white text on the page ground — the default button and the destructive button were
 * invisible in light mode, which a render caught on 2026-12-03.
 */
const ROOT = resolve(process.cwd());

describe('the button surfaces are real colours', () => {
  it('registers both surface pairs', () => {
    const css = readFileSync(resolve(ROOT, 'src/app/globals.css'), 'utf8');
    for (const token of [
      '--color-primary-surface',
      '--color-primary-surface-foreground',
      '--color-destructive-surface',
      '--color-destructive-surface-foreground',
    ]) {
      expect(css).toContain(token + ':');
    }
  });

  it('pairs each surface with its own foreground rather than white-on-pale', () => {
    const adapter = readFileSync(resolve(ROOT, 'src/components/ui/button.tsx'), 'utf8');
    expect(adapter).toContain('bg-primary-surface text-primary-surface-foreground');
    expect(adapter).toContain('bg-destructive-surface text-destructive-surface-foreground');
    // The mismatch this test exists for: white text on the pale fill.
    expect(adapter).not.toMatch(/bg-primary-surface text-primary-foreground/);
    expect(adapter).not.toMatch(/bg-destructive-surface text-destructive-foreground/);
  });
});
