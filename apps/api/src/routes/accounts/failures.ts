import { rpcErrorCode } from "#/lib/solana-rpc";

/**
 * What an unexpected failure becomes: only the operation and the error's code
 * or name. The original (pg's, the RPC's, Swig's) isn't kept, not even as
 * `cause`: it carries parameters and addresses, and the request log prints the
 * error of a 500.
 */
export class StudentWalletError extends Error {
  override name = "StudentWalletError";
  readonly operation: string;
  // Not `code`: Elysia reads that one.
  readonly errorCode: string | number | undefined;

  constructor(operation: string, errorCode: string | number | undefined) {
    super(`Student wallet: ${operation} failed (${errorCode ?? "unknown"})`);
    this.operation = operation;
    this.errorCode = errorCode;
  }
}

export async function attempt<T>(
  operation: string,
  call: () => T | Promise<T>,
): Promise<T> {
  try {
    return await call();
  } catch (error) {
    throw new StudentWalletError(operation, rpcErrorCode(error));
  }
}
