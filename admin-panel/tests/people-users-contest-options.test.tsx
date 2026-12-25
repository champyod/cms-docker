import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';
import PeopleUsersPage from '@/app/[locale]/(authenticated)/people/users/page';
import { loadContestOptions } from '@/lib/api/server/contests';
import { loadUsersPage } from '@/lib/api/server/users';
import { UserList } from '@/components/users/UserList';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';

vi.mock('@/lib/navigation/page-authorization', () => ({
  authorizeRoutePage: vi.fn(),
  getRoutePermissions: vi.fn(),
}));
vi.mock('@/lib/api/server/users', () => ({ loadUsersPage: vi.fn() }));
vi.mock('@/lib/api/server/contests', () => ({ loadContestOptions: vi.fn() }));
vi.mock('@/components/users/UserList', () => ({ UserList: vi.fn(() => null) }));
vi.mock('@/i18n', () => ({
  getDictionary: vi.fn(async () => ({
    users: { title: 'Users', subtitle: 'Manage users' },
    docs: { viewDocumentation: 'View Documentation' },
    navigation: {
      home: { label: 'Dashboard' },
      groups: { people: 'People' },
      people: { users: { label: 'Users' } },
    },
  })),
}));

const mockUserList = vi.mocked(UserList);
const EMPTY_PAGE = { users: [], total: 0, totalPages: 1, currentPage: 1, perPage: 20, sort: null };

beforeEach(() => {
  vi.clearAllMocks();
});

async function renderPage(): Promise<void> {
  const tree = await PeopleUsersPage({
    params: Promise.resolve({ locale: 'en' }),
    searchParams: Promise.resolve({ page: '1', search: '', perPage: '20' }),
  });
  renderToStaticMarkup(tree);
}

it('does not query or serialize contests for user:list-only callers', async () => {
  vi.mocked(authorizeRoutePage).mockResolvedValue(new Set(['user:list']));
  vi.mocked(loadUsersPage).mockResolvedValue(EMPTY_PAGE);

  await renderPage();

  expect(loadContestOptions).not.toHaveBeenCalled();
  expect(mockUserList).toHaveBeenCalledTimes(1);
  const props = mockUserList.mock.calls[0]?.[0] as unknown as { contests: unknown[]; canReadContests: boolean };
  expect(props.contests).toEqual([]);
  expect(props.canReadContests).toBe(false);
  expect(JSON.stringify(props)).not.toContain('Contest A');
});

it('loads contest options for a caller who may read contests', async () => {
  vi.mocked(authorizeRoutePage).mockResolvedValue(new Set(['user:list', 'contest:read']));
  vi.mocked(loadUsersPage).mockResolvedValue(EMPTY_PAGE);
  vi.mocked(loadContestOptions).mockResolvedValue([{ id: 4, name: 'Autumn Open' }]);

  await renderPage();

  expect(loadContestOptions).toHaveBeenCalledTimes(1);
  const props = mockUserList.mock.calls[0]?.[0] as unknown as {
    contests: Array<{ id: number; name: string }>;
    canReadContests: boolean;
  };
  expect(props.contests).toEqual([{ id: 4, name: 'Autumn Open' }]);
  expect(props.canReadContests).toBe(true);
});
