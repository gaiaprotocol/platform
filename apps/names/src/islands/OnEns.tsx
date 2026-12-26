import { sameAddress, shortAddress } from "@gaiaprotocol/wallet";
import { type ReactNode, useId, useState } from "react";
import { useConfig } from "wagmi";
import {
  ensNameOf,
  type EnsRecord,
  fitsOnEns,
  type MyEns,
  pointCall,
  releaseCall,
  showNameCall,
} from "../lib/ens.ts";
import type { Address, MyName } from "../lib/names.ts";
import { OutOfReach } from "./OutOfReach.tsx";
import { PutOnEns } from "./PutOnEns.tsx";
import { type Choice, Transactions } from "./Transactions.tsx";
import { useOnlyOnBase, useShownName } from "./useEns.ts";
import { Wallet } from "./Wallet.tsx";

/** What a name of yours does on ENS, and the ways to change that. */
export function OnEns({
  name,
  names,
  ens,
  failed,
}: {
  name: MyName;
  /** All your names. */
  names: MyName[];
  ens: MyEns | undefined;
  failed: boolean;
}) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="mt-8 border-t border-line pt-6">
      <h2 id={titleId} className="text-xl">
        On ENS
      </h2>
      {ens ? (
        <Standing name={name} names={names} ens={ens} record={ens.records[name.name] ?? null} />
      ) : (
        <Says>
          {failed ? "We could not ask Ethereum. Reload the page to try again." : "Asking Ethereum…"}
        </Says>
      )}
    </section>
  );
}

function Standing({
  name,
  names,
  ens,
  record,
}: {
  name: MyName;
  names: MyName[];
  ens: MyEns;
  record: EnsRecord | null;
}) {
  const [putting, setPutting] = useState(false);
  const full = <strong className="font-medium text-fg">{ensNameOf(name.name)}</strong>;
  const { wallets } = ens;
  const able = wallets.some(({ gods }) => gods > 0);
  const isMine =
    record !== null && wallets.some(({ address }) => sameAddress(address, record.holder));

  if (record?.live && isMine) return <Answering name={name} record={record} full={full} />;
  if (record?.live) {
    return (
      <Says>
        <Wallet address={record.holder} /> has {full}, and a god to go with it. Only that wallet can
        change it.
      </Says>
    );
  }
  if (!fitsOnEns(name.name))
    return <Says>This name is too long for ENS. Many apps could not find it there.</Says>;

  /** A wallet whose name was changed or given up here, but still answers there. */
  const old = wallets.find(
    (wallet) =>
      wallet.name !== null && wallet.gods > 0 && !names.some((own) => own.name === wallet.name),
  );
  return (
    <>
      <Says>
        {record && isMine ? (
          <>
            {full} does not answer now, because <Wallet address={record.holder} /> holds no god.
            {able && " Another wallet of yours does, so you can put the name there again with it."}
          </>
        ) : record ? (
          <>
            Its last holder left {full} there, in a wallet without a god.{" "}
            {able ? "You can take it over." : "Whoever holds a god can take it over."}
          </>
        ) : old?.name ? (
          <>
            There, <Wallet address={old.address} /> still has{" "}
            <strong className="font-medium text-fg">{ensNameOf(old.name)}</strong>. Change it there
            too, if you like.
          </>
        ) : (
          <>
            Many wallets and apps know ENS names, but not .gaia ones.{" "}
            {able ? (
              <>Put yours on ENS too, and people can send to {full} from there.</>
            ) : (
              "Putting yours there takes a wallet with a god in it."
            )}
          </>
        )}
      </Says>
      {putting ? (
        <PutOnEns
          name={name.name}
          target={name.address}
          wallets={wallets}
          instead={old?.address}
          onDone={() => setPutting(false)}
          onNo={() => setPutting(false)}
        />
      ) : (
        <Transactions choices={record && isMine ? [takeOff(name.name, record.holder)] : []}>
          {able && (
            <button type="button" className="btn btn-line" onClick={() => setPutting(true)}>
              {old?.name ? `Change it to ${ensNameOf(name.name)}` : "Put it on ENS"}
            </button>
          )}
        </Transactions>
      )}
    </>
  );
}

/** A name of yours that works. */
function Answering({ name, record, full }: { name: MyName; record: EnsRecord; full: ReactNode }) {
  const config = useConfig();
  const { target, holder } = record;
  const upToDate = sameAddress(target, name.address);
  const { data: shown } = useShownName(target, upToDate);
  const isShown = shown === ensNameOf(name.name);
  const { isPending: isChecking } = useOnlyOnBase(name.address, !upToDate);

  const choices: Choice[] = [];
  if (!upToDate && !isChecking)
    choices.push({
      label: `Have it lead to ${shortAddress(name.address)} too`,
      from: holder,
      call: () => pointCall(name.name, name.address),
    });
  if (upToDate && shown !== undefined && !isShown)
    choices.push({
      label: `Show it as ${ensNameOf(name.name)}`,
      from: target,
      call: () => showNameCall(config, name.name),
    });
  choices.push(takeOff(name.name, holder));

  return (
    <>
      <Says>
        {upToDate ? (
          <>
            {full} leads to <Wallet address={target} />, so people can send to it from wallets and
            apps that know ENS.
          </>
        ) : (
          <>
            There, {full} still leads to <Wallet address={target} />. If you change that, everyone
            can see on Ethereum that the two wallets belong together.
          </>
        )}
        {upToDate && shown !== undefined && (
          <> They show that wallet as {shown ?? shortAddress(target)}.</>
        )}
      </Says>
      {!upToDate && <OutOfReach wallet={name.address} />}
      <Transactions choices={choices} />
    </>
  );
}

export const takeOff = (name: string, holder: Address): Choice => ({
  label: "Take it off ENS",
  from: holder,
  call: () => releaseCall(name),
});

const Says = ({ children }: { children: ReactNode }) => (
  <p aria-live="polite" className="mt-2 max-w-prose leading-relaxed text-muted">
    {children}
  </p>
);
