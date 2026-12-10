type Digit = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

/** A key of the amount keypad: a digit, the decimal separator or delete. */
export type KeypadKey = `${Digit}` | "separator" | "delete";

const MAX_DECIMALS = 2;
// €999,999 is far above any charge: the form still says why it's too large.
const MAX_WHOLE_DIGITS = 6;

/**
 * The amount after pressing a key, as the shop assistant would type it: one
 * `separator` (the language's, `,` or `.`), at most 2 decimals and no
 * leading zeros. Either separator, and spaces around the amount, may
 * already be in `amount`: it can also be typed with a keyboard.
 */
export function pressKey(
  rawAmount: string,
  key: KeypadKey,
  separator: string,
): string {
  const amount = rawAmount.trim();
  if (key === "delete") return amount.slice(0, -1);

  const [whole = "", decimals] = amount.split(/[.,]/);
  if (key === "separator") {
    return decimals === undefined ? `${whole || "0"}${separator}` : amount;
  }
  if (decimals !== undefined) {
    return decimals.length < MAX_DECIMALS ? amount + key : amount;
  }
  if (whole === "0") return key;
  return whole.length < MAX_WHOLE_DIGITS ? amount + key : amount;
}
