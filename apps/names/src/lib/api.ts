import { call, send } from "@gaiaprotocol/wallet/api";
import type { Address, MyNames, NameRecord } from "./names.ts";

const part = encodeURIComponent;

export const api = {
  lookUp: (name: string) => call<NameRecord>(`/names/${part(name)}`),
  search: (text: string) => call<{ names: string[] }>(`/names?q=${part(text)}`),
  myNames: () => call<MyNames>("/me/names", { signedIn: true }),
  /** Registers a name, or points one you already have to another wallet of yours. */
  register: (name: string, address?: Address) =>
    call<MyNames>(`/me/names/${part(name)}`, send("PUT", address ? { address } : {})),
  giveUp: (name: string) =>
    call<MyNames>(`/me/names/${part(name)}`, { method: "DELETE", signedIn: true }),
};
