import { describe, expect, it, vi } from 'vitest';

import en from '@/dictionaries/en.json';
import { findElement } from './helpers/findElement';

vi.mock('@/i18n', () => ({ getDictionary: async () => en }));
vi.mock('@/lib/navigation/page-authorization', () => ({
  authorizeRoutePage: async () => new Set(['ranking:list', 'ranking:update']),
  getRoutePermissions: async () => new Set(['ranking:list', 'ranking:update']),
}));
vi.mock('@/lib/api/server/ranking', () => ({
  loadRanking: vi.fn(async () => ({
    ranking: [
      {
        participationId: 11,
        rank: 1,
        user: { id: 17, username: 'ada', first_name: 'Ada', last_name: 'Lovelace' },
        taskScores: { '5': 100 },
        totalScore: 100,
      },
    ],
    tasks: [{ id: 5, name: 'sum', title: 'Sum', num: 1, score_precision: 2 }],
  })),
  loadRankingAppearance: vi.fn(async () => ({
    title: 'Autumn Open',
    subtitle: '2026',
    organisation: 'MWIT',
    displayName: 'Autumn',
    accessMode: 'public',
    showIdColumn: false,
    anonymous: false,
    footerText: '',
    creditsText: '',
    credits: '',
    theme: '',
    scoreFormat: '',
    perspectives: '',
  })),
  loadRankingBoardContests: vi.fn(async () => [
    { id: 3, name: 'Thailand Cup' },
    { id: 4, name: 'Autumn Open' },
  ]),
  loadRankingDiagnostics: vi.fn(async () => ({
    reachable: true,
    skippedOverrides: 0,
    skippedSubchanges: 0,
    hideCauses: null,
    subchangeCauses: null,
  })),
  loadShownContestId: vi.fn(async () => 4),
}));
vi.mock('@/components/ranking/RankingBoardSurface', () => ({ RankingBoardSurface: () => null }));
vi.mock('@/components/ranking/RankingDiagnosticsCard', () => ({ RankingDiagnosticsCard: () => null }));
vi.mock('@/components/ranking/RankingLogoCard', () => ({ RankingLogoCard: () => null }));

import RankingBoardPage from '@/app/[locale]/(authenticated)/ranking/page';
import { RankingBoardSurface } from '@/components/ranking/RankingBoardSurface';
import { RankingDiagnosticsCard } from '@/components/ranking/RankingDiagnosticsCard';
import { RankingLogoCard } from '@/components/ranking/RankingLogoCard';
import { loadRanking, loadShownContestId } from '@/lib/api/server/ranking';

describe('the ranking board page over the API', () => {
  it('loads the selected contest board, appearance, diagnostics and shown contest', async () => {
    const tree = await RankingBoardPage({
      params: Promise.resolve({ locale: 'en' }),
      searchParams: Promise.resolve({ contest: '3' }),
    });

    expect(loadRanking).toHaveBeenCalledWith(3);
    expect(loadShownContestId).toHaveBeenCalled();

    const surface = findElement(tree, RankingBoardSurface);
    expect(surface?.props.graphTitle).toBe('Score Progress Overview (First Board Page)');
    const board = surface?.props.ranking as { ranking: unknown[]; tasks: unknown[] };
    expect(board.ranking).toHaveLength(1);
    expect(board.tasks).toHaveLength(1);

    const diagnostics = findElement(tree, RankingDiagnosticsCard);
    expect((diagnostics?.props.diagnostics as { reachable: boolean }).reachable).toBe(true);

    const logo = findElement(tree, RankingLogoCard);
    expect(logo?.props.canManage).toBe(true);
  });

  it('falls back to the first contest when the requested id is unknown', async () => {
    const tree = await RankingBoardPage({
      params: Promise.resolve({ locale: 'en' }),
      searchParams: Promise.resolve({ contest: '999' }),
    });

    expect(loadRanking).toHaveBeenCalledWith(3);
    expect(findElement(tree, RankingLogoCard)).not.toBeNull();
  });
});
