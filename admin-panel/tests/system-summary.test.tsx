import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { SystemSummary } from '@/components/dashboard/SystemSummary';

describe('SystemSummary', () => {
  it('renders context as rows, with a trend only when a series exists', () => {
    const markup = renderToStaticMarkup(
      <SystemSummary
        title="System and scale"
        items={[
          { id: 'services', label: 'Services', value: '6 / 6 running', series: [5, 6, 6, 6] },
          { id: 'tasks', label: 'Tasks', value: 96 },
        ]}
      />,
    );
    expect(markup).toContain('Services');
    expect(markup).toContain('6 / 6 running');
    expect(markup.match(/<svg/g) ?? []).toHaveLength(1);
  });

  it('turns an explicit failure red in both the value and the trend', () => {
    const markup = renderToStaticMarkup(
      <SystemSummary
        title="System"
        items={[{ id: 'backup', label: 'Last backup', value: 'failed', series: [1, 1, 0, 0], broken: true }]}
      />,
    );
    expect(markup).toContain('text-destructive');
    expect(markup).toContain('var(--destructive)');
  });

  it('renders nothing when there is no accessible context', () => {
    expect(renderToStaticMarkup(<SystemSummary title="System" items={[]} />)).toBe('');
  });
});
