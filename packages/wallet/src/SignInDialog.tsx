import type { ReactNode, RefObject } from "react";
import { useConfig } from "wagmi";
import { signInWith } from "./connect.ts";
import { signedIn } from "./session.ts";
import { WalletDialog } from "./WalletDialog.tsx";

/** Signs someone in with a wallet. Goes inside Providers, and opens with `dialog.current.showModal()`. */
export function SignInDialog({
  dialog,
  terms,
  onSignedIn,
}: {
  dialog: RefObject<HTMLDialogElement | null>;
  /** What someone agrees to by signing in. */
  terms?: ReactNode;
  onSignedIn?: () => void;
}) {
  const config = useConfig();
  return (
    <WalletDialog
      dialog={dialog}
      title="Sign in with a wallet"
      note={terms}
      choose={async (connector, connected) => {
        signedIn(await signInWith(config, connector, connected));
        onSignedIn?.();
      }}
    >
      Your wallet signs a message that proves it is yours. It costs nothing and moves no tokens. We
      never ask for an email, a password or your real name.
    </WalletDialog>
  );
}
