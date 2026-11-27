import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const PAGE = resolve(__dirname, '../src/app/[locale]/(authenticated)/page.tsx');
const READS = resolve(__dirname, '../src/lib/dashboard-reads.ts');

describe('the overview states only measured facts', () => {
  const source = readFileSync(PAGE, 'utf8');
  // Why the read module: it is where the page's measurements live, so a rule about how a number is
  // obtained has to be checked against the file that obtains it.
  const reads = readFileSync(READS, 'utf8');

  it('carries no trend glyph', () => {
    expect(source).not.toMatch(/ArrowUpRight|TrendingUp|ArrowDownRight/);
  });

  it('makes no success claim about a number it did not compute', () => {
    expect(source).not.toMatch(/text-success/);
  });

  it('counts the people it names, from participations in running contests', () => {
    expect(reads).toMatch(/participations\.count/);
    expect(reads).toMatch(/start:\s*\{\s*lte:\s*now\s*\}/);
    expect(reads).toMatch(/stop:\s*\{\s*gte:\s*now\s*\}/);
  });

  it('draws its day series from submission timestamps, not from a second total', () => {
    expect(reads).toMatch(/date_trunc\('day', timestamp\)/);
  });
});
