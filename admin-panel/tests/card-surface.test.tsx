// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';

import { BoardPage } from '@/components/patterns/BoardPage';
import { Card, CardHeader } from '@/components/ui/card';

afterEach(cleanup);

/**
 * Topic 15 is measured twice, on purpose: `scripts/__check_cards.mjs` reads the class string that
 * ships, and these assertions read the rendered card. A gate that only reads the source can pass
 * while the component drops the class, and a render test alone cannot see a second hand-drawn frame.
 */
describe('the card surface carries the decided values', () => {
  it('draws a 1px edge, the hard offset and no rounded corner', () => {
    const { container } = render(<Card>x</Card>);
    const card = container.querySelector('[data-slot="card"]');
    const classes = card?.className ?? '';
    expect(classes).toContain('border-border');
    expect(classes).toContain('shadow-[var(--shadow-hard)]');
    expect(classes).not.toMatch(/\brounded-(?!none\b)/);
    expect(classes).not.toMatch(/\bshadow-(?:sm|md|lg|xl|2xl)\b/);
  });

  it('separates the block title from its body with one rule', () => {
    const { container } = render(<CardHeader>Configuration</CardHeader>);
    const header = container.querySelector('[data-slot="card-header"]');
    expect(header?.className).toContain('border-b');
    expect(header?.className).toContain('border-border');
  });
});

describe('a titled block renders as one card', () => {
  it('puts the section title inside the card, not above a second frame', () => {
    const { container } = render(
      <BoardPage sections={[{ id: 'a', title: 'Admins', kind: 'admins', rows: <p>ada</p> }]} />,
    );
    const cards = container.querySelectorAll('[data-slot="card"]');
    expect(cards).toHaveLength(1);
    const card = cards[0];
    expect(card.textContent).toContain('Admins');
    expect(card.querySelector('[data-slot="card-header"]')?.textContent).toContain('Admins');
    // The rows sit under the header rule, and no third frame wraps them again.
    expect(card.textContent).toContain('ada');
    expect(container.querySelectorAll('[data-slot="card"]')).toHaveLength(1);
  });
});
