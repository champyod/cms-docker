import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const PURE = resolve(__dirname, '../src/lib/dashboard-day-window.ts');
const READS = resolve(__dirname, '../src/lib/dashboard-extras.ts');

describe('dashboard read boundaries', () => {
  it('keeps the bucketing module importable without a database', () => {
    const source = readFileSync(PURE, 'utf8');
    expect(source).not.toContain("import 'server-only'");
    expect(source).not.toContain('prisma');
  });

  it('keeps every query in the module that declares itself server-only', () => {
    const source = readFileSync(READS, 'utf8');
    expect(source.startsWith("import 'server-only';")).toBe(true);
    expect(source).toContain('prisma.');
  });

  it('reads the oldest waiting answer beside its count, not instead of it', () => {
    const source = readFileSync(READS, 'utf8');
    expect(source).toContain('prisma.submissions.count');
    expect(source).toContain('orderBy: { timestamp: \'asc\' }');
  });
});
