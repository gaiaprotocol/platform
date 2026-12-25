import { type ContractCall, transact, useWallet, whyNot } from "@gaiaprotocol/wallet";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useConfig } from "wagmi";
import {
  isOnlyOnBase,
  lookFrom,
  readMyEns,
  readRecord,
  readShownName,
  refusals,
} from "../lib/ens.ts";
import type { Address } from "../lib/names.ts";

/** Long enough for a node that is behind to catch up. */
const patience = { retry: 5, retryDelay: 2000 };

/** What ENS has for a name, read from Ethereum when `enabled`. */
export function useEnsRecord(name: string, enabled: boolean) {
  const config = useConfig();
  return useQuery({
    queryKey: ["ens", "record", name],
    queryFn: () => readRecord(config, name),
    enabled,
    ...patience,
  });
}

/** What Ethereum has for a person's wallets, and for these names. */
export function useMyEns(wallets: Address[], names: string[], enabled = true) {
  const config = useConfig();
  return useQuery({
    queryKey: ["ens", "mine", wallets, names],
    queryFn: () => readMyEns(config, wallets, names),
    enabled: enabled && wallets.length > 0,
    ...patience,
  });
}

/** The ENS name that other apps show for a wallet. */
export function useShownName(wallet: Address, enabled: boolean) {
  const config = useConfig();
  return useQuery({
    queryKey: ["ens", "shown", wallet],
    queryFn: () => readShownName(config, wallet),
    enabled,
    ...patience,
  });
}

/** How long someone waits for this. After that the page says that it does not know. */
const CHECK_MS = 10_000;

/** Whether what people send to a wallet on Ethereum would be out of its reach. */
export function useOnlyOnBase(wallet: Address, enabled = true) {
  const config = useConfig();
  return useQuery({
    queryKey: ["only-on-base", wallet],
    queryFn: () =>
      Promise.race([
        isOnlyOnBase(config, wallet),
        new Promise<never>((_, giveUp) => {
          setTimeout(() => giveUp(new Error("No answer")), CHECK_MS);
        }),
      ]),
    enabled,
    staleTime: Infinity,
    retry: false,
  });
}

/** Where a transaction is: in the wallet, or on its way with this hash. */
export type Step = { at: "wallet" } | { at: "ethereum"; hash: string };

/** Sends one transaction at a time, and says how it goes. Put `dialog` somewhere on the page. */
export function useTransaction() {
  const config = useConfig();
  const queryClient = useQueryClient();
  const { ready, dialog } = useWallet();
  const [step, setStep] = useState<Step | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** Answers whether it went through. */
  async function run(
    from: Address,
    prepare: () => ContractCall | Promise<ContractCall>,
  ): Promise<boolean> {
    setError(null);
    setStep({ at: "wallet" });
    try {
      if (!(await ready(from))) return false;
      const { blockNumber } = await transact(config, from, await prepare(), (hash) =>
        setStep({ at: "ethereum", hash }),
      );
      lookFrom(blockNumber);
      await queryClient.invalidateQueries({ queryKey: ["ens"] });
      return true;
    } catch (failure) {
      setError(whyNot(failure, refusals));
      return false;
    } finally {
      setStep(null);
    }
  }

  return { run, step, error, dialog };
}
