import { ENV } from "#/config/env";
import type { Merchant } from "#/types/merchant";

/**
 * The merchant this device charges for. The rest of the app reads it only
 * from here.
 *
 * Phase 1: one merchant per device, from env. Phase 2: from the merchant
 * registry in the backend, after the merchant logs in.
 */
export const merchant: Merchant = {
  address: ENV.merchantAddress,
  name: ENV.merchantName,
};
