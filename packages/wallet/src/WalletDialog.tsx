import { Smartphone, Wallet } from "lucide-react";
import { type ReactNode, type RefObject, useId, useRef, useState } from "react";
import { type Connector, useConnectors } from "wagmi";
import { declined } from "./declined.ts";

/** Browser wallets first, then wallet apps on phones, then Base Account. */
const rank = (connector: Connector) =>
  connector.id === "walletConnect" ? 1 : connector.id === "baseAccount" ? 2 : 0;

const notes: Record<string, string> = {
  baseAccount: "Passkey wallet, no extension needed",
  walletConnect: "Use a wallet app on your phone",
};

/** Lists the wallets this browser can use, and has the chosen one sign or connect. */
export function WalletDialog({
  dialog,
  title,
  children,
  note,
  choose,
  onDismiss,
}: {
  dialog: RefObject<HTMLDialogElement | null>;
  title: string;
  children: ReactNode;
  /** Below the wallets, so that the first of them has the focus. */
  note?: ReactNode;
  /** Signs with the wallet. Calls `connected` when it is connected, before it signs. */
  choose: (connector: Connector, connected: () => void) => Promise<void>;
  /** The dialog was closed, by the person or because the wallet is done. */
  onDismiss?: () => void;
}) {
  const titleId = useId();
  const connectors = useConnectors();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Closed for a moment only, while WalletConnect shows its own dialog. */
  const aside = useRef(false);
  const wallets = [...connectors].sort((a, b) => rank(a) - rank(b));

  async function start(connector: Connector) {
    // WalletConnect opens a dialog of its own. This one is modal, which keeps it on top
    // and the rest of the page out of reach, so it steps aside until the wallet is
    // connected and comes back while the wallet signs.
    const stepAside = connector.id === "walletConnect";
    const comeBack = () => {
      aside.current = false;
      if (stepAside && !dialog.current?.open) dialog.current?.showModal();
    };
    setBusy(connector.uid);
    setError(null);
    aside.current = stepAside;
    if (stepAside) dialog.current?.close();
    try {
      await choose(connector, comeBack);
      dialog.current?.close();
    } catch (failure) {
      comeBack();
      setError(
        declined(failure)
          ? "The wallet did not sign. Nothing was shared."
          : failure instanceof Error
            ? failure.message
            : "That did not work. Try again.",
      );
    } finally {
      aside.current = false;
      setBusy(null);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-card border border-line bg-surface p-0 text-left text-fg backdrop:bg-black/70"
      onClose={() => {
        setError(null);
        if (!aside.current) onDismiss?.();
      }}
    >
      <div className="p-6">
        <h2 id={titleId} className="text-xl">
          {title}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">{children}</p>
        <ul className="mt-5 grid gap-2">
          {wallets.map((connector) => (
            <li key={connector.uid}>
              <button
                type="button"
                disabled={busy !== null}
                className="flex w-full items-center gap-3 rounded-card border border-line px-4 py-3 text-left transition-colors hover:border-accent disabled:opacity-60"
                onClick={() => void start(connector)}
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
        {note && <p className="mt-3 text-xs leading-relaxed text-muted">{note}</p>}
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
