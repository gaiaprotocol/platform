import { askToSignIn, checkSession, shortAddress, useSession } from "@gaiaprotocol/wallet";
import { type ReactNode, useState } from "react";
import { api } from "../lib/api.ts";
import { longDate, messageOf } from "../lib/format.ts";
import { links } from "../lib/links.ts";
import { type Address, type MyName, type NameRecord, pathOf } from "../lib/names.ts";
import { useMyNames, useNamesChanged } from "./useMyNames.ts";

/**
 * Says whether a name can be had, and registers it. `replacing` is the name it will
 * replace, for the few people with more than one; otherwise it is the one they have.
 */
export function Claim({
  record,
  replacing,
  onRegistered,
  onItsPage = false,
}: {
  record: NameRecord;
  replacing?: MyName | undefined;
  onRegistered: (name: string) => void;
  /** Whether this is on the page of the name itself. */
  onItsPage?: boolean;
}) {
  const { status: signIn, account } = useSession();
  const mine = useMyNames();
  const changed = useNamesChanged();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { name, holder } = record;
  const full = <strong className="font-medium text-fg">{name}.gaia</strong>;

  if (mine.data?.names.some((own) => own.name === name)) {
    return (
      <Answer>
        {full} is yours.{" "}
        <a href={onItsPage ? "/my" : pathOf(name)} className="link text-fg">
          {onItsPage ? "Change it" : "Open its page"}
        </a>
      </Answer>
    );
  }
  if (record.reason === "reserved")
    return <Answer>{full} is reserved. Nobody can register it.</Answer>;
  if (record.reason === "taken" && holder) {
    // Its own page says who has it already.
    if (onItsPage) return null;
    return (
      <Answer>
        {full} belongs to <Wallet address={holder.address} />.{" "}
        <a href={pathOf(name)} className="link text-fg">
          Open its page
        </a>
      </Answer>
    );
  }

  const resting = record.reason === "resting";
  const gaveItUp = mine.data?.givenUp.some((own) => own.name === name) ?? false;
  if (resting && !gaveItUp) {
    return (
      <Answer>
        {full} was given up a short while ago
        {record.freeAt && `, and is free again by ${longDate(record.freeAt)}`}.
        {signIn === "signed-out" && (
          <>
            {" "}
            If it was yours,{" "}
            <button type="button" className="link text-fg" onClick={askToSignIn}>
              sign in
            </button>{" "}
            to take it back.
          </>
        )}
      </Answer>
    );
  }

  const current = replacing ?? mine.data?.names[0];
  const pointsTo = current?.address ?? account?.wallets[0];

  async function register() {
    if (signIn !== "signed-in") {
      askToSignIn();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const answer = await api.register(name, replacing?.address);
      onRegistered(name);
      await changed(answer);
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
    // The API just looked at Ethereum, so it may know better about God Mode than this page.
    if (account?.godMode !== true) void checkSession();
  }

  return (
    <>
      <Answer>
        {gaveItUp ? (
          <>
            You gave {full} up
            {record.freeAt && `. Until ${longDate(record.freeAt)}, only you can take it back`}.
          </>
        ) : holder ? (
          <>
            {full} is free to take: <Wallet address={holder.address} /> has it, but no longer holds
            a god.
          </>
        ) : (
          <>{full} is free.</>
        )}
      </Answer>
      <button
        type="button"
        className="btn btn-action mt-5"
        disabled={busy || signIn === "checking" || (signIn === "signed-in" && mine.isPending)}
        onClick={() => void register()}
      >
        {busy
          ? "Registering…"
          : signIn === "signed-out"
            ? "Sign in to register"
            : current
              ? `Change ${current.name}.gaia to ${name}.gaia`
              : gaveItUp
                ? "Take it back"
                : `Register ${name}.gaia`}
      </button>
      {error && (
        <p role="alert" className="mx-auto mt-4 max-w-prose text-sm text-error">
          {error}
        </p>
      )}
      <div className="mx-auto mt-4 max-w-prose text-sm leading-relaxed text-muted">
        {signIn === "signed-in" && account.godMode === false ? (
          <p>
            This takes one of The Gods. Get one{" "}
            <a href={links.opensea} className="link">
              on OpenSea
            </a>{" "}
            or{" "}
            <a href="/my" className="link">
              add the wallet that has yours
            </a>
            , then press the button: we look at Ethereum again each time.
          </p>
        ) : current ? (
          <p>For 30 days after that, only you can take {current.name}.gaia back.</p>
        ) : pointsTo ? (
          <p>
            It will point to <Wallet address={pointsTo} />. It costs nothing.
          </p>
        ) : (
          <p>For anyone whose wallet holds one of The Gods. It costs nothing.</p>
        )}
      </div>
    </>
  );
}

const Wallet = ({ address }: { address: Address }) => (
  <span className="font-mono whitespace-nowrap">{shortAddress(address)}</span>
);

const Answer = ({ children }: { children: ReactNode }) => (
  <p className="mx-auto max-w-prose text-lg text-muted">{children}</p>
);
