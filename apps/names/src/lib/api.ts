import { call, send } from "@gaiaprotocol/wallet/api";
import type { Address, MyNames, NameRecord, Voucher } from "./names.ts";

const part = encodeURIComponent;

export const api = {
  lookUp: (name: string) => call<NameRecord>(`/names/${part(name)}`),
  search: (text: string) => call<{ names: string[] }>(`/names?q=${part(text)}`),
  myNames: () => call<MyNames>("/me/names", { signedIn: true }),
  /** Registers a name, or points one you already have to another wallet of yours. */
  register: (name: string, address?: Address) =>
    call<MyNames>(`/me/names/${part(name)}`, send("PUT", address ? { address } : {})),
  /** What a wallet needs to put a name on ENS. Nobody else can have the name for an hour. */
  voucher: (name: string, wallet: Address) =>
    call<Voucher>(`/me/names/${part(name)}/ens`, send("POST", { wallet })),
  giveUp: (name: string) =>
    call<MyNames>(`/me/names/${part(name)}`, { method: "DELETE", signedIn: true }),
};
