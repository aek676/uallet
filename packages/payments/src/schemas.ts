import {
  type Address,
  isAddress,
  isSignature,
  type Signature,
} from "@solana/kit";
import { z } from "zod";

// Zod schemas for Kit's branded strings, to parse untrusted data (what the
// apps stored on the device) into `Address` and `Signature`.

export const addressSchema = z.custom<Address>(
  (value) => typeof value === "string" && isAddress(value),
);

export const signatureSchema = z.custom<Signature>(
  (value) => typeof value === "string" && isSignature(value),
);
