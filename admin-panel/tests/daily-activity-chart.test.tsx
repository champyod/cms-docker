import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { DailyActivityChart } from '@/components/dashboard/DailyActivityChart';

const POINTS = [
  { label: '20', value: 10 },
  { label: '21', value: 20 },
  { label: '22', value: 30 },
  { label: '23', value: 40 },
  { label: '24', value: 50 },
  { label: '25', value: 60 },
  { label: '26', value: 70 },
  { label: '27', value: 80 },
] as const;

const AXIS = ['20', '24', '27'] as const;

function render(overrides: Partial<Parameters<typeof DailyActivityChart>[0]> = {}): string {
  return renderToStaticMarkup(
    <DailyActivityChart
      title="Submissions per day"
      points={POINTS}
      todayLabel="today"
      formatMean={(mean) => `7 day mean ${Math.round(mean)}`}
      axis={AXIS}
      {...overrides}
    />,
  );
}

describe('DailyActivityChart', () => {
  it("shows today's count as the page's largest number", () => {
    // 80 is the newest point, so it is the value the chart is about.
    expect(render()).toContain('>80<');
  });

  it('averages only the trailing window, not the whole series', () => {
    // The last 7 of [10..80] are 20..80, which average 50; the full series averages 45.
    const markup = render();
    expect(markup).toContain('7 day mean 50');
    expect(markup).not.toContain('7 day mean 45');
  });

  it('names the first, middle and last bucket under the bars', () => {
    const markup = render();
    expect(markup).toContain('>20<');
    expect(markup).toContain('>24<');
    expect(markup).toContain('>27<');
  });

  it('reports a mean of zero rather than dividing by an empty window', () => {
    const markup = render({ points: [] });
    expect(markup).toContain('7 day mean 0');
    expect(markup).not.toContain('NaN');
  });

  it('draws the bars it was given, one per day', () => {
    expect(render().match(/data-bar=/g) ?? []).toHaveLength(POINTS.length);
  });
});
