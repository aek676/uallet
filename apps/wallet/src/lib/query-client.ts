import type {
  DefaultOptions,
  QueryClient,
  UseMutationOptions,
} from "@tanstack/react-query";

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

/** The student's session with the passkey wallet: the login gate watches it. */
export const STUDENT_SESSION_KEY = ["student-session"] as const;

/**
 * Forgets what was read for the account that logged out. Not the student's
 * session, which `logout` left logged out: removed, the gate would stay on
 * what it showed before.
 */
export function clearAccountCache(queryClient: QueryClient) {
  queryClient.removeQueries({
    predicate: ({ queryKey }) => queryKey[0] !== STUDENT_SESSION_KEY[0],
  });
  queryClient.getMutationCache().clear();
}
