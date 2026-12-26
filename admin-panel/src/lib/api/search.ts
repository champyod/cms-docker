import { searchResponseSchema, type SearchResult } from '@/lib/api/contracts';
import { callApi } from '@/lib/api/endpoint';

export async function searchAll(query: string): Promise<SearchResult> {
  const outcome = await callApi('/api/search', {
    schema: searchResponseSchema,
    query: { q: query },
  });
  if (!outcome.ok) throw new Error(outcome.error);
  const { success: _success, ...results } = outcome.value;
  return results;
}
