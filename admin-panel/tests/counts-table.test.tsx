// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import { CountsTable, type CountRow } from '@/components/core/CountsTable';

afterEach(cleanup);

const ROWS: readonly CountRow[] = [
  { id: 'zero', label: 'Lockouts', value: 0 },
  { id: 'warning', label: 'Stale images', value: 3, state: { tone: 'warning', label: 'Stale' } },
  { id: 'plain', label: 'Unresolved CVEs', value: 7 },
  { id: 'destructive', label: 'Bans', value: 2, state: { tone: 'destructive', label: 'Banned' } },
];

function labels(): string[] {
  return screen.getAllByRole('row').slice(1).map((row) => row.querySelector('td')?.textContent ?? '');
}

describe('CountsTable', () => {
  it('orders rows by urgency: severity first, then the count', () => {
    render(<CountsTable title="Counts" counts={ROWS} />);
    expect(labels()).toEqual(['Bans', 'Stale images', 'Unresolved CVEs', 'Lockouts']);
  });

  it('draws a sparkline only where a series has enough points', () => {
    const { container } = render(
      <CountsTable
        title="Counts"
        counts={[
          { id: 'with', label: 'Bans', value: 3, series: [1, 0, 2, 0] },
          { id: 'without', label: 'CVEs', value: 7 },
        ]}
      />,
    );
    expect(container.querySelectorAll('[data-trend="sparkline"]')).toHaveLength(1);
    expect(screen.getByText('no history')).toBeTruthy();
  });

  it('states the value or the one chip, never a reference column', () => {
    render(<CountsTable title="Counts" counts={ROWS} />);
    expect(screen.getByText('Banned')).toBeTruthy();
    expect(screen.queryByText('Reference')).toBeNull();
    expect(screen.queryByText('Target')).toBeNull();
  });
});
