import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('people bulk participant flow', () => {
  it('uses the 672px editor dialog with the Upload / Preview / Confirm sections', () => {
    const source = readFileSync(join(process.cwd(), 'src/components/users/UserBulkCreateCsv.tsx'), 'utf8');
    expect(source).toContain('sm:max-w-[672px]');
    expect(source).toContain('BulkCreateInputSection');
    expect(source).toContain('<PreviewTable');
    expect(source).toContain('<SubmitResultBanner');
  });
});
