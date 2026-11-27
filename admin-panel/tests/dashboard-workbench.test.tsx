import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { DashboardWorkbench } from '@/components/patterns/DashboardWorkbench';

describe('DashboardWorkbench', () => {
  it('keeps primary, attention and system in narrative order', () => {
    const markup = renderToStaticMarkup(
      <DashboardWorkbench primary={<p>primary</p>} attention={<p>attention</p>} system={<p>system</p>} />,
    );
    expect(markup.indexOf('primary')).toBeLessThan(markup.indexOf('attention'));
    expect(markup.indexOf('attention')).toBeLessThan(markup.indexOf('system'));
  });

  it('uses a two-column workbench only at the wide breakpoint', () => {
    const markup = renderToStaticMarkup(
      <DashboardWorkbench primary={<p>primary</p>} attention={<p>attention</p>} />,
    );
    expect(markup).toContain('lg:grid-cols-[minmax(0,1.65fr)_minmax(280px,1fr)]');
  });

  it('omits the rail when there is nothing needing attention', () => {
    const markup = renderToStaticMarkup(<DashboardWorkbench primary={<p>primary</p>} />);
    expect(markup).not.toContain('attention');
  });
});
