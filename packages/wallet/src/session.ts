import { useSyncExternalStore } from "react";
import type { Config } from "wagmi";
import { type Account, accountApi, ApiError } from "./api.ts";
import { disconnectWallet } from "./connect.ts";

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
    set({ status: "signed-in", account: await accountApi.me() });
  } catch (error) {
    const signedOut = error instanceof ApiError && error.status === 401;
    if (!signedOut) console.error(error);
    // When the API does not answer, whoever is signed in stays so.
    if (signedOut || session.status === "checking") set({ status: "signed-out", account: null });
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

/** Remembers the account the API just answered with. */
export const signedIn = (account: Account) => set({ status: "signed-in", account });

export async function signOut(config: Config) {
  await accountApi.signOut().catch(() => undefined);
  await disconnectWallet(config).catch(() => undefined);
  set({ status: "signed-out", account: null });
}
