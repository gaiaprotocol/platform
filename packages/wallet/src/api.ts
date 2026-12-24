import type { Address } from "viem";

/** Set PUBLIC_GAIA_API to use an API that runs on your own computer. */
export const API: string = import.meta.env?.PUBLIC_GAIA_API ?? "https://api.gaia.cc";

export interface Account {
  id: string;
  /** Checksummed, oldest first. The first one is the main wallet. */
  wallets: Address[];
  /** Whether the wallets hold one of The Gods; null when the chain could not be asked. */
  godMode: boolean | null;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export type CallInit = RequestInit & { signedIn?: boolean };

/** Calls api.gaia.cc. Account calls carry the session cookie; public reads do not. */
export async function call<T>(path: string, init: CallInit = {}): Promise<T> {
  const { signedIn = false, ...rest } = init;
  const response = await fetch(`${API}${path}`, {
    ...rest,
    credentials: signedIn ? "include" : "omit",
    headers: rest.body === undefined ? {} : { "content-type": "application/json" },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(response.status, body?.error ?? `The server answered ${response.status}`);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

/** A call by the signed-in person that sends JSON. */
export const send = (method: "POST" | "PUT", body: unknown): CallInit => ({
  method,
  body: JSON.stringify(body),
  signedIn: true,
});

export type Purpose = "sign-in" | "link-wallet";

export const accountApi = {
  me: () => call<Account>("/me", { signedIn: true }),
  nonce: (purpose: Purpose) =>
    call<{ nonce: string; statement: string }>("/auth/nonce", send("POST", { purpose })),
  signIn: (message: string, signature: string) =>
    call<Account>("/auth/sign-in", send("POST", { message, signature })),
  signOut: () => call<void>("/auth/sign-out", send("POST", {})),
  addWallet: (message: string, signature: string) =>
    call<Account>("/me/wallets", send("POST", { message, signature })),
  removeWallet: (address: Address) =>
    call<Account>(`/me/wallets/${address}`, { method: "DELETE", signedIn: true }),
};
