import { ChevronDown, LogOut, Smartphone, Sparkles, Wallet } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type Connector, useConnectors } from "wagmi";
import { shortAddress } from "../lib/format.ts";
import { signedIn, signOut, useSession } from "../lib/session.ts";
import { signInWith } from "../lib/wallet.ts";
import { Providers } from "./Providers.tsx";

export default function AccountButton() {
  return (
    <Providers>
      <Account />
    </Providers>
  );
}

function Account() {
  const session = useSession();
  const dialog = useRef<HTMLDialogElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const open = () => dialog.current?.showModal();
    window.addEventListener("gods:sign-in", open);
    return () => window.removeEventListener("gods:sign-in", open);
  }, []);

  if (session.status === "checking") return <span className="btn btn-line invisible">Sign in</span>;

  if (session.status === "signed-out") {
    return (
      <>
        <button type="button" className="btn btn-line" onClick={() => dialog.current?.showModal()}>
          <Wallet className="size-4" aria-hidden="true" />
          Sign in
        </button>
        <SignInDialog dialog={dialog} />
      </>
    );
  }

  const { account } = session;
  const main = account.wallets[0] ?? "";
  return (
    <div className="relative">
      <button
        type="button"
        className="btn btn-line"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((open) => !open)}
      >
        {account.godMode && <Sparkles className="size-4 text-accent" aria-label="God Mode" />}
        <span className="font-mono text-sm">{shortAddress(main)}</span>
        <ChevronDown className="size-4" aria-hidden="true" />
      </button>
      {menuOpen && (
        <div className="absolute right-0 mt-2 w-64 border border-line bg-surface p-2 shadow-2xl">
          <p className="px-3 pt-2 pb-3 text-sm text-muted">
            {account.godMode
              ? "God Mode is on: your wallets hold a god."
              : "None of your wallets holds a god yet."}
          </p>
          <a href="/my" className="block px-3 py-2 text-[0.9375rem] hover:bg-bg">
            My gods
          </a>
          <button
            type="button"
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-[0.9375rem] hover:bg-bg"
            onClick={() => {
              setMenuOpen(false);
              void signOut();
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

const rejected = (error: unknown) =>
  error instanceof Error && /reject|denied|cancel/i.test(`${error.name} ${error.message}`);

/** Browser wallets first, then wallet apps on phones, then Base Account. */
const rank = (connector: Connector) =>
  connector.id === "walletConnect" ? 1 : connector.id === "baseAccount" ? 2 : 0;

const notes: Record<string, string> = {
  baseAccount: "Passkey wallet, no extension needed",
  walletConnect: "Use a wallet app on your phone",
};

function SignInDialog({ dialog }: { dialog: React.RefObject<HTMLDialogElement | null> }) {
  const connectors = useConnectors();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wallets = [...connectors].sort((a, b) => rank(a) - rank(b));

  async function choose(connector: Connector) {
    // WalletConnect opens a dialog of its own. This one is modal, which keeps it on top
    // and the rest of the page out of reach, so it steps aside until the wallet is
    // connected and comes back while the wallet signs.
    const stepAside = connector.id === "walletConnect";
    const comeBack = () => {
      if (!dialog.current?.open) dialog.current?.showModal();
    };
    setBusy(connector.uid);
    setError(null);
    if (stepAside) dialog.current?.close();
    try {
      signedIn(await signInWith(connector, stepAside ? comeBack : undefined));
      dialog.current?.close();
    } catch (failure) {
      if (stepAside) comeBack();
      setError(
        rejected(failure)
          ? "The wallet did not sign. Nothing was shared."
          : failure instanceof Error
            ? failure.message
            : "Signing in failed. Try again.",
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="sign-in-title"
      className="m-auto w-[min(26rem,calc(100vw-2rem))] border border-line bg-surface p-0 text-fg backdrop:bg-black/70"
      onClose={() => setError(null)}
    >
      <div className="p-6">
        <h2 id="sign-in-title" className="text-xl">
          Sign in with a wallet
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Your wallet signs a message that proves it is yours. It costs nothing and moves no tokens.
          We keep no email, name or password.
        </p>
        <ul className="mt-5 grid gap-2">
          {wallets.map((connector) => (
            <li key={connector.uid}>
              <button
                type="button"
                disabled={busy !== null}
                className="flex w-full items-center gap-3 border border-line px-4 py-3 text-left transition-colors hover:border-accent disabled:opacity-60"
                onClick={() => void choose(connector)}
              >
                {connector.icon ? (
                  <img src={connector.icon} alt="" className="size-7" />
                ) : connector.id === "walletConnect" ? (
                  <Smartphone className="size-7 p-1 text-accent" aria-hidden="true" />
                ) : (
                  <Wallet className="size-7 p-1 text-accent" aria-hidden="true" />
                )}
                <span className="flex-1">
                  {connector.id === "baseAccount" ? "Base Account" : connector.name}
                  {notes[connector.id] && (
                    <span className="block text-xs text-muted">{notes[connector.id]}</span>
                  )}
                </span>
                {busy === connector.uid && (
                  <span className="text-xs text-muted">Check your wallet…</span>
                )}
              </button>
            </li>
          ))}
        </ul>
        {!wallets.some((connector) => connector.type === "injected") && (
          <p className="mt-3 text-xs leading-relaxed text-muted">
            No browser wallet found. Use WalletConnect with a wallet app on your phone, or install
            one such as MetaMask or Rabby.
          </p>
        )}
        {error && (
          <p role="alert" className="mt-4 text-sm text-terracotta">
            {error}
          </p>
        )}
        <div className="mt-6 flex justify-end">
          <button type="button" className="btn btn-line" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
      </div>
    </dialog>
  );
}
