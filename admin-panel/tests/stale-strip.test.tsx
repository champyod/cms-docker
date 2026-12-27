// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DeniedPage } from '@/components/core/DeniedPage';
import { StaleStrip } from '@/components/core/StaleStrip';
import th from '@/dictionaries/th.json';

afterEach(cleanup);

describe('StaleStrip', () => {
  it('renders the age stub, the note and the refresh tear-off, and calls onRefresh', () => {
    const onRefresh = vi.fn();
    const { container } = render(
      <StaleStrip
        age="Read 15:04"
        note="Nothing failed since"
        refreshLabel="Read again"
        onRefresh={onRefresh}
      />,
    );

    expect(container.querySelector('[data-stale-strip]')).not.toBeNull();
    expect(screen.getByText('Read 15:04')).toBeTruthy();
    expect(screen.getByText('Nothing failed since')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Read again' }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });
});

describe('DeniedPage', () => {
  it('veils the page shape and states the stamp word once', () => {
    const { container } = render(
      <DeniedPage label={th.states.behindTheRope}>
        <p>ghost content</p>
      </DeniedPage>,
    );

    expect(container.querySelector('[data-denied-page]')).not.toBeNull();
    expect(container.textContent).toContain('ghost content');
    expect((container.textContent ?? '').match(new RegExp(th.states.behindTheRope, 'g'))?.length).toBe(1);
  });
});
