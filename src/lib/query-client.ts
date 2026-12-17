import { QueryClient } from '@tanstack/react-query';

/** Creates a fresh QueryClient with shared defaults (must stay per-request on the server). */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60 * 1000,
        retry: 1,
      },
    },
  });
}
