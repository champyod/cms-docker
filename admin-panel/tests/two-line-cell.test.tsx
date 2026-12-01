// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';

import { TwoLineCell } from '@/components/core/TwoLineCell';

afterEach(cleanup);

describe('the two-line cell (topic 23f)', () => {
  it('keeps both facts and stacks them when density is compact', () => {
    const { container } = render(<TwoLineCell primary="Autumn Invitational" secondary="#4" />);
    const cell = container.querySelector('[data-two-line-cell]');
    expect(cell?.textContent).toContain('Autumn Invitational');
    expect(cell?.textContent).toContain('#4');
    // The stack arrives from the density variant, so no fact is deleted to buy the room.
    expect(cell?.className).toContain('density:flex-col');
  });

  it('renders a lone fact without an empty second line', () => {
    const { container } = render(<TwoLineCell primary="Spring Open" />);
    const cell = container.querySelector('[data-two-line-cell]');
    expect(cell?.textContent).toBe('Spring Open');
    expect(cell?.className).not.toContain('density:flex-col');
  });
});
