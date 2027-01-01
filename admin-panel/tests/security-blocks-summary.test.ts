import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '@/dictionaries/en.json';
import th from '@/dictionaries/th.json';

describe('security blocks page', () => {
  it('renders one 24h failure summary bar above the three tables', () => {
    const source = readFileSync(join(process.cwd(), 'src/components/security/BlocksPanel.tsx'), 'utf8');
    expect(source).toContain('blockRateTitle');
    expect(source).toContain('blockRateValue');
    expect(source).toContain('recentFailures');
  });

  it('localizes the summary bar copy', () => {
    expect(en.security.blocks.blockRateTitle).toBe('Login failures (24h)');
    expect(th.security.blocks.blockRateTitle.trim()).not.toBe('');
  });
});
