import type { ContractCall } from "@gaiaprotocol/wallet";
import { type ReactNode, useState } from "react";
import { transactionPage } from "../lib/links.ts";
import type { Address } from "../lib/names.ts";
import { type Step, useTransaction } from "./useEns.ts";

/** What a button says while its transaction is under way. */
export const waiting: Record<Step["at"], string> = {
  wallet: "Confirm it in your wallet…",
  ethereum: "On its way to Ethereum…",
};

export interface Choice {
  label: string;
  /** The wallet that sends it. */
  from: Address;
  call: () => ContractCall | Promise<ContractCall>;
}

/** Buttons that have a wallet send a transaction, one at a time. */
export function Transactions({
  choices,
  children,
}: {
  choices: Choice[];
  /** Other buttons, which come first. */
  children?: ReactNode;
}) {
  const { run, step, error, dialog } = useTransaction();
  const [pressed, setPressed] = useState<string | null>(null);
  return (
    <>
      <div className="mt-4 flex flex-wrap gap-3 empty:hidden">
        {children}
        {choices.map(({ label, from, call }) => (
          <button
            key={label}
            type="button"
            className="btn btn-line"
            disabled={step !== null}
            onClick={() => {
              setPressed(label);
              void run(from, call);
            }}
          >
            {step && pressed === label ? waiting[step.at] : label}
          </button>
        ))}
      </div>
      <Progress step={step} error={error} />
      {dialog}
    </>
  );
}

/** What there is to say about a transaction besides the button. */
export function Progress({ step, error }: { step: Step | null; error: string | null }) {
  return (
    <>
      {step?.at === "ethereum" && (
        <p className="mt-4 text-sm text-muted">
          <a href={transactionPage(step.hash)} className="link">
            See it on Etherscan
          </a>
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 max-w-prose text-sm text-error">
          {error}
        </p>
      )}
    </>
  );
}
