'use client';

import {
  isServer,
  type QueryClient,
  QueryClientProvider as ReactQueryClientProvider,
} from '@tanstack/react-query';

import { createQueryClient } from '@/lib/query-client';

let browserQueryClient: QueryClient | undefined;

function getQueryClient() {
  if (isServer) {
    return createQueryClient();
  } else {
    browserQueryClient ??= createQueryClient();

    return browserQueryClient;
  }
}

export function QueryClientProvider({
  children,
}: Readonly<React.PropsWithChildren>) {
  const queryClient = getQueryClient();

  return (
    <ReactQueryClientProvider client={queryClient}>
      {children}
    </ReactQueryClientProvider>
  );
}
