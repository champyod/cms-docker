import { QueryClient } from '@tanstack/react-query';

/**
 * The panel's one query cache.
 *
 * Why the defaults are conservative: live surfaces are updated by the SSE hub pushing
 * `setQueryData`, so a refetch storm on window focus would only duplicate frames the stream
 * already delivered. A failed read retries once, and a mutation never retries on its own.
 */
export function createPanelQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: false,
        retry: 1,
      },
      mutations: {
        retry: 0,
      },
    },
  });
}
