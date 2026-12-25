// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { replaceMock, navigation } = vi.hoisted(() => ({
  replaceMock: vi.fn(),
  navigation: { search: '' },
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/en/users',
  useRouter: () => ({ replace: replaceMock }),
  useSearchParams: () => new URLSearchParams(navigation.search),
}));

import { useTableUrlState } from '@/lib/table/useTableUrlState';

function Harness(): React.JSX.Element {
  const { query, updateQuery } = useTableUrlState();
  return (
    <div>
      <span data-testid="query">{JSON.stringify(query)}</span>
      <button type="button" onClick={() => updateQuery({ search: 'ada' })}>
        Search Ada
      </button>
      <button type="button" onClick={() => updateQuery({ page: 3 })}>
        Page 3
      </button>
      <button type="button" onClick={() => updateQuery({ page: 1, search: '', sort: null, order: 'asc', perPage: 20 })}>
        Clear
      </button>
    </div>
  );
}

afterEach(() => {
  cleanup();
  replaceMock.mockReset();
  navigation.search = '';
});

describe('the URL-backed table state', () => {
  it('reads the query from the URL and writes changes back without dropping the other keys', () => {
    navigation.search = 'page=2&sort=name&order=desc';
    render(<Harness />);
    expect(JSON.parse(screen.getByTestId('query').textContent ?? '{}')).toMatchObject({
      page: 2,
      sort: 'name',
      order: 'desc',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Search Ada' }));

    expect(replaceMock).toHaveBeenCalledWith('/en/users?search=ada&sort=name&order=desc', { scroll: false });
  });

  it('keeps the page when the patch names it and removes the query string for the defaults', () => {
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }));
    expect(replaceMock).toHaveBeenCalledWith('/en/users?page=3', { scroll: false });

    replaceMock.mockReset();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(replaceMock).toHaveBeenCalledWith('/en/users', { scroll: false });
  });
});
