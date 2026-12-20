/**
 * An account's number: a random UUID, lowercase, never a sequence (accounts
 * would line up with the order their wallets were created on-chain).
 */
export type AccountNumber = string & { readonly __brand: "AccountNumber" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isAccountNumber(value: string): value is AccountNumber {
  return UUID.test(value);
}

export function newAccountNumber(): AccountNumber {
  const number = crypto.randomUUID();
  if (!isAccountNumber(number)) {
    throw new Error(`randomUUID gave ${number}`);
  }
  return number;
}
