import { shortAddress } from "@gaiaprotocol/wallet";
import type { Address } from "../lib/names.ts";

/** A wallet in a sentence. */
export const Wallet = ({ address }: { address: Address }) => (
  <span className="font-mono whitespace-nowrap" title={address}>
    {shortAddress(address)}
  </span>
);
