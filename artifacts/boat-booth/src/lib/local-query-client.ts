import { QueryClient } from "@tanstack/react-query";

/** All booth queries and mutations use local memory/Canvas, not HTTP APIs. */
export function createLocalQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { networkMode: "always" },
      mutations: { networkMode: "always", retry: false },
    },
  });
}
