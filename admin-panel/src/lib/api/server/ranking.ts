import { rankingAppearanceResponseSchema } from '@/lib/api/contracts';
import { serverApiRequest } from '@/lib/api/serverApiRequest';

export async function loadRankingAppearance() {
  const body = await serverApiRequest('/api/ranking/appearance', {
    schema: rankingAppearanceResponseSchema,
  });
  const { success: _success, ...appearance } = body;
  return appearance;
}
