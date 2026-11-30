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

describe('the facts topic 14b-5a added', () => {
  it('counts only questions nobody has answered or set aside', () => {
    const source = readFileSync(READS, 'utf8');
    expect(source).toContain('prisma.questions.count');
    expect(source).toMatch(/reply_timestamp:\s*null/);
    expect(source).toMatch(/ignored:\s*false/);
  });

  it('counts the audit rows written since midnight, not the whole trail', () => {
    const source = readFileSync(READS, 'utf8');
    expect(source).toContain('prisma.audit_log.count');
    expect(source).toMatch(/timestamp:\s*\{\s*gte:\s*startOfDay\s*\}/);
  });

  it('tells the judge queue from the answers a reader has to check', () => {
    // Two different facts: a submission the evaluation service has not picked up has no result row
    // at all, while one waiting to be read has a result whose score is still null.
    const reads = readFileSync(resolve(__dirname, '../src/lib/dashboard-reads.ts'), 'utf8');
    expect(reads).toMatch(/submission_results:\s*\{\s*some:\s*\{\s*score:\s*null\s*\}\s*\}/);
    expect(reads).toMatch(/submission_results:\s*\{\s*none:\s*\{\}\s*\}/);
  });
});
