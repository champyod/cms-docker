import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  loadRanking,
  loadRankingBoardContests,
  loadRankingDiagnostics,
  loadShownContestId,
} from '@/lib/api/server/ranking';
import { getRanking } from '@/lib/api/ranking';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'ranking-board-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-ranking-board', 'x-locale': 'en' }),
}));

const ENTRY = {
  participationId: 11,
  rank: 1,
  user: { id: 17, username: 'ada', first_name: 'Ada', last_name: 'Lovelace' },
  taskScores: { '5': 100 },
  totalScore: 100,
};

const TASK = { id: 5, name: 'sum', title: 'Sum', num: 1, score_precision: 2 };

const BOARD = { ranking: [ENTRY], tasks: [TASK] };

const DIAGNOSTICS_REACHABLE = {
  reachable: true,
  skippedOverrides: 0,
  skippedSubchanges: 2,
  hideCauses: {
    unknownTaskHides: 0,
    withheldTaskHides: 1,
    renamedTaskHides: 0,
    unmatchedTaskHides: 0,
  },
  subchangeCauses: { hiddenTaskSubchanges: 1, unknownTaskSubchanges: 1, orphanSubchanges: 0 },
};

const DIAGNOSTICS_UNREACHABLE = { reachable: false, reason: 'HTTP 503' };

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

describe('the ranking board API loaders', () => {
  it('loads one contest board with the contest query and forwarded cookie', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, ...BOARD }));

    expect(await loadRanking(3)).toEqual(BOARD);
    const [url, init] = fetchStub.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://cms-admin-api:8889/api/ranking?contestId=3');
    expect((init.headers as Record<string, string>).Cookie).toBe('session=ranking-board-cookie');
    expect((init.headers as Record<string, string>)['X-Request-Id']).toBe('req-ranking-board');
  });

  it('loads the board contests, the shown contest and the diagnostics', async () => {
    fetchStub
      .mockResolvedValueOnce(
        reply({ success: true, contests: [{ id: 3, name: 'Thailand Cup' }, { id: 4, name: 'Autumn Open' }] }),
      )
      .mockResolvedValueOnce(reply({ success: true, shownContestId: 4 }))
      .mockResolvedValueOnce(reply({ success: true, shownContestId: null }))
      .mockResolvedValueOnce(reply({ success: true, diagnostics: DIAGNOSTICS_REACHABLE }))
      .mockResolvedValueOnce(reply({ success: true, diagnostics: DIAGNOSTICS_UNREACHABLE }));

    expect(await loadRankingBoardContests()).toEqual([
      { id: 3, name: 'Thailand Cup' },
      { id: 4, name: 'Autumn Open' },
    ]);
    expect(fetchStub.mock.calls[0][0]).toBe('http://cms-admin-api:8889/api/ranking/board-contests');

    expect(await loadShownContestId()).toBe(4);
    expect(fetchStub.mock.calls[1][0]).toBe('http://cms-admin-api:8889/api/ranking/shown-contest');
    expect(await loadShownContestId()).toBeNull();

    expect(await loadRankingDiagnostics()).toEqual(DIAGNOSTICS_REACHABLE);
    expect(fetchStub.mock.calls[3][0]).toBe('http://cms-admin-api:8889/api/ranking/diagnostics');
    expect(await loadRankingDiagnostics()).toEqual(DIAGNOSTICS_UNREACHABLE);
  });

  it('throws loudly when the board payload breaks the contract', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, ranking: [{ ...ENTRY, rank: '1' }], tasks: [TASK] }));
    await expect(loadRanking(3)).rejects.toThrow(/did not match its contract/);
  });

  it('reads one contest board through the client call', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, ...BOARD }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await getRanking(3)).toEqual(BOARD);
    expect(fetchStub.mock.calls[0][0]).toBe('/api/ranking?contestId=3');
    await expect(getRanking(3)).rejects.toThrow('Forbidden');
  });
});
