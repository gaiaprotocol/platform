import type { Address } from "../lib/names.ts";
import { useOnlyOnBase } from "./useEns.ts";
import { Wallet } from "./Wallet.tsx";

/** Warns before a name leads people on Ethereum to a wallet that is only on Base. */
export function OutOfReach({ wallet }: { wallet: Address }) {
  const { data: onlyOnBase } = useOnlyOnBase(wallet);
  if (!onlyOnBase) return null;
  return (
    <p role="status" className="mt-2 text-error">
      <Wallet address={wallet} /> is a contract on Base that is not on Ethereum. Whatever people
      send it on Ethereum could be out of your reach, so point your name to another wallet first.
    </p>
  );
}
