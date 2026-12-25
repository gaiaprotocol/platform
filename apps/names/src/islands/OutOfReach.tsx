import type { Address } from "../lib/names.ts";
import { useOnlyOnBase } from "./useEns.ts";
import { Wallet } from "./Wallet.tsx";

/** Warns before a name leads people on Ethereum to a wallet that is only on Base. */
export function OutOfReach({ wallet }: { wallet: Address }) {
  const { data: onlyOnBase, isError } = useOnlyOnBase(wallet);
  if (!onlyOnBase && !isError) return null;
  return (
    <p role="status" className="mt-2 text-error">
      {isError ? (
        <>
          We could not check <Wallet address={wallet} />. If it is a smart wallet that you only use
          on Base, whatever people send it on Ethereum could be out of your reach.
        </>
      ) : (
        <>
          <Wallet address={wallet} /> is a contract on Base that is not on Ethereum. Whatever people
          send it on Ethereum could be out of your reach, so point your name to another wallet
          first.
        </>
      )}
    </p>
  );
}
