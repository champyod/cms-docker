// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

import en from '@/dictionaries/en.json';
import { DictionaryProvider } from '@/components/providers/DictionaryProvider';
import type { Dictionary } from '@/lib/dictionary';
import SearchClient from '@/app/[locale]/(authenticated)/search/SearchClient';
import { searchAll } from '@/lib/api/search';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('q=ada'),
  usePathname: () => '/en/search',
}));
vi.mock('@/lib/api/search', () => ({ searchAll: vi.fn() }));

const reply = {
  users: [],
  tasks: [],
  contests: [],
  admins: [],
  submissions: [],
  truncated: true,
};

afterEach(() => {
  cleanup();
});

function renderSearch(): void {
  render(
    <DictionaryProvider dict={en as unknown as Dictionary}>
      <SearchClient />
    </DictionaryProvider>,
  );
}

describe('search results frame', () => {
  it('shows the truncated notice even when the submissions family is empty', async () => {
    vi.mocked(searchAll).mockResolvedValueOnce(reply);
    renderSearch();

    await waitFor(() => expect(screen.getByText(en.searchPage.truncated)).toBeTruthy());
  });

  it('renders a localized submissions section when the family has hits', async () => {
    vi.mocked(searchAll).mockResolvedValueOnce({
      ...reply,
      submissions: [{ id: 7, task_name: 'Graph', username: 'ada', verdict: 'AC' }],
    });
    renderSearch();

    await waitFor(() => expect(screen.getByText(en.searchPage.submissions)).toBeTruthy());
    expect(screen.getByText('#7 · Graph')).toBeTruthy();
  });
});
