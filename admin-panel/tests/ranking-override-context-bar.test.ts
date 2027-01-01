import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '@/dictionaries/en.json';
import th from '@/dictionaries/th.json';

describe('ranking override contextual bar', () => {
  it('places Add/Edit override above the board and has no side echo panel', () => {
    const source = readFileSync(join(process.cwd(), 'src/components/ranking/RankingOverrideList.tsx'), 'utf8');
    expect(source).toContain('copy.addOverride');
    expect(source).toContain('copy.editOverride');
    expect(source).toContain('ranking-override-editor');
    expect(source).not.toContain('w-[320px]');
  });

  it('localizes the override actions', () => {
    expect(en.ranking.overrides.addOverride.trim()).not.toBe('');
    expect(th.ranking.overrides.addOverride.trim()).not.toBe('');
    expect(th.ranking.overrides.editOverride.trim()).not.toBe('');
  });
});
