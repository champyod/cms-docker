// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { StaleStrip } from '@/components/core/StaleStrip';

afterEach(cleanup);

describe('the stale strip (topics 23e and 23e-strip)', () => {
  it('puts the age on the stub and the note through a perforation', () => {
    const { container } = render(<StaleStrip age="Read 14m ago" note="Nothing failed since" refreshLabel="Refresh" onRefresh={() => undefined} />);
    const strip = container.querySelector('[data-stale-strip]');
    expect(strip?.textContent).toContain('Read 14m ago');
    expect(strip?.textContent).toContain('Nothing failed since');
    expect(strip?.innerHTML).toContain('border-dashed');
  });

  it('offers the refresh as the tear-off and reports a press', () => {
    const onRefresh = vi.fn();
    render(<StaleStrip age="Read 1h ago" note="Nothing failed since" refreshLabel="Read again" onRefresh={onRefresh} />);
    fireEvent.click(screen.getByRole('button', { name: 'Read again' }));
    expect(onRefresh).toHaveBeenCalledOnce();
  });

  it('never claims an error: staleness is not failure', () => {
    const { container } = render(<StaleStrip age="Read 14m ago" note="Nothing failed since" refreshLabel="Refresh" onRefresh={() => undefined} />);
    expect(container.textContent?.toLowerCase()).not.toContain('permission');
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });
});
