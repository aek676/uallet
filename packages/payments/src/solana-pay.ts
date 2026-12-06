/**
 * Solana Pay charge links: the payment link shown as a QR code.
 *
 * `solana:<link>`, where `link` is a URL-encoded URL to the API:
 *
 *   `solana:https%3A%2F%2Fapi.example%2Fpay%2F<reference>`
 *
 * The link names only a stored charge's reference: the API serves the charge
 * (recipient, amount, token, label, message) over `GET`, so nothing else
 * travels in it. The wallet sends `POST <link> { account }` and gets back the
 * transaction to sign.
 *
 * The link must be HTTPS, as the spec requires: a link is only valid if it
 * points to the endpoint, and the root `.env.schema` derives the endpoint
 * (`VITE_PAYMENT_REQUEST_URL`) from `API_PUBLIC_URL`, which only allows HTTPS,
 * or plain HTTP to `localhost` for development.
 *
 * Unlike the spec, our wallet doesn't send the `POST` to the link's own URL:
 * it pays only links to one endpoint, and sends the charge's reference to its
 * own API. The endpoint and the API must be the same server: the root
 * `.env.schema` derives both from `API_PUBLIC_URL`.
 *
 * Spec: https://solana.com/docs/tools/solana-pay/specification/version1#specification-transaction-request
 */
import { type Address, isAddress } from "@solana/kit";

import type { Token } from "./config";

const PROTOCOL = "solana:";

/**
 * A charge as it's paid and validated: what `buildPaymentTransaction`,
 * `validatePayment` and `findTransferRequestProblem` need.
 */
export interface TransferRequest {
  /** Merchant wallet that receives the tokens. */
  recipient: Address;
  /** Amount in base units of `splToken`. Always greater than zero. */
  amount: bigint;
  /**
   * Mint of the token to transfer. Works for both Token programs: the payment
   * carries the mint, the program comes from the token config
   * (`PAYMENT_TOKEN.programAddress`).
   */
  splToken: Address;
  /** Read-only accounts added to the transaction to find it later. */
  reference: Address[];
  /** Merchant name, e.g. "Cafetería Central". */
  label?: string;
  /** Purchase description, e.g. "Café con leche". */
  message?: string;
}

export class TransferRequestError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "TransferRequestError";
  }
}

function parseAddress(value: string, field: string): Address {
  if (!isAddress(value)) {
    throw new TransferRequestError(`Invalid ${field} address: "${value}"`);
  }
  return value;
}

function parseEndpoint(endpoint: string): URL {
  const url = new URL(endpoint);
  if (url.search !== "" || url.hash !== "") {
    throw new TypeError(
      `The payment endpoint can't have a query or a hash: "${endpoint}"`,
    );
  }
  return url;
}

/**
 * A link to a stored charge: `solana:<endpoint>/<reference>`, the endpoint
 * URL-encoded as the spec requires. Nothing else travels in it: the API
 * serves the charge.
 */
export function encodeChargeLink(endpoint: string, reference: Address): string {
  const address = parseAddress(reference, "reference");
  const url = parseEndpoint(endpoint);
  url.pathname = `${url.pathname}/${address}`;
  return `${PROTOCOL}${encodeURIComponent(url.href)}`;
}

/** The URL inside a `solana:` link, decoded: where the charge lives. */
function parseRequestUrl(link: string): URL {
  let url: URL;
  try {
    url = new URL(link);
  } catch (error) {
    throw new TransferRequestError("Not a valid URL", { cause: error });
  }
  if (url.protocol !== PROTOCOL) {
    throw new TransferRequestError(`Not a Solana Pay link: "${url.protocol}"`);
  }
  if (url.search !== "" || url.hash !== "") {
    throw new TransferRequestError(`Not a link to a charge: "${link}"`);
  }

  try {
    return new URL(decodeURIComponent(url.pathname));
  } catch (error) {
    throw new TransferRequestError("Not a link to a charge", {
      cause: error,
    });
  }
}

/**
 * The stored charge's reference in a charge link. The link can't carry
 * anything else, so a query or a hash is refused.
 */
export function parseChargeLink(link: string, endpoint: string): Address {
  const request = parseRequestUrl(link);
  const expected = parseEndpoint(endpoint);
  const prefix = `${expected.pathname}/`;
  if (
    request.origin !== expected.origin ||
    !request.pathname.startsWith(prefix)
  ) {
    throw new TransferRequestError(
      `Not a charge link to the payment endpoint: "${request.origin}${request.pathname}"`,
    );
  }
  if (request.search !== "" || request.hash !== "") {
    throw new TransferRequestError(
      `A charge link carries only the reference: "${link}"`,
    );
  }

  return parseAddress(request.pathname.slice(prefix.length), "reference");
}

export type TransferRequestProblem =
  | "wrong-token"
  | "no-reference"
  | "self-payment";

export function findTransferRequestProblem(
  request: TransferRequest,
  { payer, token }: { payer: Address; token: Pick<Token, "mint"> },
): TransferRequestProblem | null {
  if (request.splToken !== token.mint) return "wrong-token";
  if (request.reference.length === 0) return "no-reference";
  if (request.recipient === payer) return "self-payment";
  return null;
}
