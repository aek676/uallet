import { z } from "zod";

import { unwrap } from "@repo/api-client/errors";
import { addressSchema } from "@repo/payments/schemas";

import type { WalletBody } from "#/features/sign-up/utils/wallet-body";
import { anonymousApiClient } from "#/lib/api-client";

// The session isn't kept: nothing takes it yet (#106).
const createdWalletSchema = z.object({ address: addressSchema });

/** Creates the wallet. Sending the same body again is safe. */
export const createWallet = ({
  body,
  proof,
}: {
  body: WalletBody;
  proof: string;
}) =>
  anonymousApiClient()
    .accounts.wallet.post(body, {
      headers: { authorization: `Bearer ${proof}` },
    })
    .then(unwrap)
    .then((data) => createdWalletSchema.parse(data));
