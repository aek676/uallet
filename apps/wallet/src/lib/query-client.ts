import { DefaultOptions } from "@tanstack/react-query";

export const queryConfig = {
  queries: {
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  },
} satisfies DefaultOptions;
