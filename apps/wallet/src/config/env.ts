import { ENV } from "varlock/env";

const config = {
  web3AuthClientId: ENV.VITE_WEB3AUTH_CLIENT_ID,
  solanaRpcUrl: ENV.VITE_SOLANA_RPC_URL,
  solanaWsUrl: ENV.VITE_SOLANA_WS_URL,
  apiUrl: ENV.VITE_API_URL,
  paymentRequestUrl: ENV.VITE_PAYMENT_REQUEST_URL,
  passkeyWallet: ENV.VITE_PASSKEY_WALLET,
} as const;

export { config as ENV };
