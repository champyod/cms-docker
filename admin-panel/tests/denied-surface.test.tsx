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

  it('states the stamp once, and the aside is the caller own state word', () => {
    // Why: the first in-situ render (2026-12-03) showed the block writing the phrase twice, once in the
    // header and once on the stamp, because one prop fed both. The words are the caller's, so the header
    // takes a separate aside and the block states the phrase exactly once.
    const { container } = render(<DeniedSurface title="Blocks" headers={['User']} label="Behind the rope" aside="restricted" />);
    const surface = container.querySelector('[data-denied-surface]');
    const occurrences = (surface?.textContent ?? '').split('Behind the rope').length - 1;
    expect(occurrences).toBe(1);
    expect(surface?.textContent).toContain('restricted');
  });
});