import {
  appearanceFieldsSchema,
  rankingImpactResponseSchema,
  rankingBoardResponseSchema,
  rankingOverrideBatchRequestSchema,
  rankingOverrideBatchResponseSchema,
  rankingOverrideEndRequestSchema,
  rankingOverrideEndResponseSchema,
  rankingOverrideInputSchema,
  rankingAppearanceSaveResponseSchema,
  rankingCreditsSaveRequestSchema,
  rankingCreditsSaveResponseSchema,
  rankingTargetSearchResponseSchema,
  rankingWriteResponseSchema,
  shownTargetCreateSchema,
  shownTargetEndSchema,
  type AppearanceFields,
  type RankingImpact,
  type RankingOverrideInput,
  type RankingAppearance,
  type RankingBoard,
  type RankingTargetMatch,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage } from '@/lib/api/endpoint';

export async function updateRankingAppearance(
  fields: AppearanceFields,
): Promise<{ success: true; appearance: RankingAppearance } | { success: false; error: string }> {
  const parsed = appearanceFieldsSchema.safeParse(fields);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/ranking/appearance', {
    method: 'PUT',
    body: parsed.data,
    schema: rankingAppearanceSaveResponseSchema,
  });
  return outcome.ok
    ? { success: true, appearance: outcome.value.appearance }
    : { success: false, error: outcome.error };
}

export async function saveRankingCredits(
  credits: string,
): Promise<{ success: boolean; error?: string }> {
  const parsed = rankingCreditsSaveRequestSchema.safeParse({ credits });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/ranking/credits/save', {
    method: 'POST',
    body: parsed.data,
    schema: rankingCreditsSaveResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function getRanking(contestId: number): Promise<RankingBoard> {
  const outcome = await callApi('/api/ranking', {
    schema: rankingBoardResponseSchema,
    query: { contestId },
  });
  if (!outcome.ok) throw new Error(outcome.error);
  const { success: _success, ...board } = outcome.value;
  return board;
}

export async function showRankingTarget(input: {
  kind: string;
  targetKey: string;
  reason: string;
}): Promise<void> {
  const parsed = shownTargetCreateSchema.safeParse(input);
  if (!parsed.success) throw new Error(firstIssueMessage(parsed.error));
  const outcome = await callApi('/api/ranking/targets', {
    method: 'POST',
    body: parsed.data,
    schema: rankingWriteResponseSchema,
  });
  if (!outcome.ok) throw new Error(outcome.error);
}

export async function endRankingTarget(id: string, reason: string): Promise<void> {
  const parsed = shownTargetEndSchema.safeParse({ reason });
  if (!parsed.success) throw new Error(firstIssueMessage(parsed.error));
  const outcome = await callApi(`/api/ranking/targets/${encodeURIComponent(id)}/end`, {
    method: 'POST',
    body: parsed.data,
    schema: rankingWriteResponseSchema,
  });
  if (!outcome.ok) throw new Error(outcome.error);
}

export async function searchRankingTargets(
  kind: string,
  query: string,
  contestId: number | null,
): Promise<RankingTargetMatch[]> {
  const outcome = await callApi('/api/ranking/targets/search', {
    schema: rankingTargetSearchResponseSchema,
    query: { kind, q: query, contestId: contestId ?? undefined },
  });
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.value.matches;
}

export async function getRankingImpact(
  contestId: number,
  targetKind: string,
  targetKey: string,
): Promise<RankingImpact> {
  const outcome = await callApi('/api/ranking/impact', {
    schema: rankingImpactResponseSchema,
    query: { contestId, targetKind, targetKey },
  });
  if (!outcome.ok) throw new Error(outcome.error);
  const { success: _success, ...impact } = outcome.value;
  return impact;
}

export async function saveRankingOverride(input: RankingOverrideInput): Promise<void> {
  const parsed = rankingOverrideInputSchema.safeParse(input);
  if (!parsed.success) throw new Error(firstIssueMessage(parsed.error));
  const outcome = await callApi('/api/ranking/overrides', {
    method: 'POST',
    body: parsed.data,
    schema: rankingWriteResponseSchema,
  });
  if (!outcome.ok) throw new Error(outcome.error);
}

export async function saveRankingOverrides(
  inputs: readonly RankingOverrideInput[],
): Promise<number> {
  const parsed = rankingOverrideBatchRequestSchema.safeParse({ overrides: inputs });
  if (!parsed.success) throw new Error(firstIssueMessage(parsed.error));
  const outcome = await callApi('/api/ranking/overrides/batch', {
    method: 'POST',
    body: parsed.data,
    schema: rankingOverrideBatchResponseSchema,
  });
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.value.filed;
}

export async function endRankingOverrides(
  ids: readonly number[],
  reason: string,
): Promise<number> {
  const parsed = rankingOverrideEndRequestSchema.safeParse({ ids, reason });
  if (!parsed.success) throw new Error(firstIssueMessage(parsed.error));
  const outcome = await callApi('/api/ranking/overrides/end', {
    method: 'POST',
    body: parsed.data,
    schema: rankingOverrideEndResponseSchema,
  });
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.value.ended;
}
