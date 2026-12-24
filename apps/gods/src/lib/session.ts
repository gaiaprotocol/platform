import type { Session } from "@gaiaprotocol/wallet";

/** Whether the signed-in person holds a god with this owner, by our latest copy of the chain. */
export const holds = (current: Session, owner: string | null) =>
  current.status === "signed-in" &&
  !!owner &&
  current.account.wallets.some((wallet) => wallet.toLowerCase() === owner.toLowerCase());
