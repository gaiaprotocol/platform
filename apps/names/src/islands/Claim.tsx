import { askToSignIn, checkSession, sameAddress, useSession } from "@gaiaprotocol/wallet";
import { type ReactNode, useState } from "react";
import { api } from "../lib/api.ts";
import { ensNameOf, fitsOnEns } from "../lib/ens.ts";
import { longDate, messageOf, timeOfDay } from "../lib/format.ts";
import { links } from "../lib/links.ts";
import { type Address, type MyName, type MyNames, type NameRecord, pathOf } from "../lib/names.ts";
import { PutOnEns } from "./PutOnEns.tsx";
import { useEnsRecord, useMyEns } from "./useEns.ts";
import { useMyNames, useNamesChanged } from "./useMyNames.ts";
import { Wallet } from "./Wallet.tsx";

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
  const { name, holder } = record;
  const onEns = useEnsRecord(name, record.ens);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [takingOver, setTakingOver] = useState(false);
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
    return <Answer>Gaia Protocol keeps {full}, so that nobody can pose as us.</Answer>;
  /** Whose it is on ENS. */
  const there = onEns.data?.holder;
  const isMineThere =
    there !== undefined && (account?.wallets.some((wallet) => sameAddress(wallet, there)) ?? false);
  const isHoldersThere = holder !== null && (!there || sameAddress(there, holder.address));
  if (holder && (record.reason === "taken" || (record.reason === "on-ens" && isHoldersThere))) {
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
        {full} was given up a short while ago.
        {record.freeAt &&
          ` Unless its last holder takes it back, it is free by ${longDate(record.freeAt)}.`}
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
  if (record.reason === "claiming" && !mine.data?.claiming.includes(name)) {
    return (
      <Answer>
        Someone may be putting {full} on ENS right now.
        {record.freeAt && ` Look again after ${timeOfDay(record.freeAt)}.`}
      </Answer>
    );
  }
  if (record.reason === "on-ens" && !isMineThere && (there || !gaveItUp)) {
    const whoever = there ? <Wallet address={there} /> : "its last holder";
    return (
      <Answer>
        {holder ? (
          <>
            {whoever} has {full} on ENS, and a god to go with it. So nobody else can register it.
          </>
        ) : (
          <>
            {full} was given up here, but {whoever} still has it on ENS, and a god to go with it.
          </>
        )}
      </Answer>
    );
  }
  /** Someone without a god has it on ENS, or did when we looked. */
  const isLeftThere = there !== undefined && !isMineThere;

  const current = replacing ?? mine.data?.names[0];
  const pointsTo = current?.address ?? account?.wallets[0];

  const register = () => api.register(name, replacing?.address);

  async function save(registering: Promise<MyNames>) {
    setBusy(true);
    setError(null);
    try {
      const answer = await registering;
      onRegistered(name);
      await changed(answer);
    } catch (failure) {
      setError(messageOf(failure));
      if (record.ens) void onEns.refetch();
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
            {resting &&
              record.freeAt &&
              `. Until ${longDate(record.freeAt)}, only you can take it back`}
            .
          </>
        ) : isMineThere ? (
          <>{full} is yours on ENS, but not registered here yet.</>
        ) : holder ? (
          <>
            {full} is free to take: <Wallet address={holder.address} /> has it, but no longer holds
            a god.
          </>
        ) : (
          <>{full} is free.</>
        )}
        {isLeftThere && (
          <>
            {" "}
            It is still on ENS from before, so it has to change hands there first. That takes a
            transaction, and whoever is first gets the name.
          </>
        )}
        {!fitsOnEns(name) && " It is too long for ENS, though."}
      </Answer>
      {takingOver && account && pointsTo ? (
        <TakeOver
          name={name}
          target={pointsTo}
          wallets={account.wallets}
          onDone={() => {
            setTakingOver(false);
            void save(insist(name, register));
          }}
          onNo={() => setTakingOver(false)}
        />
      ) : (
        <button
          type="button"
          className="btn btn-action mt-5"
          disabled={
            busy ||
            onEns.isLoading ||
            signIn === "checking" ||
            (signIn === "signed-in" && mine.isPending)
          }
          onClick={() => {
            if (signIn !== "signed-in") askToSignIn();
            else if (isLeftThere) setTakingOver(true);
            else void save(register());
          }}
        >
          {busy
            ? "Registering…"
            : signIn === "signed-out"
              ? "Sign in to register"
              : isLeftThere
                ? `Take ${name}.gaia over`
                : current
                  ? `Change ${current.name}.gaia to ${name}.gaia`
                  : gaveItUp
                    ? "Take it back"
                    : `Register ${name}.gaia`}
        </button>
      )}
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
          <p>
            For 30 days after that, only you can take {current.name}.gaia back.
            {!gaveItUp && <MakesWay name={mine.data?.makesWay} />}
          </p>
        ) : pointsTo ? (
          <p>
            It will point to <Wallet address={pointsTo} />.{!isLeftThere && " It costs nothing."}
          </p>
        ) : (
          <p>
            For anyone whose wallet holds one of The Gods.
            {!isLeftThere && " It costs nothing to register."}
          </p>
        )}
      </div>
    </>
  );
}

/** Only the last few names that someone gave up are kept for them. */
export const MakesWay = ({ name }: { name: string | null | undefined }) =>
  name && (
    <>
      {" "}
      We keep five names for you like that, so {name}.gaia becomes free for anyone in God Mode at
      once.
    </>
  );

/** Takes a name over on ENS from someone without a god. After that it can be registered here. */
function TakeOver({
  name,
  target,
  wallets,
  onDone,
  onNo,
}: {
  name: string;
  target: Address;
  wallets: Address[];
  onDone: () => void;
  onNo: () => void;
}) {
  const { data, isError } = useMyEns(wallets, []);
  if (data)
    return (
      <PutOnEns name={name} target={target} wallets={data.wallets} onDone={onDone} onNo={onNo} />
    );
  return (
    <p className="mt-5 text-muted">
      {isError ? "We could not ask Ethereum. Reload the page to try again." : "Asking Ethereum…"}
    </p>
  );
}

const TRIES = 6;
const PAUSE_MS = 2500;

/** Our API may learn a little later than this page that a name changed hands on Ethereum. */
async function insist<T>(name: string, ask: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      return await ask();
    } catch {
      if (tries === TRIES)
        throw new Error(
          `${ensNameOf(name)} is yours. Until ${name}.gaia follows, it can take ten more minutes.`,
        );
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    }
  }
}

const Answer = ({ children }: { children: ReactNode }) => (
  <p className="mx-auto max-w-prose text-lg text-muted">{children}</p>
);
