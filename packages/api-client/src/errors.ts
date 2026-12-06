/**
 * What a Treaty call resolves to, shaped so `unwrap` infers the route's
 * `data`. Treaty never rejects: an HTTP error is `error`, and so is what its
 * fetcher throws (a 503 with no `response`, the cause in `error.value`).
 */
export type ApiResult<T> = {
  data: T | null;
  error: { status: unknown; value: unknown } | null;
  response?: Response;
};

/** The `Retry-After` of a 429, in milliseconds, when it is whole seconds. */
export function retryAfterMsOf(response: Response): number | undefined {
  const header = response.headers.get("retry-after");
  return header !== null && /^\d+$/.test(header)
    ? Number(header) * 1000
    : undefined;
}

function codeOf(body: unknown): string | undefined {
  return typeof body === "object" &&
    body !== null &&
    "error" in body &&
    typeof body.error === "string"
    ? body.error
    : undefined;
}

/**
 * A call to the API that didn't answer its data. With a response, `status`
 * is its status and `code` the `error` of its body (the codes a route
 * declares; a proxy's 502 carries none). Without one (the API unreachable,
 * the session refused, the request aborted), `status` is undefined and what
 * failed is in `cause`: an `ApiSessionError` when the session couldn't be
 * opened.
 */
export class ApiError extends Error {
  readonly status: number | undefined;
  readonly code: string | undefined;
  /** The response's body, as untrusted as any. */
  readonly body: unknown;
  readonly retryAfterMs: number | undefined;
  readonly response: Response | undefined;

  constructor(
    message: string,
    {
      response,
      body,
      cause,
    }: { response?: Response; body?: unknown; cause?: unknown } = {},
  ) {
    super(message, { cause });
    this.name = "ApiError";
    this.response = response;
    this.status = response?.status;
    this.body = body;
    this.code = response ? codeOf(body) : undefined;
    this.retryAfterMs = response ? retryAfterMsOf(response) : undefined;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/**
 * The data of a Treaty call, or an `ApiError`. Use it as `.then(unwrap)`.
 * Every route answers a body: a `null` one is an error too. The data is only
 * as typed as the route says: parse it when the API's answer isn't trusted
 * or needs branded types.
 */
export function unwrap<T>({ data, error, response }: ApiResult<T>): T {
  if (error === null && data !== null) return data;
  if (!response) {
    throw new ApiError("The API didn't answer", { cause: error?.value });
  }
  throw new ApiError(`The API answered ${response.status}`, {
    response,
    body: error?.value,
  });
}
