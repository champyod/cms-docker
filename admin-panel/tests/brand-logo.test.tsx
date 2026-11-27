import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { LogoMark, LogoWordmark } from '@/components/brand/Logo';

describe('LogoMark', () => {
  it('renders the mark with an accessible name', () => {
    const html = renderToStaticMarkup(<LogoMark className="size-8" />);

    expect(html).toContain('aria-label="CCYod CMS Docker"');
    expect(html).toContain('size-8');
    expect(html).toContain('viewBox="0 0 128 128"');
  });

  it('draws topic 11 as an outline on the transparent page', () => {
    const html = renderToStaticMarkup(<LogoMark />);

    // The badge is gone: maroon in light and pink in dark come from the one accent token, so the
    // same mark keeps its contrast on either ground without a block that has to change colour.
    expect(html).toMatch(/<polygon[^>]*fill="none"/);
    expect(html).toMatch(/<polygon[^>]*stroke="var\(--primary\)"[^>]*stroke-width="6"/);
    expect(html).not.toContain('var(--primary-foreground)');
    expect(html).not.toContain('var(--warning)');
    expect(html).toContain('stroke-width="6"');
  });
});

describe('LogoWordmark', () => {
  it('leads with the CCYod name and keeps the CMS Docker descriptor', () => {
    const html = renderToStaticMarkup(<LogoWordmark />);

    expect(html).toContain('CC');
    expect(html).toContain('Yod');
    expect(html).toContain('CMS Docker');
  });
});
