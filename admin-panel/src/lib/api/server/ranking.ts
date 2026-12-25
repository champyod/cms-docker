import {
  rankingAppearanceResponseSchema,
  rankingBoardContestsResponseSchema,
  rankingBoardResponseSchema,
  rankingDiagnosticsResponseSchema,
  shownContestResponseSchema,
} from '@/lib/api/contracts';
import { serverApiRequest } from '@/lib/api/serverApiRequest';

export async function loadRankingAppearance() {
  const body = await serverApiRequest('/api/ranking/appearance', {
    schema: rankingAppearanceResponseSchema,
  });
  const { success: _success, ...appearance } = body;
  return appearance;
}

export async function loadRanking(contestId: number) {
  const body = await serverApiRequest('/api/ranking', {
    schema: rankingBoardResponseSchema,
    query: { contestId },
  });
  const { success: _success, ...board } = body;
  return board;
}

export async function loadRankingBoardContests() {
  const body = await serverApiRequest('/api/ranking/board-contests', {
    schema: rankingBoardContestsResponseSchema,
  });
  return body.contests;
}

export async function loadShownContestId() {
  const body = await serverApiRequest('/api/ranking/shown-contest', {
    schema: shownContestResponseSchema,
  });
  return body.shownContestId;
}

export async function loadRankingDiagnostics() {
  const body = await serverApiRequest('/api/ranking/diagnostics', {
    schema: rankingDiagnosticsResponseSchema,
  });
  return body.diagnostics;
}
