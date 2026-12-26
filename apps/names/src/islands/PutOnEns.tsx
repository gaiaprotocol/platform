import { sameAddress, shortAddress } from "@gaiaprotocol/wallet";
import { useId, useState } from "react";
import { api } from "../lib/api.ts";
import { claimCall, ensNameOf, type EnsWallet } from "../lib/ens.ts";
import type { Address } from "../lib/names.ts";
import { Confirm } from "./Confirm.tsx";
import { OutOfReach } from "./OutOfReach.tsx";
import { Progress, waiting } from "./Transactions.tsx";
import { useOnlyOnBase, useTransaction } from "./useEns.ts";
import { Wallet } from "./Wallet.tsx";

/**
 * Asks before a name goes on ENS, and puts it there. The wallet that sends the transaction is
 * the one that can change the name from then on, and it needs a god of its own.
 */
export function PutOnEns({
  name,
  target,
  wallets,
  instead,
  onDone,
  onNo,
}: {
  name: string;
  /** Where the name will lead. */
  target: Address;
  /** The person's wallets. */
  wallets: EnsWallet[];
  /** The one whose name there should make way, if it is up to this person. */
  instead?: Address | undefined;
  /** The name is there now. */
  onDone: () => void;
  onNo: () => void;
}) {
  const { run, step, error, dialog } = useTransaction();
  const [chosen, setChosen] = useState<Address | null>(null);
  const selectId = useId();
  const able = wallets.filter(({ gods }) => gods > 0);
  const sender =
    able.find(({ address }) => address === (chosen ?? instead)) ??
    able.find(({ address }) => sameAddress(address, target)) ??
    able.find((wallet) => wallet.name === null) ??
    able[0];
  const leadsElsewhere = sender !== undefined && !sameAddress(sender.address, target);
  const { isPending } = useOnlyOnBase(target, leadsElsewhere);
  const isChecking = leadsElsewhere && isPending;
  if (!sender) return <p className="mt-6 text-muted">This takes a wallet with a god in it.</p>;

  async function put(from: Address) {
    if (await run(from, async () => claimCall(await api.voucher(name, from), target))) onDone();
  }

  return (
    <>
      <Confirm
        question={`Put ${name}.gaia on ENS as ${ensNameOf(name)}?`}
        yes={step ? waiting[step.at] : isChecking ? "Checking that wallet…" : "Put it on ENS"}
        no="Not now"
        busy={step !== null}
        wait={isChecking}
        onYes={() => void put(sender.address)}
        onNo={onNo}
      >
        {able.length > 1 && (
          <p className="my-3 flex flex-wrap items-center gap-3">
            <label htmlFor={selectId}>Wallet that puts it there</label>
            <select
              id={selectId}
              className="border border-line bg-bg px-3 py-2 font-mono text-fg disabled:opacity-60"
              value={sender.address}
              disabled={step !== null}
              onChange={(event) => setChosen(event.target.value as Address)}
            >
              {able.map(({ address }) => (
                <option key={address} value={address}>
                  {shortAddress(address)}
                </option>
              ))}
            </select>
          </p>
        )}
        <p>
          <Wallet address={sender.address} /> sends a transaction on Ethereum and pays the network
          fee. From then on, only that wallet can change the name there. The name answers while that
          wallet holds a god.
        </p>
        {leadsElsewhere && (
          <>
            <p className="mt-2">
              It will lead to <Wallet address={target} />. Everyone can see on Ethereum that the two
              wallets belong together.
            </p>
            <OutOfReach wallet={target} />
          </>
        )}
        {sender.name !== null && sender.name !== name && (
          <p className="mt-2">
            It takes the place of {ensNameOf(sender.name)}, because a wallet can have one name
            there.
          </p>
        )}
      </Confirm>
      <Progress step={step} error={error}>
        If others have to sign it too, as with a Safe, that has to be done within an hour.
      </Progress>
      {dialog}
    </>
  );
}
