import { base64url } from "jose";
import { ENV } from "varlock/env";

/** The 64 bytes of a `solana-keygen` JSON keypair (the schema validates it). */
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
  paymentRequestUrl: `${ENV.API_PUBLIC_URL}/pay`,
} as const;

export { config as ENV };
