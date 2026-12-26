import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadContestOptions } from '@/lib/api/server/contests';
import {
  loadUserEditData,
  loadUserHistory,
  loadUserProfile,
  loadUserSummary,
  loadUserTeams,
  loadUsersPage,
} from '@/lib/api/server/users';
import {
  batchUsers,
  bulkCreateUsers,
  createUser,
  deleteUser,
  getUserEditData,
  getUsers,
  listUserIds,
  revealUserPassword,
  updateUser,
} from '@/lib/api/users';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'user-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-user', 'x-locale': 'en' }),
}));

const USER_ROW = {
  id: 17,
  username: 'ada',
  first_name: 'Ada',
  last_name: 'Lovelace',
  email: 'ada@example.com',
  timezone: 'Asia/Bangkok',
  preferred_languages: ['en'],
  status: 'active',
  organization: 'MWIT',
  country: 'TH',
  _count: { participations: 2 },
  participations: [{ teams: { code: 'THA', name: 'Thailand' } }],
};

const SUMMARY = {
  id: 17,
  username: 'ada',
  firstName: 'Ada',
  lastName: 'Lovelace',
  status: 'active',
  organization: 'MWIT',
  country: 'TH',
  participationCount: 2,
  teamCodes: ['THA'],
};

const PROFILE = {
  id: 17,
  username: 'ada',
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'ada@example.com',
  timezone: 'Asia/Bangkok',
  preferredLanguages: ['en'],
  status: 'active',
  organization: 'MWIT',
  country: 'TH',
};

const MEMBERSHIP = {
  id: 1,
  contestId: 4,
  contestName: 'Autumn Open',
  teamId: 2,
  teamCode: 'THA',
  teamName: 'Thailand',
};

const HISTORY = {
  accountAccess: { lastLoginAt: null },
  participations: [],
  contests: [],
  teams: [],
  submissions: [],
  recentContestActivity: [],
};

const EDIT_USER = {
  id: 17,
  username: 'ada',
  first_name: 'Ada',
  last_name: 'Lovelace',
  email: 'ada@example.com',
  timezone: 'Asia/Bangkok',
  preferred_languages: ['en'],
};

let fetchStub: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchStub = vi.fn();
  vi.stubGlobal('fetch', fetchStub);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('the users API contracts and loaders', () => {
  it('loads the user list with the query and forwarded cookie', async () => {
    fetchStub.mockResolvedValue(
      reply({
        success: true,
        users: [USER_ROW],
        total: 1,
        totalPages: 1,
        currentPage: 2,
        perPage: 50,
        search: 'ada',
        sort: { key: 'name', direction: 'desc' },
      }),
    );

    expect(await loadUsersPage({ page: 2, perPage: 50, search: 'ada', sort: { key: 'name', direction: 'desc' } })).toEqual({
      users: [USER_ROW],
      total: 1,
      totalPages: 1,
      currentPage: 2,
      perPage: 50,
      sort: { key: 'name', direction: 'desc' },
    });
    const [url, init] = fetchStub.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://cms-admin-api:8889/api/users?page=2&perPage=50&search=ada&sort=name&dir=desc');
    expect((init.headers as Record<string, string>).Cookie).toBe('session=user-cookie');
    expect((init.headers as Record<string, string>)['X-Request-Id']).toBe('req-user');
  });

  it('loads the contest options for the list filter', async () => {
    fetchStub.mockResolvedValue(
      reply({
        success: true,
        contests: [
          {
            id: 4,
            name: 'Autumn Open',
            is_active: true,
            start: '2026-09-01T10:00:00.000Z',
            stop: '2026-09-02T10:00:00.000Z',
            timezone: 'Asia/Bangkok',
          },
        ],
        totalPages: 1,
      }),
    );

    expect(await loadContestOptions()).toEqual([{ id: 4, name: 'Autumn Open' }]);
    expect(fetchStub.mock.calls[0][0]).toBe('http://cms-admin-api:8889/api/contests?page=1&perPage=100');
  });

  const resources: Array<{
    resource: string;
    payload: Record<string, unknown>;
    load: () => Promise<unknown>;
  }> = [
    { resource: 'summary', payload: { ...SUMMARY }, load: () => loadUserSummary(17) },
    { resource: 'profile', payload: { ...PROFILE }, load: () => loadUserProfile(17) },
    { resource: 'teams', payload: { memberships: [MEMBERSHIP] }, load: () => loadUserTeams(17) },
    { resource: 'history', payload: { ...HISTORY }, load: () => loadUserHistory(17) },
    { resource: 'edit', payload: { ...EDIT_USER }, load: () => loadUserEditData(17) },
  ];

  it.each(resources)('loads the $resource endpoint and strips the envelope', async ({ resource, payload, load }) => {
    fetchStub.mockResolvedValue(reply({ success: true, ...payload }));

    const value = await load();
    expect(value).toEqual(resource === 'teams' ? [MEMBERSHIP] : payload);
    expect(fetchStub.mock.calls[0][0]).toBe(`http://cms-admin-api:8889/api/users/17/${resource}`);
  });

  it.each(resources)('returns null when the $resource read answers 404', async ({ load }) => {
    fetchStub.mockResolvedValue(reply({ success: false, error: 'Not found' }, 404));
    expect(await load()).toBeNull();
  });

  it('throws loudly when a user payload breaks the contract', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, ...SUMMARY, username: 7 }));
    await expect(loadUserSummary(17)).rejects.toThrow(/did not match its contract/);
  });

  it('reads the user list and ids on the client', async () => {
    fetchStub
      .mockResolvedValueOnce(
        reply({ success: true, users: [USER_ROW], total: 1, totalPages: 1, currentPage: 1, perPage: 20 }),
      )
      .mockResolvedValueOnce(reply({ success: true, ids: [17, 18] }));

    expect(await getUsers({ search: 'ada' })).toMatchObject({ users: [USER_ROW], totalPages: 1 });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/users?page=1&perPage=20&search=ada');

    expect(await listUserIds('ada')).toEqual([17, 18]);
    expect(fetchStub.mock.calls[1][0]).toBe('/api/users/ids?search=ada');
  });

  it('reads the edit data and reveals the password marker on the client', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, ...EDIT_USER }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Not found' }, 404))
      .mockResolvedValueOnce(reply({ success: true, kind: 'bcrypt' }))
      .mockResolvedValueOnce(reply({ success: true, kind: 'plaintext', value: 'hunter2' }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await getUserEditData(17)).toEqual(EDIT_USER);
    expect(fetchStub.mock.calls[0][0]).toBe('/api/users/17/edit');

    expect(await getUserEditData(17)).toBeNull();
    expect(await revealUserPassword(17)).toEqual({ success: true, kind: 'bcrypt' });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/users/17/password-reveal');
    expect((fetchStub.mock.calls[2][1] as RequestInit).method).toBe('POST');
    expect(await revealUserPassword(17)).toEqual({ success: true, kind: 'plaintext', value: 'hunter2' });
    expect(await revealUserPassword(17)).toEqual({ success: false, error: 'Forbidden' });
  });

  it('creates, updates and deletes users with the payload and refusal mapping', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, user: EDIT_USER }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Username already exists' }, 400))
      .mockResolvedValueOnce(reply({ success: true, user: EDIT_USER }))
      .mockResolvedValueOnce(reply({ success: true, message: 'User deleted successfully' }));

    expect(
      await createUser({ first_name: 'Ada', last_name: 'Lovelace', username: 'ada', passwordKind: 'bcrypt' }),
    ).toEqual({ success: true, user: EDIT_USER });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/users');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      first_name: 'Ada',
      last_name: 'Lovelace',
      username: 'ada',
      passwordKind: 'bcrypt',
    });

    expect(await createUser({ username: 'ada' })).toEqual({ success: false, error: 'Username already exists' });
    expect(await updateUser(17, { first_name: 'Augusta' })).toEqual({ success: true, user: EDIT_USER });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/users/17');
    expect((fetchStub.mock.calls[2][1] as RequestInit).method).toBe('PUT');

    expect(await deleteUser(17)).toEqual({ success: true });
    expect(fetchStub.mock.calls[3][0]).toBe('/api/users/17');
    expect((fetchStub.mock.calls[3][1] as RequestInit).method).toBe('DELETE');
  });

  it('drives the user batch and bulk create endpoints', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, addedCount: 2, removedCount: 0 }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403))
      .mockResolvedValueOnce(reply({ success: true, createdCount: 1, failedCount: 0, failed: [] }))
      .mockResolvedValueOnce(reply({ success: false, error: 'No rows provided' }, 400));

    expect(
      await batchUsers({ action: 'contest', mode: 'add', contestId: 4, userIds: [17, 18] }),
    ).toEqual({ success: true, addedCount: 2, removedCount: 0 });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/users/batch');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      action: 'contest',
      mode: 'add',
      contestId: 4,
      userIds: [17, 18],
    });
    expect(await batchUsers({ action: 'export-current', userIds: [17] })).toEqual({
      success: false,
      error: 'Forbidden',
    });

    expect(
      await bulkCreateUsers({
        rows: [{ rowIndex: 1, first_name: 'Ada', last_name: 'Lovelace', username: 'ada', password: 'pw' }],
        contestId: 4,
        passwordKind: 'plaintext',
      }),
    ).toEqual({ success: true, createdCount: 1, failedCount: 0, failed: [] });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/users/bulk');
    expect(await bulkCreateUsers({ rows: [] })).toEqual({ success: false, error: 'No rows provided' });
  });
});
