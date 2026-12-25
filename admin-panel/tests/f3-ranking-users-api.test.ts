import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  loadRankingHides,
  loadRankingOverrideOptions,
  loadRankingOverrides,
  loadRankingShards,
  loadRankingShownTargets,
  loadRankingUserDetail,
} from '@/lib/api/server/ranking';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'ranking-users-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-ranking-users', 'x-locale': 'en' }),
}));

const TARGET = {
  id: '7',
  kind: 'contest',
  key: '3',
  reason: 'Autumn Open',
  createdBy: 1,
  createdByName: 'root',
  createdAt: '2026-09-01T10:00:00.000Z',
};

const SHARD = { shard: 0, contestId: 3, contestName: 'Thailand Cup' };

const OVERRIDE = {
  id: '12',
  contestId: 3,
  targetKind: 'user',
  targetKey: 'ada',
  action: 'hide',
  value: '1',
  reason: 'Duplicate',
  createdAt: '2026-09-02T10:00:00.000Z',
  createdBy: 1,
  createdByName: 'root',
};

const OPTIONS = {
  contests: [{ id: 3, name: 'Thailand Cup' }],
  userKeys: [{ key: 'ada', label: 'Ada Lovelace' }],
  teamKeys: ['Alpha'],
  contestKeys: [{ key: 'c3', label: '#3' }],
  taskKeys: [{ key: 'c3/sum', label: 'Sum' }],
};

const DETAIL = {
  entry: {
    participationId: 11,
    contestId: 3,
    userId: 9,
    username: 'ada',
    displayName: 'Ada Lovelace',
    teamName: 'Alpha',
    hidden: false,
    taskScores: { '5': 80 },
    totalScore: 80,
    rank: 1,
  },
  tasks: [{ id: 5, name: 'sum', title: 'Sum', scorePrecision: 2 }],
};

const HIDE = {
  id: 'user:ada',
  targetKind: 'user',
  targetKey: 'ada',
  label: 'Ada Lovelace',
  sources: [
    { source: 'override', reason: 'Duplicate', createdBy: 1, createdByName: 'root' },
    { source: 'participation' },
  ],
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

describe('the ranking config, override and user detail loaders', () => {
  it('loads the shown targets and shards with the forwarded cookie', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, targets: [TARGET], shownContestIds: [3] }))
      .mockResolvedValueOnce(reply({ success: true, shards: [SHARD] }));

    expect(await loadRankingShownTargets()).toEqual({ targets: [TARGET], shownContestIds: [3] });
    const [url, init] = fetchStub.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://cms-admin-api:8889/api/ranking/targets');
    expect((init.headers as Record<string, string>).Cookie).toBe('session=ranking-users-cookie');
    expect((init.headers as Record<string, string>)['X-Request-Id']).toBe('req-ranking-users');

    expect(await loadRankingShards()).toEqual([SHARD]);
    expect(fetchStub.mock.calls[1][0]).toBe('http://cms-admin-api:8889/api/ranking/shards');
  });

  it('loads the overrides with and without a contest filter', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, overrides: [OVERRIDE] }))
      .mockResolvedValueOnce(reply({ success: true, overrides: [OVERRIDE] }));

    expect(await loadRankingOverrides()).toEqual([OVERRIDE]);
    expect(fetchStub.mock.calls[0][0]).toBe('http://cms-admin-api:8889/api/ranking/overrides');

    expect(await loadRankingOverrides(3)).toEqual([OVERRIDE]);
    expect(fetchStub.mock.calls[1][0]).toBe('http://cms-admin-api:8889/api/ranking/overrides?contestId=3');
  });

  it('loads the override options and the board hides', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, ...OPTIONS }))
      .mockResolvedValueOnce(reply({ success: true, hides: [HIDE] }));

    expect(await loadRankingOverrideOptions()).toEqual(OPTIONS);
    expect(fetchStub.mock.calls[0][0]).toBe('http://cms-admin-api:8889/api/ranking/override-options');

    expect(await loadRankingHides(3)).toEqual([HIDE]);
    expect(fetchStub.mock.calls[1][0]).toBe('http://cms-admin-api:8889/api/ranking/hides?contestId=3');
  });

  it('loads a ranking user detail by key and maps a 404 to null', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, ...DETAIL }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Not found' }, 404))
      .mockResolvedValueOnce(reply({ success: true, ...DETAIL }));

    expect(await loadRankingUserDetail('ada')).toEqual(DETAIL);
    expect(fetchStub.mock.calls[0][0]).toBe('http://cms-admin-api:8889/api/ranking/users/ada');

    expect(await loadRankingUserDetail('missing')).toBeNull();
    expect(await loadRankingUserDetail('a b')).toEqual(DETAIL);
    expect(fetchStub.mock.calls[2][0]).toBe('http://cms-admin-api:8889/api/ranking/users/a%20b');
  });

  it('throws loudly when a ranking payload breaks the contract', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, shards: [{ ...SHARD, shard: '0' }] }));
    await expect(loadRankingShards()).rejects.toThrow(/did not match its contract/);
  });
});
