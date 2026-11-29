import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(join(__dirname, '..', 'src/app/globals.css'), 'utf8');
const card = readFileSync(join(__dirname, '..', 'src/components/ui/card.tsx'), 'utf8');
const badge = readFileSync(join(__dirname, '..', 'src/components/ui/badge.tsx'), 'utf8');

describe('high-contrast variant foundation', () => {
  it('declares the high-contrast custom variant', () => {
    expect(css).toContain('@custom-variant high-contrast');
    expect(css).toContain('.high-contrast');
  });

  it('re-derives the tokens that must flip with the background', () => {
    expect(css).toContain('.dark.high-contrast');
    expect(css).toMatch(/--success-foreground/);
    expect(css).toMatch(/--destructive-foreground/);
  });

});

describe('high-contrast surfaces', () => {
  it('draws the card edge at rest, because topic 15 made the edge the separator', () => {
    // The old assertion pinned a transparent border that only appeared in high contrast. Topic 15
    // decided a 1px ink edge in every mode, so the edge is no longer a high-contrast-only affordance.
    expect(card).toContain('border-border');
    expect(card).not.toContain('border-transparent');
  });

  it('gives status badges a solid high-contrast background with a matching foreground', () => {
    expect(badge).toContain('high-contrast:bg-success');
    expect(badge).toContain('high-contrast:text-success-foreground');
    expect(badge).toContain('high-contrast:bg-destructive');
    expect(badge).toContain('high-contrast:text-destructive-foreground');
  });
});
