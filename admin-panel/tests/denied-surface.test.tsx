// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';

import { DeniedSurface } from '@/components/core/DeniedSurface';

afterEach(cleanup);

describe('the denied surface (topic 23d)', () => {
  it('keeps the table header and draws three redacted rows', () => {
    const { container } = render(<DeniedSurface title="Contests" headers={['Contest', 'Runs', 'State']} label="Members only" />);
    expect(container.querySelectorAll('thead th')).toHaveLength(3);
    const rows = container.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent?.trim()).toBe('');
  });

  it('shows the mark and the caller words, never a sentence about the permission', () => {
    const { container } = render(<DeniedSurface title="Contests" headers={['Contest']} label="Off limits" />);
    const mark = container.querySelector('[data-denied-surface]');
    expect(mark?.textContent).toContain('Off limits');
    expect(mark?.textContent).not.toMatch(/permission/i);
    expect(mark?.textContent).not.toMatch(/administrator/i);
  });

  it('draws the mark as geometry, not an icon component', () => {
    const source = readFileSync(resolve(__dirname, '../src/components/core/DeniedSurface.tsx'), 'utf8');
    expect(source).not.toMatch(/from 'lucide-react'/);
    expect(source).toContain('border-2 border-primary');
  });
});
