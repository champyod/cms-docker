import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The pairings that were unreadable and are held here.
 *
 * WHY a test beside the gate: the gate measures every class string it can see, and a string can be rewritten
 * into a shape it still cannot see. These three assertions are the specific repairs that shipped on 2026-12-03,
 * kept as a direct statement of what each surface must do.
 */
const SOURCE = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('the surfaces whose text sat on the wrong foreground', () => {
  it('the section count chip uses the accent foreground, not the muted one', () => {
    const card = SOURCE('src/components/core/SectionCard.tsx');
    // The chip is the only accent fill in the component; its text must be the accent's own foreground.
    const chip = card.match(/bg-accent[^>]*text-[a-z-]+/)?.[0] ?? '';
    expect(chip).toContain('text-accent-foreground');
    expect(chip).not.toContain('text-muted-foreground');
  });

  it('the language picker pairs the hover fill with the hover foreground', () => {
    const picker = SOURCE('src/components/core/LanguagePicker.tsx');
    const rows = [...picker.matchAll(/hover:bg-accent[^"']*/g)].map((match) => match[0]);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      // A hover that fills with the accent must hand the text the accent's foreground in the same string.
      expect(row).toContain('hover:text-accent-foreground');
    }
  });

  it('the form field label is the label step, not the meta step in sentence case', () => {
    const field = SOURCE('src/components/core/FormField.tsx');
    expect(field).toContain('LABEL_CLASSES');
    expect(field).not.toMatch(/label+h?t?m?l?F?o?r={id} className="ml-1 text-sm font-medium text-foreground"/);
    expect(field).not.toContain('ml-1 text-sm font-medium text-foreground');
  });
});
