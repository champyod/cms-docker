// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';

import { DeniedPage } from '@/components/core/DeniedPage';

afterEach(cleanup);

describe('the denied page (topic 23d-page)', () => {
  it('keeps the page shape and lays one veil over it', () => {
    const { container } = render(
      <DeniedPage label="Sealed">
        <p>the shape of the page</p>
      </DeniedPage>,
    );
    expect(container.textContent).toContain('the shape of the page');
    const veil = container.querySelector('[aria-hidden]');
    expect(veil?.className).toContain('absolute inset-0');
  });

  it('stamps the page: turned, double ruled, on the hard offset', () => {
    const { container } = render(<DeniedPage label="Sealed"><div /></DeniedPage>);
    const veil = container.querySelector('[aria-hidden]');
    expect(veil?.innerHTML).toContain('-rotate-6');
    expect(veil?.innerHTML).toContain('border-2 border-primary');
    expect(veil?.innerHTML).toContain('4px 4px 0');
    expect(veil?.textContent).toContain('Sealed');
  });

  it('never explains the permission', () => {
    const { container } = render(<DeniedPage label="Sealed"><div /></DeniedPage>);
    expect(container.textContent?.toLowerCase()).not.toContain('permission');
  });
});
