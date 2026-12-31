import { rpcErrorCode } from "#/lib/solana-rpc";

export type RpcUnavailable = {
  ok: false;
  error: "rpc_unavailable";
  operation: string;
  code: string | number | undefined;
};

/** A read of the chain: its failure is expected, so it's an answer. */
export async function readChain<T>(
  operation: string,
  call: () => Promise<T>,
): Promise<{ ok: true; value: T } | RpcUnavailable> {
  try {
    return { ok: true, value: await call() };
  } catch (error) {
    return {
      ok: false,
      error: "rpc_unavailable",
      operation,
      code: rpcErrorCode(error),
    };
  }
}
