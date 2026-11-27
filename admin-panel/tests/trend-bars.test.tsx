import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { TrendBars } from '@/components/core/charts/TrendBars';

const POINTS = [
  { label: '14', value: 42 },
  { label: '15', value: 55 },
  { label: '16', value: 38 },
  { label: '17', value: 112 },
] as const;

function barHeights(markup: string): number[] {
  return [...markup.matchAll(/data-bar="\d+"[^>]*height="([\d.]+)"/g)].map((match) =>
    Number(match[1]),
  );
}

describe('TrendBars', () => {
  it('renders an accessible image with the series named', () => {
    const markup = renderToStaticMarkup(<TrendBars label="Submissions per day" points={POINTS} />);
    expect(markup).toContain('role="img"');
    expect(markup).toContain('aria-label="Submissions per day"');
  });

  it('names each bar with its bucket and its value', () => {
    const markup = renderToStaticMarkup(
      <TrendBars label="Per day" points={POINTS} formatValue={(value) => `${value} subs`} />,
    );
    expect(markup).toContain('<title>14: 42 subs</title>');
    expect(markup).toContain('<title>17: 112 subs</title>');
  });

  it('measures bar length from zero, so the largest count fills the frame', () => {
    const heights = barHeights(
      renderToStaticMarkup(<TrendBars label="Per day" points={POINTS} height={100} />),
    );
    expect(heights).toHaveLength(POINTS.length);
    // The tallest value is 112 and the frame is 100 tall, so it must reach the top.
    expect(heights[3]).toBeCloseTo(100, 1);
    // Every other bar is proportional to it, not to each other.
    expect(heights[0]).toBeCloseTo((42 / 112) * 100, 1);
  });

  it('keeps a zero day visible instead of dropping it', () => {
    const markup = renderToStaticMarkup(
      <TrendBars
        label="Quiet"
        points={[
          { label: '14', value: 0 },
          { label: '15', value: 5 },
        ]}
        height={100}
      />,
    );
    const heights = barHeights(markup);
    expect(heights).toHaveLength(2);
    expect(heights[0]).toBeGreaterThan(0);
    expect(heights[0]).toBeLessThan(2);
  });

  it('does not paint full-height bars when every count is zero', () => {
    const heights = barHeights(
      renderToStaticMarkup(
        <TrendBars
          label="Empty"
          points={[
            { label: '14', value: 0 },
            { label: '15', value: 0 },
          ]}
          height={100}
        />,
      ),
    );
    expect(heights.every((height) => height <= 1)).toBe(true);
  });

  it('takes its colour from the token ladder, never from a literal', () => {
    const markup = renderToStaticMarkup(<TrendBars label="Per day" points={POINTS} />);
    // The law: no colour is chosen at the point of use. A hex here would bypass the theme.
    expect(markup).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    expect(markup).toContain('var(--primary)');
  });

  it('places bars left to right, one slot per bucket', () => {
    const markup = renderToStaticMarkup(<TrendBars label="Per day" points={POINTS} />);
    const xs = [...markup.matchAll(/data-bar="\d+" x="([\d.]+)"/g)].map((match) =>
      Number(match[1]),
    );
    expect(xs).toHaveLength(POINTS.length);
    expect(xs.every((x, index) => index === 0 || x > xs[index - 1]!)).toBe(true);
  });

  it('skips a non-finite sample rather than drawing a false bar', () => {
    const markup = renderToStaticMarkup(
      <TrendBars
        label="Gappy"
        points={[
          { label: '14', value: 3 },
          { label: '15', value: Number.NaN },
          { label: '16', value: 6 },
        ]}
      />,
    );
    expect(markup.match(/data-bar=/g) ?? []).toHaveLength(2);
  });

  it('renders an empty series without a bar or a crash', () => {
    const markup = renderToStaticMarkup(<TrendBars label="No data yet" points={[]} />);
    expect(markup).toContain('aria-label="No data yet"');
    expect(markup).not.toContain('data-bar');
  });
});
