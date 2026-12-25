import {
  rankingAppearanceResponseSchema,
  rankingBoardContestsResponseSchema,
  rankingBoardResponseSchema,
  rankingDiagnosticsResponseSchema,
  rankingHidesResponseSchema,
  rankingOverrideOptionsResponseSchema,
  rankingOverridesResponseSchema,
  rankingShardsResponseSchema,
  rankingUserDetailResponseSchema,
  shownContestResponseSchema,
  shownTargetsResponseSchema,
} from '@/lib/api/contracts';
import { ServerApiError } from '@/lib/api/serverApiFetch';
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

export async function loadRankingShownTargets() {
  const body = await serverApiRequest('/api/ranking/targets', {
    schema: shownTargetsResponseSchema,
  });
  return { targets: body.targets, shownContestIds: body.shownContestIds };
}

export async function loadRankingShards() {
  const body = await serverApiRequest('/api/ranking/shards', {
    schema: rankingShardsResponseSchema,
  });
  return body.shards;
}

export async function loadRankingOverrides(contestId?: number) {
  const body = await serverApiRequest('/api/ranking/overrides', {
    schema: rankingOverridesResponseSchema,
    query: { contestId },
  });
  return body.overrides;
}

export async function loadRankingOverrideOptions() {
  const body = await serverApiRequest('/api/ranking/override-options', {
    schema: rankingOverrideOptionsResponseSchema,
  });
  const { success: _success, ...options } = body;
  return options;
}

export async function loadRankingUserDetail(key: string) {
  try {
    const body = await serverApiRequest(`/api/ranking/users/${encodeURIComponent(key)}`, {
      schema: rankingUserDetailResponseSchema,
    });
    const { success: _success, ...detail } = body;
    return detail;
  } catch (error) {
    if (error instanceof ServerApiError && error.status === 404) return null;
    throw error;
  }
}

export async function loadRankingHides(contestId: number) {
  const body = await serverApiRequest('/api/ranking/hides', {
    schema: rankingHidesResponseSchema,
    query: { contestId },
  });
  return body.hides;
}
