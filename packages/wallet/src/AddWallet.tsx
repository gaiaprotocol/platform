import { Plus } from "lucide-react";
import { useRef } from "react";
import { useConfig } from "wagmi";
import type { Account } from "./api.ts";
import { addWalletWith } from "./connect.ts";
import { signedIn } from "./session.ts";
import { WalletDialog } from "./WalletDialog.tsx";

/**
 * Adds another wallet to the signed-in account. Goes inside Providers. `onAdded` is for
 * what the app shows about the wallets besides the account itself.
 */
export function AddWallet({
  account,
  onAdded,
}: {
  account: Account;
  onAdded?: (() => void) | undefined;
}) {
  const config = useConfig();
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className="btn btn-line" onClick={() => dialog.current?.showModal()}>
        <Plus className="size-4" aria-hidden="true" />
        Add a wallet
      </button>
      <WalletDialog
        dialog={dialog}
        title="Add a wallet"
        choose={async (connector, connected) => {
          signedIn(await addWalletWith(config, connector, account, connected));
          onAdded?.();
        }}
      >
        Pick the wallet to add. It signs a message that proves it is yours, which costs nothing.
        Gods in any wallet on your account count for you, and you can sign in with any of them.
      </WalletDialog>
    </>
  );
}
