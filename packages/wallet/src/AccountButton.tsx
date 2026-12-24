import { ChevronDown, LogOut, Sparkles, Wallet } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type Config, useConfig } from "wagmi";
import { signInWith } from "./connect.ts";
import { shortAddress } from "./format.ts";
import { Providers } from "./Providers.tsx";
import { signedIn, signOut, useSession } from "./session.ts";
import { WalletDialog } from "./WalletDialog.tsx";

const ASK = "gaia:sign-in";

/** Opens the sign-in dialog of the page's account button from any island. */
export const askToSignIn = () => window.dispatchEvent(new Event(ASK));

interface MenuLink {
  label: string;
  href: string;
}

/** The sign-in button in an app's header. Signed in, it is a menu with the app's own page about you. */
export function AccountButton({ config, mine }: { config: Config; mine: MenuLink }) {
  return (
    <Providers config={config}>
      <AccountMenu mine={mine} />
    </Providers>
  );
}

function AccountMenu({ mine }: { mine: MenuLink }) {
  const config = useConfig();
  const session = useSession();
  const dialog = useRef<HTMLDialogElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const open = () => dialog.current?.showModal();
    window.addEventListener(ASK, open);
    return () => window.removeEventListener(ASK, open);
  }, []);

  if (session.status === "checking") return <span className="btn btn-line invisible">Sign in</span>;

  if (session.status === "signed-out") {
    return (
      <>
        <button type="button" className="btn btn-line" onClick={() => dialog.current?.showModal()}>
          <Wallet className="size-4" aria-hidden="true" />
          Sign in
        </button>
        <WalletDialog
          dialog={dialog}
          title="Sign in with a wallet"
          choose={async (connector, connected) =>
            signedIn(await signInWith(config, connector, connected))
          }
        >
          Your wallet signs a message that proves it is yours. It costs nothing and moves no tokens.
          We never ask for an email, a password or your real name.
        </WalletDialog>
      </>
    );
  }

  const { account } = session;
  const main = account.wallets[0] ?? "";
  return (
    <div className="relative">
      <button
        type="button"
        className="btn btn-line max-sm:gap-1.5 max-sm:px-3"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((open) => !open)}
      >
        {account.godMode && <Sparkles className="size-4 text-accent" aria-label="God Mode" />}
        <span className="font-mono text-xs whitespace-nowrap sm:text-sm">{shortAddress(main)}</span>
        <ChevronDown className="size-4" aria-hidden="true" />
      </button>
      {menuOpen && (
        <div className="absolute right-0 mt-2 w-64 border border-line bg-surface p-2 shadow-2xl">
          <p className="px-3 pt-2 pb-3 text-sm text-muted">
            {account.godMode
              ? "God Mode is on: your wallets hold a god."
              : "None of your wallets holds a god yet."}
          </p>
          <a href={mine.href} className="block px-3 py-2 text-[0.9375rem] hover:bg-bg">
            {mine.label}
          </a>
          <button
            type="button"
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-[0.9375rem] hover:bg-bg"
            onClick={() => {
              setMenuOpen(false);
              void signOut(config);
            }}
          >
            <LogOut className="size-4" aria-hidden="true" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
