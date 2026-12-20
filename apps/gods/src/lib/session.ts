import { useSyncExternalStore } from "react";
import { type Account, api, ApiError } from "./api.ts";
import { disconnectWallet } from "./wallet.ts";

export type Session =
  | { status: "checking"; account: null }
  | { status: "signed-out"; account: null }
  | { status: "signed-in"; account: Account };

/*
 * The signed-in person, shared by every island on the page. The session itself
 * is a cookie that only api.gaia.cc can read; this only remembers what /me said.
 */
let session: Session = { status: "checking", account: null };
const listeners = new Set<() => void>();
let checked = false;

function set(next: Session) {
  session = next;
  for (const listener of listeners) listener();
}

export async function checkSession() {
  try {
    set({ status: "signed-in", account: await api.me() });
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 401)) console.error(error);
    set({ status: "signed-out", account: null });
  }
}

export function useSession(): Session {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      if (!checked) {
        checked = true;
        void checkSession();
      }
      return () => listeners.delete(listener);
    },
    () => session,
    () => session,
  );
}

export const signedIn = (account: Account) => set({ status: "signed-in", account });

export async function signOut() {
  await api.signOut().catch(() => undefined);
  await disconnectWallet().catch(() => undefined);
  set({ status: "signed-out", account: null });
}

/** Whether the signed-in person holds a god with this owner, by our latest copy of the chain. */
export const holds = (current: Session, owner: string | null) =>
  current.status === "signed-in" &&
  !!owner &&
  current.account.wallets.some((wallet) => wallet.toLowerCase() === owner.toLowerCase());
