import { disconnectWallet, Providers, SignInDialog } from "@gaiaprotocol/wallet";
import { useEffect, useRef } from "react";
import { useDoor } from "../lib/acts.ts";
import { signedIn } from "../lib/personas.ts";
import { wagmiConfig } from "../lib/wallet.ts";

/** Asks for a wallet. It brings a lot along, so it loads when someone wants to come in. */
export default function Wallets() {
  const { asked } = useDoor();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (asked && !dialog.current?.open) dialog.current?.showModal();
  }, [asked]);
  return (
    <Providers config={wagmiConfig}>
      <SignInDialog
        dialog={dialog}
        terms={
          <>
            Signing in means that you are 18 or older and accept the{" "}
            <a href="/rules/" className="text-fg underline underline-offset-3">
              rules
            </a>
            .
          </>
        }
        onSignedIn={() => {
          // Personas needs the wallet only to know whose it is.
          void disconnectWallet(wagmiConfig).catch(() => undefined);
          void signedIn();
        }}
      />
    </Providers>
  );
}
