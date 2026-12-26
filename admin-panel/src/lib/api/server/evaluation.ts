import { laneBoardResponseSchema } from '@/lib/api/contracts';
import { serverApiRequest } from '@/lib/api/serverApiRequest';

export async function loadEvaluationLaneBoard() {
  const body = await serverApiRequest('/api/evaluation/lanes', {
    schema: laneBoardResponseSchema,
  });
  const { success: _success, ...board } = body;
  return board;
}
