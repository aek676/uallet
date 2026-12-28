import { getBase64Decoder, getBase64Encoder } from "@solana/kit";
import type { ReadonlyUint8Array } from "@solana/kit";

/** Without padding, as the API takes bytes. */
export function toBase64Url(bytes: ReadonlyUint8Array): string {
  return getBase64Decoder()
    .decode(bytes)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

/** Only for text that matches `BASE64_URL`. */
export function fromBase64Url(text: string): ReadonlyUint8Array {
  const base64 = text.replaceAll("-", "+").replaceAll("_", "/");
  return getBase64Encoder().encode(
    base64.padEnd(Math.ceil(base64.length / 4) * 4, "="),
  );
}

export const BASE64_URL = /^[A-Za-z0-9_-]+$/;
