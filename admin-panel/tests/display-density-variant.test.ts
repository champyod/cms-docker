import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, '..', 'src/app/globals.css'), 'utf8');

describe('density retirement (DESIGN.md rows 7 and 23f)', () => {
  it('has no compact density variant or compact class in the stylesheet', () => {
    expect(css).not.toContain('@custom-variant density');
    expect(css).not.toContain('html.density-compact');
  });

  it('drives no spacing from a density-only token override', () => {
    expect(css).not.toMatch(/--spacing\s*:/);
  });
});
