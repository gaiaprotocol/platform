import {
  type Account,
  accountApi,
  AddWallet,
  askToSignIn,
  sameAddress,
  shortAddress,
  signedIn,
  useSession,
} from "@gaiaprotocol/wallet";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { api } from "../lib/api.ts";
import { longDate, messageOf } from "../lib/format.ts";
import { type Address, type MyName as Name, type MyNames, pathOf } from "../lib/names.ts";
import { Providers } from "./Providers.tsx";
import { Search } from "./Search.tsx";
import { Stone } from "./Stone.tsx";
import { useMyNames, useNamesChanged } from "./useMyNames.ts";

export default function MyName() {
  return (
    <Providers>
      <MyNameInner />
    </Providers>
  );
}

function MyNameInner() {
  const session = useSession();
  const mine = useMyNames();
  // The account button checks for a session on every page; until it knows, show nothing.
  if (session.status === "checking") return <div className="h-64" />;
  if (session.status === "signed-out") {
    return (
      <div className="mt-8 border-t border-line pt-8">
        <p className="max-w-prose text-muted">
          Sign in with your wallet to see your name. If you had one on the old site, it is here
          already: sign in with the same wallet.
        </p>
        <button type="button" className="btn btn-action mt-6" onClick={askToSignIn}>
          Sign in
        </button>
      </div>
    );
  }
  if (mine.isPending) return <p className="mt-8 text-muted">Looking for your name…</p>;
  if (mine.error)
    return (
      <p role="alert" className="mt-8 text-error">
        Your name could not be loaded. Reload the page to try again.
      </p>
    );
  return <Mine account={session.account} mine={mine.data} onAdded={() => void mine.refetch()} />;
}

function Mine({
  account,
  mine,
  onAdded,
}: {
  account: Account;
  mine: MyNames;
  /** A wallet was added. It may have come with a name. */
  onAdded: () => void;
}) {
  const { names, givenUp } = mine;
  /** The name that was just registered, to show how it is cut. */
  const [fresh, setFresh] = useState<string | null>(null);
  return (
    <>
      {names.length === 0 && (
        <div className="mt-6">
          <p className="max-w-prose text-muted">You have no name yet. Look for one here.</p>
          <div className="mt-10">
            <Search onRegistered={setFresh} />
          </div>
        </div>
      )}
      {names.length > 0 && account.godMode === false && (
        <p role="status" className="mt-6 max-w-prose text-error">
          None of your wallets holds a god now, so anyone in God Mode can take{" "}
          {names.length === 1 ? "your name" : "your names"}. Buy a god, or add the wallet that has
          yours, to keep {names.length === 1 ? "it" : "them"}.
        </p>
      )}
      {names.length > 0 && (
        <ul className="mt-10 grid gap-16">
          {names.map((name) => (
            <li key={name.name}>
              <NameCard
                name={name}
                account={account}
                names={names}
                fresh={name.name === fresh}
                onChanged={setFresh}
              />
            </li>
          ))}
        </ul>
      )}
      {givenUp.length > 0 && (
        <section aria-labelledby="given-up-title" className="mt-16 border-t border-line pt-10">
          <h2 id="given-up-title" className="text-2xl">
            Names you gave up
          </h2>
          <ul className="mt-4 grid gap-2">
            {givenUp.map((own) => (
              <li key={own.name} className="text-muted">
                <a href={pathOf(own.name)} className="link text-fg">
                  {own.name}.gaia
                </a>
                {account.godMode === false
                  ? ": free for anyone in God Mode while you hold no god."
                  : `: only you can take it back until ${longDate(own.freeAt)}.`}
              </li>
            ))}
          </ul>
        </section>
      )}
      <Wallets account={account} names={names} onAdded={onAdded} />
    </>
  );
}

function NameCard({
  name,
  account,
  names,
  fresh,
  onChanged,
}: {
  name: Name;
  account: Account;
  names: Name[];
  fresh: boolean;
  onChanged: (newName: string) => void;
}) {
  const changed = useNamesChanged();
  const card = useRef<HTMLElement>(null);
  const [open, setOpen] = useState<"change" | "give-up" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!fresh) return;
    card.current?.scrollIntoView({ block: "center" });
    card.current?.focus({ preventScroll: true });
  }, [fresh]);

  async function run(change: () => Promise<MyNames>) {
    setBusy(true);
    setError(null);
    try {
      await changed(await change());
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article
      ref={card}
      tabIndex={-1}
      aria-label={`${name.name}.gaia`}
      className="scroll-mt-24 focus:outline-none"
    >
      <Stone name={name.name} lettering="painted" cutting={fresh} />
      <div className="mt-8 flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
        <dl className="flex flex-wrap gap-x-10 gap-y-4">
          <div>
            <dt className="text-sm text-muted">
              <label htmlFor={`wallet-of-${name.name}`}>Points to</label>
            </dt>
            <dd className="mt-1">
              {account.wallets.length === 1 ? (
                <span className="font-mono">{shortAddress(name.address)}</span>
              ) : (
                <select
                  id={`wallet-of-${name.name}`}
                  className="border border-line bg-surface px-3 py-2 font-mono text-[0.9375rem] disabled:opacity-60"
                  value={name.address}
                  disabled={busy}
                  onChange={(event) =>
                    void run(() => api.register(name.name, event.target.value as Address))
                  }
                >
                  {account.wallets.map((wallet) => (
                    <option
                      key={wallet}
                      value={wallet}
                      disabled={names.some(
                        (other) => other !== name && sameAddress(other.address, wallet),
                      )}
                    >
                      {shortAddress(wallet)}
                    </option>
                  ))}
                </select>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Yours since</dt>
            <dd className="mt-1">{longDate(name.since)}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap gap-3">
          <a href={pathOf(name.name)} className="btn btn-line">
            Open its page
          </a>
          <button
            type="button"
            className="btn btn-line"
            aria-expanded={open === "change"}
            onClick={() => setOpen(open === "change" ? null : "change")}
          >
            Change
          </button>
          <button
            type="button"
            className="btn btn-line"
            aria-expanded={open === "give-up"}
            onClick={() => setOpen(open === "give-up" ? null : "give-up")}
          >
            Give up
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-4 text-sm text-error">
          {error}
        </p>
      )}
      {open === "give-up" && (
        <Confirm
          question={`Give up ${name.name}.gaia?`}
          yes={busy ? "Giving up…" : `Give up ${name.name}.gaia`}
          busy={busy}
          onYes={() => void run(() => api.giveUp(name.name))}
          onNo={() => setOpen(null)}
        >
          For 30 days only you can take it back, as long as you hold a god. After that, anyone in
          God Mode can register it.
        </Confirm>
      )}
      {open === "change" && (
        <div className="mt-12">
          <Search replacing={name} onRegistered={onChanged} focus />
        </div>
      )}
    </article>
  );
}

function Wallets({
  account,
  names,
  onAdded,
}: {
  account: Account;
  names: Name[];
  onAdded: () => void;
}) {
  const [leaving, setLeaving] = useState<Address | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = useNamesChanged();
  const nameOf = (wallet: Address) => names.find((own) => sameAddress(own.address, wallet));

  async function remove(wallet: Address) {
    setBusy(true);
    setError(null);
    try {
      signedIn(await accountApi.removeWallet(wallet));
      // A name that pointed to the wallet moves to another one of yours.
      await changed(await api.myNames());
      setLeaving(null);
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="wallets-title" className="mt-16 border-t border-line pt-10">
      <h2 id="wallets-title" className="text-2xl">
        Your wallets
      </h2>
      <p className="mt-3 max-w-prose leading-relaxed text-muted">
        Your name is safe while a wallet on this list holds a god. Moving your last god? Add its new
        wallet here first. A god in a wallet that is not on the list does not count, and anyone in
        God Mode could take your name at once.
      </p>
      <ul className="mt-6 divide-y divide-line border-y border-line">
        {account.wallets.map((wallet) => {
          const name = nameOf(wallet);
          return (
            <li key={wallet} className="py-4">
              <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                <p>
                  <span className="font-mono text-[0.9375rem] break-all">{wallet}</span>
                  {name && (
                    <span className="block text-sm text-muted">{name.name}.gaia points here</span>
                  )}
                </p>
                {account.wallets.length > 1 && (
                  <button
                    type="button"
                    className="link text-sm text-muted hover:text-fg"
                    aria-label={`Remove ${shortAddress(wallet)}`}
                    aria-expanded={leaving === wallet}
                    onClick={() => setLeaving(leaving === wallet ? null : wallet)}
                  >
                    Remove
                  </button>
                )}
              </div>
              {leaving === wallet && (
                <Confirm
                  question={`Remove ${shortAddress(wallet)}?`}
                  yes={busy ? "Removing…" : "Remove this wallet"}
                  busy={busy}
                  onYes={() => void remove(wallet)}
                  onNo={() => setLeaving(null)}
                >
                  Gods in it stop counting for you, and it can no longer sign in to this account.
                  {name &&
                    (account.wallets.some((other) => !nameOf(other))
                      ? ` ${name.name}.gaia will point to another wallet of yours.`
                      : ` ${name.name}.gaia goes with it, because your other wallets have names already.`)}
                </Confirm>
              )}
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="mt-4 text-sm text-error">
          {error}
        </p>
      )}
      <div className="mt-6">
        <AddWallet account={account} onAdded={onAdded} />
      </div>
    </section>
  );
}

/** Asks once more, in place. */
function Confirm({
  question,
  children,
  yes,
  busy,
  onYes,
  onNo,
}: {
  question: string;
  children: ReactNode;
  yes: string;
  busy: boolean;
  onYes: () => void;
  onNo: () => void;
}) {
  return (
    <div className="mt-6 border border-line bg-surface p-5">
      <p className="font-medium">{question}</p>
      <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted">{children}</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" className="btn btn-action" disabled={busy} onClick={onYes}>
          {yes}
        </button>
        <button type="button" className="btn btn-line" disabled={busy} onClick={onNo}>
          Keep it
        </button>
      </div>
    </div>
  );
}
