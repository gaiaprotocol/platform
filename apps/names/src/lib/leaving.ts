import { sameAddress, shortAddress } from "@gaiaprotocol/wallet";
import { ensNameOf, type MyEns } from "./ens.ts";
import type { Address, MyName } from "./names.ts";

/** Says what becomes of a person's names when one of their wallets leaves the account. */
export function namesWithout(
  leaving: Address,
  mine: {
    wallets: Address[];
    names: Pick<MyName, "name" | "address">[];
    /** Undefined when Ethereum did not say. */
    ens: MyEns | undefined;
  },
): string {
  const { wallets, names, ens } = mine;
  const nameOf = (wallet: Address) => names.find((own) => sameAddress(own.address, wallet))?.name;
  const pointing = nameOf(leaving);
  const onEns = ens?.wallets.find(({ address }) => sameAddress(address, leaving))?.name;
  const isHereToo = names.some((own) => own.name === onEns);
  const says: string[] = [];

  if (onEns && isHereToo)
    says.push(
      `${onEns}.gaia goes with it, because this wallet has the name on ENS. That usually takes up to a quarter of an hour. To keep the name on this account, take it off ENS first.`,
    );

  if (pointing && pointing !== onEns) {
    /** Another wallet that has the name on ENS, and the name that it has here. */
    const keeper = ens?.wallets.find(({ name }) => name === pointing)?.address;
    const instead = keeper && nameOf(keeper);
    if (wallets.some((other) => !nameOf(other)))
      says.push(`${pointing}.gaia will point to another wallet of yours.`);
    else if (instead)
      says.push(
        `${pointing}.gaia comes back to you, usually within a quarter of an hour, because ${shortAddress(keeper)} has it on ENS. You give up ${instead}.gaia for it then, because a wallet can have one name. To keep ${instead}.gaia instead, take ${pointing}.gaia off ENS first.`,
      );
    else says.push(`${pointing}.gaia goes with it, because your other wallets have names already.`);
  }

  if (onEns && !isHereToo)
    says.push(`${ensNameOf(onEns)} stays with it, and can then not be changed from this account.`);
  if (!ens) says.push("If it has a name of yours on ENS, that name goes with it.");
  return says.join(" ");
}
