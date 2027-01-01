import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '@/dictionaries/en.json';
import th from '@/dictionaries/th.json';

const ROOT = process.cwd();

describe('system settings section navigation', () => {
  it('renders a sticky 192px section nav, key filter, dirty dots and header save/discard', () => {
    const source = readFileSync(join(ROOT, 'src/components/settings/EnvConfigView.tsx'), 'utf8');

    expect(source).toContain('md:grid-cols-[192px_minmax(0,1fr)]');
    expect(source).toContain('md:sticky md:top-4');
    expect(source).toContain('settings-section-filter');
    expect(source).toContain('bg-warning');
    expect(source).toContain("copy.discard");
    expect(source).toContain("copy.save");
  });

  it('localizes the section nav copy in EN and TH', () => {
    for (const dict of [en, th]) {
      expect(dict.settings.sectionNav.filter.trim()).not.toBe('');
      expect(dict.settings.sectionNav.dirty.trim()).not.toBe('');
      expect(dict.settings.sectionNav.save.trim()).not.toBe('');
      expect(dict.settings.sectionNav.discard.trim()).not.toBe('');
    }
  });
});
