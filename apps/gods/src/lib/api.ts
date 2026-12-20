import type { Element, Gender } from "@gaiaprotocol/gods";
import type { Address } from "viem";

export const API = "https://api.gaia.cc";

export interface GodSummary {
  id: number;
  type: Element;
  gender: Gender;
  parts: Record<string, string>;
  thumbnail: string;
  /** Lowercase, as of the last copy from the chain. */
  owner: string | null;
}

export interface God extends GodSummary {
  image: string;
  changedAt: string | null;
  metadata: string;
}

export interface Account {
  id: string;
  wallets: Address[];
  godMode: boolean | null;
}

export interface Traits {
  total: number;
  traits: Record<string, Record<string, number>>;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Calls api.gaia.cc. Account calls carry the session cookie; public reads do not. */
async function call<T>(path: string, init: RequestInit & { signedIn?: boolean } = {}): Promise<T> {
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

const post = (body: unknown): RequestInit & { signedIn: true } => ({
  method: "POST",
  body: JSON.stringify(body),
  signedIn: true,
});

export const api = {
  gods: () => call<{ gods: GodSummary[]; ownersAt: string | null }>("/gods"),
  god: (id: number) => call<God>(`/gods/${id}`),
  traits: () => call<Traits>("/gods/traits"),
  me: () => call<Account>("/me", { signedIn: true }),
  myGods: () => call<{ gods: God[] }>("/me/gods", { signedIn: true }),
  nonce: () =>
    call<{ nonce: string; statement: string }>("/auth/nonce", post({ purpose: "sign-in" })),
  signIn: (message: string, signature: string) =>
    call<Account>("/auth/sign-in", post({ message, signature })),
  signOut: () => call<void>("/auth/sign-out", post({})),
  saveLook: (id: number, parts: Record<string, string>) =>
    call<God>(`/me/gods/${id}`, { method: "PUT", body: JSON.stringify({ parts }), signedIn: true }),
};
