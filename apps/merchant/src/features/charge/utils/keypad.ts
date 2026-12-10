export const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0] as const;

export type KeypadKey = `${(typeof DIGITS)[number]}` | "separator" | "delete";

const MAX_DECIMALS = 2;
const MAX_WHOLE_DIGITS = 6;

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

export function fitsDecimals(amount: string): boolean {
  const [, decimals = ""] = amount.trim().split(/[.,]/);
  return decimals.length <= MAX_DECIMALS;
}
