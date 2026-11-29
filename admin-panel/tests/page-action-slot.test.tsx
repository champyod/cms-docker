// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

import {
  PageActionOutlet,
  PageActionScope,
  usePublishPageAction,
} from '@/components/core/PageActionSlot';

function Publisher({ label }: { readonly label: string }): null {
  usePublishPageAction(<button type="button">{label}</button>);
  return null;
}

afterEach(cleanup);

describe('page action slot', () => {
  it('renders the action a tab publishes where the page header keeps it', async () => {
    render(
      <PageActionScope>
        <PageActionOutlet />
        <Publisher label="Save Changes" />
      </PageActionScope>,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save Changes' })).toBeTruthy());
  });

  it('withdraws the action when the tab that published it unmounts', async () => {
    const { rerender } = render(
      <PageActionScope>
        <PageActionOutlet />
        <Publisher label="Save Changes" />
      </PageActionScope>,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save Changes' })).toBeTruthy());
    rerender(
      <PageActionScope>
        <PageActionOutlet />
      </PageActionScope>,
    );
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save Changes' })).toBeNull());
  });

  it('renders nothing and does not throw when a tab is mounted without a scope', () => {
    expect(() => render(<Publisher label="Save Changes" />)).not.toThrow();
  });
});
