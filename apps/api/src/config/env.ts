import { base64url } from "jose";
import { ENV } from "varlock/env";

function parseKeypair(json: string): Uint8Array {
  const bytes: unknown = JSON.parse(json);
  if (!Array.isArray(bytes)) {
    throw new TypeError("FEE_PAYER_KEYPAIR isn't a JSON array");
  }
  return Uint8Array.from(bytes);
}

const config = {
  port: ENV.API_PORT,
  logLevel: ENV.LOG_LEVEL,
  sessionKey: base64url.decode(ENV.API_SESSION_KEY),
  web3Auth: {
    clientId: ENV.WEB3AUTH_CLIENT_ID,
    jwksUrl: ENV.WEB3AUTH_JWKS_URL,
    issuer: ENV.WEB3AUTH_ISSUER,
  },
  feePayerKeypair: parseKeypair(ENV.FEE_PAYER_KEYPAIR),
  solanaRpcUrl: ENV.SOLANA_RPC_URL,
  databaseUrl: ENV.DATABASE_URL,
  emailKeys: {
    encryptionKey: base64url.decode(ENV.EMAIL_ENCRYPTION_KEY),
    lookupKey: base64url.decode(ENV.EMAIL_LOOKUP_KEY),
  },
  studentWalletSecret: base64url.decode(ENV.STUDENT_WALLET_SECRET),
  smtp: { url: ENV.SMTP_URL, from: ENV.EMAIL_FROM },
  paymentRequestUrl: `${ENV.API_PUBLIC_URL}/pay`,
  /** Cookies are `Secure` when the API is on HTTPS: not on localhost. */
  secureCookies: new URL(ENV.API_PUBLIC_URL).protocol === "https:",
} as const;

export { config as ENV };
