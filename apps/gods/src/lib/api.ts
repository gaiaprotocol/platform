import type { Element, Gender } from "@gaiaprotocol/gods";
import { call, send } from "@gaiaprotocol/wallet/api";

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

export interface Traits {
  total: number;
  traits: Record<string, Record<string, number>>;
}

export const api = {
  gods: () => call<{ gods: GodSummary[]; ownersAt: string | null }>("/gods"),
  god: (id: number) => call<God>(`/gods/${id}`),
  traits: () => call<Traits>("/gods/traits"),
  myGods: () => call<{ gods: God[] }>("/me/gods", { signedIn: true }),
  saveLook: (id: number, parts: Record<string, string>) =>
    call<God>(`/me/gods/${id}`, send("PUT", { parts })),
};
