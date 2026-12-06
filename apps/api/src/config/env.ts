import { base64url } from "jose";
import { ENV } from "varlock/env";

const config = {
  port: ENV.API_PORT,
  logLevel: ENV.LOG_LEVEL,
  sessionKey: base64url.decode(ENV.API_SESSION_KEY),
  web3Auth: {
    clientId: ENV.WEB3AUTH_CLIENT_ID,
    jwksUrl: ENV.WEB3AUTH_JWKS_URL,
    issuer: ENV.WEB3AUTH_ISSUER,
  },
  solanaRpcUrl: ENV.SOLANA_RPC_URL,
  databaseUrl: ENV.DATABASE_URL,
  paymentRequestUrl: `${ENV.API_PUBLIC_URL}/pay`,
} as const;

export { config as ENV };
