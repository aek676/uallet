import type { DefaultOptions, UseMutationOptions } from "@tanstack/react-query";

export const queryConfig = {
  queries: {
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  },
} satisfies DefaultOptions;

/** What a mutation's hook takes from its caller, such as `onSuccess`. */
export type MutationConfig<
  MutationFn extends (variables: never) => Promise<unknown>,
> = Omit<
  UseMutationOptions<
    Awaited<ReturnType<MutationFn>>,
    Error,
    Parameters<MutationFn>[0]
  >,
  "mutationFn"
>;
