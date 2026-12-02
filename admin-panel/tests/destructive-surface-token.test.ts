// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The destructive button's surface has to exist as a Tailwind colour, not only as a palette token.
 *
 * WHY: the palette carried --destructive-surface and --destructive-surface-foreground, but the theme map never
 * registered them, so bg-destructive-surface emitted no CSS at all. The variant drew white text on the page
 * ground — the destructive action was invisible in light mode, which a render caught on 2026-12-03.
 */
const ROOT = resolve(process.cwd());

describe('the destructive surface is a real colour', () => {
  it('registers both theme colours', () => {
    const css = readFileSync(resolve(ROOT, 'src/app/globals.css'), 'utf8');
    expect(css).toContain('--color-destructive-surface:');
    expect(css).toContain('--color-destructive-surface-foreground:');
  });

  it('uses the surface pair in the destructive variant rather than white-on-ground', () => {
    const adapter = readFileSync(resolve(ROOT, 'src/components/ui/button.tsx'), 'utf8');
    expect(adapter).toContain('bg-destructive-surface');
    expect(adapter).toContain('text-destructive-surface-foreground');
    // The old pairing is the defect this test exists for.
    expect(adapter).not.toMatch(/bg-destructive-surface text-destructive-foreground/);
  });
});
