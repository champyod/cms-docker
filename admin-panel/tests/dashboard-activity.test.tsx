import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '@/dictionaries/en.json';
import th from '@/dictionaries/th.json';

describe('dashboard stored history chart', () => {
  it('reads 5-minute samples from the activity endpoint and renders TrendChart', () => {
    const loader = readFileSync(join(process.cwd(), 'src/lib/api/server/dashboard.ts'), 'utf8');
    const page = readFileSync(join(process.cwd(), 'src/app/[locale]/(authenticated)/page.tsx'), 'utf8');
    expect(loader).toContain('/api/dashboard/activity?hours=24');
    expect(page).toContain('TrendChart');
    expect(page).toContain('activity.samples.map');
  });

  it('localizes the activity chart copy', () => {
    expect(en.dashboard.activity.title.trim()).not.toBe('');
    expect(th.dashboard.activity.title.trim()).not.toBe('');
    expect(th.dashboard.activity.label.trim()).not.toBe('');
  });
});
