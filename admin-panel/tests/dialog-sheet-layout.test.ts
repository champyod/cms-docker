// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Where the dialog's scroll box lives.
 *
 * WHY this is a test and not a comment: the footer has to reach the bottom of a phone sheet, and it only does
 * that while the scroll box wraps the BODY and not every child. The adapter once wrapped all of them, which put
 * the footer inside the scroll area and left the sheet's actions floating under the body. On 2026-12-03 a render
 * found it; this test keeps the shape that fixed it.
 */
const SOURCE = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('the dialog sheet keeps its footer at the bottom', () => {
  it('the adapter passes its children through instead of wrapping them all', () => {
    const adapter = SOURCE('src/components/ui/dialog.tsx');
    expect(adapter).toContain('{isEmpty ?');
    // The wrapper that broke the phone sheet: every child, header and footer included, in one scroll box.
    expect(adapter).not.toMatch(/min-h-0 flex-1 overflow-y-auto flex flex-col">s*{isEmpty/);
  });

  it('the core dialog wraps only the body', () => {
    const core = SOURCE('src/components/core/Dialog.tsx');
    expect(core).toContain('<div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{children}</div>');
    // The header and the footer are the core dialog's own children, outside that box.
    expect(core).toContain('{footer && <UIDialogFooter>{footer}</UIDialogFooter>}');
  });
});
