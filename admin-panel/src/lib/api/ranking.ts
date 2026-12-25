import {
  appearanceFieldsSchema,
  rankingAppearanceSaveResponseSchema,
  rankingCreditsSaveRequestSchema,
  rankingCreditsSaveResponseSchema,
  type AppearanceFields,
  type RankingAppearance,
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
