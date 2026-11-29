/**
 * Runs `calls` one after another, each once the previous one has answered,
 * for tests where the order matters (a rate limit counts calls in order).
 */
export function inOrder<T>(calls: (() => Promise<T>)[]): Promise<T[]> {
  return calls.reduce<Promise<T[]>>(
    async (previous, call) => [...(await previous), await call()],
    Promise.resolve([]),
  );
}

/** `call`, `times` times, for `inOrder`. */
export function repeat<T>(times: number, call: () => Promise<T>) {
  return Array.from({ length: times }, () => call);
}
