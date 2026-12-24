import { type ReactNode, useRef, useState } from "react";
import type { Address } from "viem";
import { useConfig } from "wagmi";
import { shortAddress } from "./format.ts";
import { connectAs, isConnected } from "./transact.ts";
import { WalletDialog } from "./WalletDialog.tsx";

/**
 * Gets one certain wallet of the account ready for a transaction. Goes inside Providers, and
 * `dialog` somewhere on the page: it asks for the wallet when it is not connected.
 */
export function useWallet(): {
  /** Answers false when the person closed the dialog instead. */
  ready: (wallet: Address) => Promise<boolean>;
  dialog: ReactNode;
} {
  const config = useConfig();
  const dialog = useRef<HTMLDialogElement>(null);
  const answer = useRef<(ready: boolean) => void>(undefined);
  const [wanted, setWanted] = useState<Address | null>(null);

  async function ready(wallet: Address) {
    if (await isConnected(config, wallet)) return true;
    setWanted(wallet);
    dialog.current?.showModal();
    return new Promise<boolean>((resolve) => {
      answer.current = resolve;
    });
  }

  return {
    ready,
    dialog: (
      <WalletDialog
        dialog={dialog}
        title={wanted ? `Connect ${shortAddress(wanted)}` : "Connect your wallet"}
        choose={async (connector) => {
          if (wanted) await connectAs(config, connector, wanted);
          answer.current?.(true);
        }}
        onDismiss={() => answer.current?.(false)}
      >
        This wallet of yours sends the transaction. Pick the app you have it in.
      </WalletDialog>
    ),
  };
}
